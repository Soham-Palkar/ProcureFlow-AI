"""
Server-Side Purchase Order Eligibility & Generation Service (Phase 6.3.1).

Responsibilities:
- Strictly validates PO award eligibility from persisted backend records
  (never trusts client totals, scores, supplier IDs, or Gemini explanations).
- Generates concurrency-safe human-readable PO numbers.
- Creates PurchaseOrder + pending Approval + ProcurementAuditLog atomically.
- Guards against duplicate awards with explicit pre-checks + DB constraint handling.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier
from app.services.procurement_audit import record_member_audit_event


CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
ELIGIBLE_RFQ_STATUSES = ("published", "closed", "expired")
ELIGIBLE_COMPLIANCE_STATUSES = ("compliant", "partially_compliant")


@dataclass
class POEligibilityContext:
    quotation: Quotation
    supplier: Supplier
    purchase_request: PurchaseRequest
    rfq: RFQ | None
    total_amount: Decimal
    currency: str
    delivery_days: int


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _to_decimal_string(val: Any) -> str | None:
    if val is None:
        return None
    try:
        dec = Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        return str(dec)
    except (InvalidOperation, ValueError, TypeError):
        return None


def validate_quotation_for_po_generation(
    db: Session,
    *,
    organization_id: UUID,
    quotation_id: UUID,
) -> POEligibilityContext:
    """
    Enforce all server-side eligibility checks before Purchase Order generation.
    Raises HTTPException (404 / 400 / 409) on any failure.
    """
    quotation_query = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == organization_id,
    )
    if hasattr(quotation_query, "with_for_update"):
        quotation_query = quotation_query.with_for_update()
    quotation = quotation_query.first()

    if not quotation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Quotation not found in your organization.",
        )

    # 1. Supplier belongs to org and is currently approved
    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.id == quotation.supplier_id,
            Supplier.organization_id == organization_id,
        )
        .first()
    )
    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation supplier was not found in your organization.",
        )
    if (supplier.status or "").lower() != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Supplier '{supplier.name}' has status '{supplier.status}'. "
                "Only approved suppliers can be awarded a Purchase Order."
            ),
        )

    # 2. Purchase Request belongs to org and is not rejected/cancelled
    purchase_request = (
        db.query(PurchaseRequest)
        .filter(
            PurchaseRequest.id == quotation.purchase_request_id,
            PurchaseRequest.organization_id == organization_id,
        )
        .first()
    )
    if not purchase_request:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Linked Purchase Request was not found in your organization.",
        )
    if (purchase_request.status or "").lower() in ("rejected", "cancelled"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Purchase Request is '{purchase_request.status}' and cannot be awarded.",
        )

    # 3. RFQ relationship & status check (when linked to an RFQ)
    rfq: RFQ | None = None
    if quotation.rfq_id is not None:
        rfq = (
            db.query(RFQ)
            .filter(
                RFQ.id == quotation.rfq_id,
                RFQ.organization_id == organization_id,
            )
            .first()
        )
        if not rfq:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Linked RFQ was not found in your organization.",
            )
        if rfq.purchase_request_id != purchase_request.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Quotation RFQ does not match the quotation Purchase Request.",
            )
        if (rfq.status or "").lower() not in ELIGIBLE_RFQ_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Cannot generate Purchase Order: linked RFQ status is '{rfq.status}'. "
                    "RFQ must be published, closed, or expired."
                ),
            )

        if quotation.rfq_invitation_id is not None:
            invitation = (
                db.query(RFQInvitation)
                .filter(
                    RFQInvitation.id == quotation.rfq_invitation_id,
                    RFQInvitation.rfq_id == rfq.id,
                    RFQInvitation.supplier_id == supplier.id,
                    RFQInvitation.organization_id == organization_id,
                )
                .first()
            )
            if not invitation:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Quotation RFQ invitation link is inconsistent with RFQ or supplier.",
                )

    # 4. Persisted deterministic Phase 5 evaluation must be completed & not stale
    if quotation.evaluation_status != "evaluated" or not isinstance(
        quotation.evaluation_result, dict
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Quotation has not passed deterministic evaluation "
                f"(status: '{quotation.evaluation_status}'). Run quotation evaluation first."
            ),
        )

    if quotation.analyzed_at is not None and quotation.evaluated_at is not None:
        if _to_utc(quotation.analyzed_at) > _to_utc(quotation.evaluated_at):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Quotation evaluation is stale because document analysis ran after "
                    "the last evaluation. Re-run quotation evaluation first."
                ),
            )

    eval_res = quotation.evaluation_result
    tech = (
        eval_res.get("technical_compliance")
        if isinstance(eval_res.get("technical_compliance"), dict)
        else eval_res
    )

    evaluated_pr_id = tech.get("evaluated_purchase_request_id")
    if evaluated_pr_id and str(evaluated_pr_id) != str(purchase_request.id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation evaluation does not match the linked Purchase Request.",
        )

    is_disqualified = bool(
        eval_res.get("is_disqualified") or tech.get("is_disqualified")
    )
    if is_disqualified:
        reasons = eval_res.get("disqualification_reasons") or tech.get("disqualification_reasons") or []
        reason_suffix = f" ({'; '.join(str(r) for r in reasons)})" if reasons else ""
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Quotation is technically disqualified and cannot be awarded{reason_suffix}.",
        )

    is_eligible = bool(
        eval_res.get("is_eligible_for_ranking", tech.get("is_eligible_for_ranking", False))
    )
    if not is_eligible:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation is not eligible under Phase 5 deterministic evaluation rules.",
        )

    overall_status = tech.get("overall_status")
    if overall_status not in ELIGIBLE_COMPLIANCE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Technical compliance status '{overall_status}' does not permit Purchase Order generation."
            ),
        )

    ranking_info = eval_res.get("ranking") if isinstance(eval_res.get("ranking"), dict) else {}
    if ranking_info.get("comparison_status") == "no_eligible_quotations" or (
        ranking_info.get("eligible_for_ranking") is False
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation is marked ineligible in ranking evaluation.",
        )

    # 5. Required authoritative commercial fields (Decimal-only arithmetic)
    if quotation.total_amount is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation is missing required commercial total_amount.",
        )
    try:
        total_amount = Decimal(str(quotation.total_amount)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    except (InvalidOperation, ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation total_amount is not a valid monetary value.",
        )
    if total_amount <= Decimal("0"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation total_amount must be greater than zero.",
        )

    currency = (quotation.currency or "").strip().upper()
    if not CURRENCY_RE.match(currency):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation is missing a valid 3-letter ISO currency code.",
        )

    if quotation.delivery_days is None or int(quotation.delivery_days) < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Quotation is missing valid commercial delivery_days.",
        )

    # 6. Duplicate active PO check
    existing_po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.quotation_id == quotation.id,
            PurchaseOrder.organization_id == organization_id,
            PurchaseOrder.status != "Cancelled",
        )
        .first()
    )
    if existing_po is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"An active Purchase Order ({existing_po.po_number}) already exists "
                "for this quotation."
            ),
        )

    return POEligibilityContext(
        quotation=quotation,
        supplier=supplier,
        purchase_request=purchase_request,
        rfq=rfq,
        total_amount=total_amount,
        currency=currency,
        delivery_days=int(quotation.delivery_days),
    )


def generate_next_po_number(db: Session, organization_id: UUID) -> str:
    """
    Generate a unique human-readable PO number (PO-YYYY-NNNNN).
    Uses PostgreSQL sequence po_number_seq when running against PostgreSQL,
    falling back safely to scoped count + collision check in mocked/test DBs.
    """
    year = datetime.now(timezone.utc).year

    try:
        bind = db.get_bind() if hasattr(db, "get_bind") else None
        if bind is not None and getattr(bind.dialect, "name", "") == "postgresql":
            seq_val = db.execute(text("SELECT nextval('po_number_seq')")).scalar_one()
            return f"PO-{year}-{int(seq_val):05d}"
    except Exception:
        # Only fall through if sequence is unavailable in non-PG/mock environments
        pass

    count = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.organization_id == organization_id)
        .count()
    )
    seq = (count if isinstance(count, int) else 0) + 1
    candidate = f"PO-{year}-{seq:05d}"

    existing = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.organization_id == organization_id,
            PurchaseOrder.po_number == candidate,
        )
        .first()
    )
    if isinstance(existing, PurchaseOrder):
        candidate = f"PO-{year}-{uuid.uuid4().hex[:6].upper()}"
    return candidate


def build_po_line_items(
    quotation: Quotation,
    purchase_request: PurchaseRequest,
    total_amount: Decimal,
    currency: str,
) -> list[dict[str, Any]]:
    """
    Build authoritative JSON-safe line items from persisted quotation extraction
    or fall back to a canonical item derived from the Purchase Request.
    Monetary figures use Decimal string formatting (never float arithmetic).
    """
    analysis = quotation.analysis_result if isinstance(quotation.analysis_result, dict) else {}
    extraction = analysis.get("extraction") if isinstance(analysis.get("extraction"), dict) else {}
    raw_items = extraction.get("items") if isinstance(extraction.get("items"), list) else []

    if raw_items:
        normalized: list[dict[str, Any]] = []
        for item in raw_items:
            if not isinstance(item, dict):
                continue
            specs_list = item.get("specifications")
            specs_dict: dict[str, Any] = {}
            if isinstance(specs_list, list):
                for s in specs_list:
                    if isinstance(s, dict) and s.get("name"):
                        specs_dict[str(s["name"])] = s.get("value")
            elif isinstance(specs_list, dict):
                specs_dict = dict(specs_list)

            normalized.append(
                {
                    "product_name": str(item.get("product_name") or purchase_request.title),
                    "quantity": item.get("quantity") if item.get("quantity") is not None else purchase_request.quantity,
                    "unit": str(item.get("unit") or purchase_request.unit or "units"),
                    "unit_price": _to_decimal_string(item.get("unit_price")),
                    "line_total": _to_decimal_string(item.get("line_total")),
                    "currency": currency,
                    "specifications": specs_dict,
                }
            )
        if normalized:
            return normalized

    qty = Decimal(str(max(1, int(purchase_request.quantity or 1))))
    unit_price = (total_amount / qty).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return [
        {
            "product_name": purchase_request.title,
            "quantity": int(purchase_request.quantity or 1),
            "unit": purchase_request.unit or "units",
            "unit_price": str(unit_price),
            "line_total": str(total_amount),
            "currency": currency,
            "specifications": (
                dict(purchase_request.specifications)
                if isinstance(purchase_request.specifications, dict)
                else {}
            ),
        }
    ]


APPROVER_ROLES: tuple[str, ...] = ("approver", "admin", "owner")
_APPROVER_ROLE_PRIORITY: dict[str, int] = {
    "approver": 0,
    "admin": 1,
    "owner": 2,
}


def find_eligible_approvers(
    db: Session,
    *,
    organization_id: UUID,
    exclude_user_id: UUID | None = None,
) -> list[OrganizationMember]:
    """Return eligible org members (approver/admin/owner), excluding SoD creator if given."""
    members = (
        db.query(OrganizationMember)
        .filter(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.role.in_(APPROVER_ROLES),
        )
        .all()
    )
    if not isinstance(members, list):
        return []

    filtered = [
        m for m in members
        if exclude_user_id is None or m.user_id != exclude_user_id
    ]
    filtered.sort(
        key=lambda m: (
            _APPROVER_ROLE_PRIORITY.get(m.role, 99),
            str(m.user_id),
        )
    )
    return filtered


def _is_duplicate_po_integrity_error(db: Session, exc: IntegrityError, quotation_id: UUID, organization_id: UUID) -> bool:
    orig = getattr(exc, "orig", None)
    diag = getattr(orig, "diag", None)
    constraint_name = getattr(diag, "constraint_name", None) or ""
    msg = str(orig or exc).lower()

    if constraint_name in (
        "uq_purchase_orders_active_quotation",
        "uq_approvals_active_purchase_order",
    ):
        return True
    if "uq_purchase_orders_active_quotation" in msg or "uq_approvals_active_purchase_order" in msg:
        return True

    # Confirm whether a competing transaction inserted an active PO for this quotation
    competing = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.quotation_id == quotation_id,
            PurchaseOrder.organization_id == organization_id,
            PurchaseOrder.status != "Cancelled",
        )
        .first()
    )
    return competing is not None


def generate_purchase_order_from_quotation(
    db: Session,
    *,
    membership: OrganizationMember,
    quotation_id: UUID,
    notes: str | None = None,
) -> tuple[PurchaseOrder, Approval, POEligibilityContext]:
    """
    Atomically validate eligibility and create:
    - PurchaseOrder (approval_status='pending_approval', supplier_dispatch_status='not_sent', status='Draft')
    - Approval (approval_type='purchase_order', decision='pending')
    - ProcurementAuditLog ('po_generated')
    """
    ctx = validate_quotation_for_po_generation(
        db,
        organization_id=membership.organization_id,
        quotation_id=quotation_id,
    )

    clean_notes = notes.strip() if notes and notes.strip() else None
    po_number = generate_next_po_number(db, membership.organization_id)
    line_items = build_po_line_items(
        ctx.quotation,
        ctx.purchase_request,
        ctx.total_amount,
        ctx.currency,
    )

    eligible_approvers = find_eligible_approvers(
        db,
        organization_id=membership.organization_id,
        exclude_user_id=membership.user_id,
    )
    default_approver = eligible_approvers[0] if eligible_approvers else None
    assigned_approver_id = default_approver.user_id if default_approver else None
    now = datetime.now(timezone.utc)

    po = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=membership.organization_id,
        supplier_id=ctx.supplier.id,
        purchase_request_id=ctx.purchase_request.id,
        quotation_id=ctx.quotation.id,
        rfq_id=ctx.rfq.id if ctx.rfq else None,
        po_number=po_number,
        total_amount=ctx.total_amount,
        currency=ctx.currency,
        delivery_days=ctx.delivery_days,
        payment_terms=ctx.quotation.payment_terms,
        notes=clean_notes,
        line_items=line_items,
        # Initial lifecycle state: Draft + pending_approval until approved in Phase 6.3
        status="Draft",
        approval_status="pending_approval",
        supplier_dispatch_status="not_sent",
        created_by=membership.user_id,
        assigned_approver_id=assigned_approver_id,
        revision_number=1,
    )

    try:
        db.add(po)
        db.flush()

        # Check for duplicate pending PO approval before creating one
        existing_approval = (
            db.query(Approval)
            .filter(
                Approval.purchase_order_id == po.id,
                Approval.organization_id == membership.organization_id,
                Approval.approval_type == "purchase_order",
                Approval.decision == "pending",
            )
            .first()
        )
        if existing_approval is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="A pending approval record already exists for this Purchase Order.",
            )

        approval = Approval(
            id=uuid.uuid4(),
            organization_id=membership.organization_id,
            purchase_request_id=ctx.purchase_request.id,
            approval_type="purchase_order",
            quotation_id=ctx.quotation.id,
            supplier_id=ctx.supplier.id,
            purchase_order_id=po.id,
            decision="pending",
            comments=clean_notes or f"Purchase Order {po.po_number} awaiting approval.",
            assigned_to_user_id=assigned_approver_id,
            assigned_by_user_id=membership.user_id if assigned_approver_id else None,
            assigned_at=now if assigned_approver_id else None,
            cycle_number=1,
            requested_by_user_id=membership.user_id,
        )
        db.add(approval)
        db.flush()

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_generated",
            previous_status=None,
            new_status="pending_approval",
            details={
                "po_number": po.po_number,
                "quotation_id": str(ctx.quotation.id),
                "purchase_request_id": str(ctx.purchase_request.id),
                "rfq_id": str(ctx.rfq.id) if ctx.rfq else None,
                "supplier_id": str(ctx.supplier.id),
                "approval_id": str(approval.id),
                "total_amount": str(po.total_amount),
                "currency": po.currency,
                "created_by": str(membership.user_id),
                "assigned_approver_id": str(assigned_approver_id) if assigned_approver_id else None,
                "revision_number": 1,
            },
        )

        if assigned_approver_id is not None:
            record_member_audit_event(
                db,
                membership=membership,
                entity_type="purchase_order",
                entity_id=po.id,
                action="po_assigned",
                previous_status="pending_approval",
                new_status="pending_approval",
                details={
                    "po_number": po.po_number,
                    "approval_id": str(approval.id),
                    "assigned_to_user_id": str(assigned_approver_id),
                    "assigned_by_user_id": str(membership.user_id),
                    "cycle_number": 1,
                    "assignment_mode": "auto_default",
                },
            )

        db.commit()
        db.refresh(po)
        db.refresh(approval)
        return po, approval, ctx

    except IntegrityError as exc:
        db.rollback()
        if _is_duplicate_po_integrity_error(db, exc, quotation_id, membership.organization_id):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An active Purchase Order already exists for this quotation.",
            )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Database integrity error while creating Purchase Order.",
        )
