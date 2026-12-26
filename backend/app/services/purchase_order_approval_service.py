"""
Phase 6.3 Purchase Order Approval Workflow Service.

Handles:
- Eligible approver discovery (approver / admin / owner, excluding PO creator)
- Explicit approver assignment & reassignment (owner / admin)
- Approval / Rejection / Request-Changes decisions with row locks, Separation of Duties,
  assigned-approver validation, and duplicate-decision protection
- PO revision & resubmission without mutating source quotations
- Enriched pending PO approval queue & full chronological approval/audit history
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_order_execution import PurchaseOrderDispatch
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ
from app.models.supplier import Supplier
from app.schemas.purchase_order import POResubmitRequest
from app.services.procurement_audit import list_audit_events, record_member_audit_event
from app.services.purchase_order_service import APPROVER_ROLES, find_eligible_approvers


def _get_scoped_po(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    lock: bool = False,
) -> PurchaseOrder:
    query = db.query(PurchaseOrder).filter(
        PurchaseOrder.id == po_id,
        PurchaseOrder.organization_id == organization_id,
    )
    if lock and hasattr(query, "with_for_update"):
        query = query.with_for_update()
    po = query.first()
    if not po:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Purchase order not found.",
        )
    return po


def _get_pending_po_approval(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    lock: bool = False,
) -> Approval | None:
    query = db.query(Approval).filter(
        Approval.purchase_order_id == po_id,
        Approval.organization_id == organization_id,
        Approval.approval_type == "purchase_order",
        Approval.decision == "pending",
    )
    if lock and hasattr(query, "with_for_update"):
        query = query.with_for_update()
    rows = query.all()
    if not isinstance(rows, list) or not rows:
        return None
    rows.sort(key=lambda a: (int(getattr(a, "cycle_number", 1) or 1), str(a.created_at or "")), reverse=True)
    return rows[0]


def _validate_approver_member(
    db: Session,
    *,
    organization_id: UUID,
    approver_user_id: UUID,
    po_created_by: UUID | None,
) -> OrganizationMember:
    member = (
        db.query(OrganizationMember)
        .filter(
            OrganizationMember.organization_id == organization_id,
            OrganizationMember.user_id == approver_user_id,
        )
        .first()
    )
    if not member:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected approver does not belong to this organization.",
        )
    if po_created_by is not None and approver_user_id == po_created_by:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Separation of duties: Purchase Order creator cannot be assigned as its approver.",
        )
    if member.role not in APPROVER_ROLES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Organization member with role '{member.role}' is not eligible to approve Purchase Orders.",
        )
    return member


def list_eligible_approvers_for_org(
    db: Session,
    *,
    organization_id: UUID,
    exclude_user_id: UUID | None = None,
) -> list[dict[str, Any]]:
    members = find_eligible_approvers(
        db,
        organization_id=organization_id,
        exclude_user_id=exclude_user_id,
    )
    return [
        {
            "user_id": m.user_id,
            "role": m.role,
            "label": f"{m.role.replace('_', ' ').title()} ({str(m.user_id)[:8]})",
        }
        for m in members
    ]


def assign_po_approver(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    approver_user_id: UUID,
) -> PurchaseOrder:
    po = _get_scoped_po(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
        lock=True,
    )
    if po.approval_status != "pending_approval":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot assign approver while Purchase Order approval_status is '{po.approval_status}'.",
        )

    target_member = _validate_approver_member(
        db,
        organization_id=membership.organization_id,
        approver_user_id=approver_user_id,
        po_created_by=po.created_by,
    )

    pending_approval = _get_pending_po_approval(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        lock=True,
    )
    if pending_approval is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="No active pending approval record exists for this Purchase Order.",
        )

    previous_approver = pending_approval.assigned_to_user_id or po.assigned_approver_id
    action = "po_reassigned" if previous_approver is not None else "po_assigned"
    now = datetime.now(timezone.utc)

    po.assigned_approver_id = target_member.user_id
    pending_approval.assigned_to_user_id = target_member.user_id
    pending_approval.assigned_by_user_id = membership.user_id
    pending_approval.assigned_at = now

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="purchase_order",
        entity_id=po.id,
        action=action,
        previous_status=po.approval_status,
        new_status=po.approval_status,
        details={
            "po_number": po.po_number,
            "approval_id": str(pending_approval.id),
            "cycle_number": int(getattr(pending_approval, "cycle_number", 1) or 1),
            "previous_approver_id": str(previous_approver) if previous_approver else None,
            "assigned_to_user_id": str(target_member.user_id),
            "assigned_to_role": target_member.role,
            "assigned_by_user_id": str(membership.user_id),
        },
    )

    db.commit()
    db.refresh(po)
    return po


def decide_po_approval(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    decision: str,
    comments: str | None = None,
) -> tuple[PurchaseOrder, Approval]:
    if decision not in ("approved", "rejected", "changes_requested"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Decision must be 'approved', 'rejected', or 'changes_requested'.",
        )

    clean_comments = comments.strip() if comments and comments.strip() else None
    if decision in ("rejected", "changes_requested") and (not clean_comments or len(clean_comments) < 3):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"A clear reason is required when {decision.replace('_', ' ')} a Purchase Order.",
        )

    po = _get_scoped_po(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
        lock=True,
    )
    pending_approval = _get_pending_po_approval(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        lock=True,
    )

    if po.approval_status != "pending_approval" or pending_approval is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order has already been decided (approval_status='{po.approval_status}').",
        )

    if po.created_by is not None and membership.user_id == po.created_by:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Separation of duties: Purchase Order creator cannot approve, reject, or request changes on their own PO.",
        )

    assigned_approver_id = pending_approval.assigned_to_user_id or po.assigned_approver_id
    if assigned_approver_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No eligible approver is assigned to this Purchase Order.",
        )
    if assigned_approver_id != membership.user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the assigned approver can record a decision for this Purchase Order.",
        )

    now = datetime.now(timezone.utc)
    previous_status = po.approval_status

    pending_approval.decision = decision
    pending_approval.comments = clean_comments
    pending_approval.approver_user_id = membership.user_id
    pending_approval.approver_name = f"{membership.role.replace('_', ' ').title()} ({str(membership.user_id)[:8]})"
    pending_approval.decided_at = now

    if decision == "approved":
        po.approval_status = "approved"
        po.approved_by = membership.user_id
        po.approved_at = now
        po.status = "Issued"
        audit_action = "po_approved"
    elif decision == "rejected":
        po.approval_status = "rejected"
        po.approved_by = None
        po.approved_at = None
        po.status = "Draft"
        audit_action = "po_rejected"
    else:
        po.approval_status = "changes_requested"
        po.approved_by = None
        po.approved_at = None
        po.status = "Draft"
        po.last_change_request_reason = clean_comments
        audit_action = "po_changes_requested"

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="purchase_order",
        entity_id=po.id,
        action=audit_action,
        previous_status=previous_status,
        new_status=po.approval_status,
        details={
            "po_number": po.po_number,
            "approval_id": str(pending_approval.id),
            "cycle_number": int(getattr(pending_approval, "cycle_number", 1) or 1),
            "revision_number": int(getattr(po, "revision_number", 1) or 1),
            "decided_by_user_id": str(membership.user_id),
            "decided_by_role": membership.role,
            "comments": clean_comments,
            "po_status": po.status,
        },
    )

    db.commit()
    db.refresh(po)
    db.refresh(pending_approval)
    return po, pending_approval


def resubmit_purchase_order(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    payload: POResubmitRequest,
) -> tuple[PurchaseOrder, Approval]:
    po = _get_scoped_po(
        db,
        organization_id=membership.organization_id,
        po_id=po_id,
        lock=True,
    )
    if po.approval_status != "changes_requested":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order can only be resubmitted from 'changes_requested' status (current: '{po.approval_status}').",
        )

    existing_pending = _get_pending_po_approval(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        lock=True,
    )
    if existing_pending is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A pending approval cycle already exists for this Purchase Order.",
        )

    sod_excluded_user = po.created_by or membership.user_id

    if payload.approver_user_id is not None:
        target_member = _validate_approver_member(
            db,
            organization_id=membership.organization_id,
            approver_user_id=payload.approver_user_id,
            po_created_by=sod_excluded_user,
        )
        assigned_approver_id = target_member.user_id
    else:
        # Preserve previous assigned approver if still eligible and not violating SoD
        preserved_approver = None
        if po.assigned_approver_id and po.assigned_approver_id != sod_excluded_user:
            candidate = (
                db.query(OrganizationMember)
                .filter(
                    OrganizationMember.organization_id == membership.organization_id,
                    OrganizationMember.user_id == po.assigned_approver_id,
                )
                .first()
            )
            if candidate and candidate.role in APPROVER_ROLES:
                preserved_approver = candidate.user_id

        if preserved_approver is not None:
            assigned_approver_id = preserved_approver
        else:
            eligible = find_eligible_approvers(
                db,
                organization_id=membership.organization_id,
                exclude_user_id=sod_excluded_user,
            )
            if not eligible:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Cannot resubmit Purchase Order: no eligible approver exists in this organization.",
                )
            assigned_approver_id = eligible[0].user_id

    changed_fields: list[str] = []
    if payload.delivery_days is not None:
        po.delivery_days = payload.delivery_days
        changed_fields.append("delivery_days")

    if payload.payment_terms is not None:
        po.payment_terms = payload.payment_terms.strip() or None
        changed_fields.append("payment_terms")

    if payload.notes is not None:
        po.notes = payload.notes.strip() or None
        changed_fields.append("notes")

    if payload.line_items is not None:
        if len(payload.line_items) == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="line_items cannot be empty when provided on resubmission.",
            )
        normalized_items: list[dict[str, Any]] = []
        computed_total = Decimal("0.00")
        for item in payload.line_items:
            unit_price = Decimal(str(item.unit_price)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            line_total = (Decimal(item.quantity) * unit_price).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            computed_total += line_total
            normalized_items.append(
                {
                    "product_name": item.product_name.strip(),
                    "quantity": int(item.quantity),
                    "unit": item.unit.strip(),
                    "unit_price": str(unit_price),
                    "line_total": str(line_total),
                    "currency": item.currency or po.currency or "INR",
                    "specifications": dict(item.specifications or {}),
                }
            )
        if payload.total_amount is not None:
            supplied_total = Decimal(str(payload.total_amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            if abs(supplied_total - computed_total) > Decimal("0.01"):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="total_amount must match the sum of revised line_items.",
                )
        po.line_items = normalized_items
        po.total_amount = computed_total
        changed_fields.extend(["line_items", "total_amount"])
    elif payload.total_amount is not None:
        po.total_amount = Decimal(str(payload.total_amount)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        changed_fields.append("total_amount")

    now = datetime.now(timezone.utc)
    next_cycle = int(getattr(po, "revision_number", 1) or 1) + 1
    clean_resubmit_notes = (
        payload.resubmission_notes.strip()
        if payload.resubmission_notes and payload.resubmission_notes.strip()
        else None
    )

    po.revision_number = next_cycle
    po.approval_status = "pending_approval"
    po.status = "Draft"
    po.approved_by = None
    po.approved_at = None
    po.assigned_approver_id = assigned_approver_id
    po.resubmitted_at = now
    po.current_document_id = None
    po.supplier_dispatch_status = "not_sent"
    po.acknowledgement_status = "not_sent"
    po.acknowledged_at = None

    # Explicitly revoke any prior revision portal tokens
    prior_dispatches = (
        db.query(PurchaseOrderDispatch)
        .filter(
            PurchaseOrderDispatch.organization_id == membership.organization_id,
            PurchaseOrderDispatch.purchase_order_id == po.id,
        )
        .all()
    )
    if isinstance(prior_dispatches, list):
        for d in prior_dispatches:
            if d.token_revoked_at is None:
                d.token_revoked_at = now
                d.updated_at = now

    new_approval = Approval(
        id=uuid.uuid4(),
        organization_id=membership.organization_id,
        purchase_request_id=po.purchase_request_id,
        approval_type="purchase_order",
        quotation_id=po.quotation_id,
        supplier_id=po.supplier_id,
        purchase_order_id=po.id,
        decision="pending",
        comments=clean_resubmit_notes or f"Revision {next_cycle} resubmitted for approval.",
        assigned_to_user_id=assigned_approver_id,
        assigned_by_user_id=membership.user_id,
        assigned_at=now,
        cycle_number=next_cycle,
        requested_by_user_id=membership.user_id,
    )

    try:
        db.add(new_approval)
        db.flush()

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_resubmitted",
            previous_status="changes_requested",
            new_status="pending_approval",
            details={
                "po_number": po.po_number,
                "approval_id": str(new_approval.id),
                "cycle_number": next_cycle,
                "revision_number": next_cycle,
                "assigned_to_user_id": str(assigned_approver_id),
                "changed_fields": changed_fields,
                "resubmission_notes": clean_resubmit_notes,
                "total_amount": str(po.total_amount),
            },
        )

        db.commit()
        db.refresh(po)
        db.refresh(new_approval)
        return po, new_approval

    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A concurrent resubmission or pending approval already exists for this Purchase Order.",
        )


def get_po_approval_history(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> tuple[PurchaseOrder, list[Approval], list[ProcurementAuditLog]]:
    po = _get_scoped_po(db, organization_id=organization_id, po_id=po_id, lock=False)

    cycles = (
        db.query(Approval)
        .filter(
            Approval.organization_id == organization_id,
            Approval.purchase_order_id == po.id,
            Approval.approval_type == "purchase_order",
        )
        .all()
    )
    cycle_list = list(cycles) if isinstance(cycles, list) else []
    cycle_list.sort(
        key=lambda c: (int(getattr(c, "cycle_number", 1) or 1), str(getattr(c, "created_at", "") or ""))
    )

    audit_events = list_audit_events(
        db,
        organization_id=organization_id,
        entity_type="purchase_order",
        entity_id=po.id,
    )
    audit_list = list(audit_events) if isinstance(audit_events, list) else []
    audit_list.sort(key=lambda e: str(getattr(e, "created_at", "") or ""))

    return po, cycle_list, audit_list


def list_pending_po_approvals(
    db: Session,
    *,
    membership: OrganizationMember,
) -> list[dict[str, Any]]:
    pending_rows = (
        db.query(Approval)
        .filter(
            Approval.organization_id == membership.organization_id,
            Approval.approval_type == "purchase_order",
            Approval.decision == "pending",
        )
        .all()
    )
    pending_list = list(pending_rows) if isinstance(pending_rows, list) else []
    if not pending_list:
        return []

    po_ids = [a.purchase_order_id for a in pending_list if a.purchase_order_id]
    if not po_ids:
        return []

    pos = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.organization_id == membership.organization_id,
            PurchaseOrder.id.in_(po_ids),
        )
        .all()
    )
    po_map = {p.id: p for p in pos} if isinstance(pos, list) else {}

    supplier_ids = [p.supplier_id for p in po_map.values() if p.supplier_id]
    pr_ids = [p.purchase_request_id for p in po_map.values() if p.purchase_request_id]
    rfq_ids = [p.rfq_id for p in po_map.values() if p.rfq_id]
    quotation_ids = [p.quotation_id for p in po_map.values() if p.quotation_id]

    supplier_map: dict[UUID, Supplier] = {}
    if supplier_ids:
        suppliers = db.query(Supplier).filter(
            Supplier.organization_id == membership.organization_id,
            Supplier.id.in_(supplier_ids),
        ).all()
        if isinstance(suppliers, list):
            supplier_map = {s.id: s for s in suppliers}

    pr_map: dict[UUID, PurchaseRequest] = {}
    if pr_ids:
        prs = db.query(PurchaseRequest).filter(
            PurchaseRequest.organization_id == membership.organization_id,
            PurchaseRequest.id.in_(pr_ids),
        ).all()
        if isinstance(prs, list):
            pr_map = {p.id: p for p in prs}

    rfq_map: dict[UUID, RFQ] = {}
    if rfq_ids:
        rfqs = db.query(RFQ).filter(
            RFQ.organization_id == membership.organization_id,
            RFQ.id.in_(rfq_ids),
        ).all()
        if isinstance(rfqs, list):
            rfq_map = {r.id: r for r in rfqs}

    quotation_map: dict[UUID, Quotation] = {}
    if quotation_ids:
        quotations = db.query(Quotation).filter(
            Quotation.organization_id == membership.organization_id,
            Quotation.id.in_(quotation_ids),
        ).all()
        if isinstance(quotations, list):
            quotation_map = {q.id: q for q in quotations}

    items: list[dict[str, Any]] = []
    for approval in pending_list:
        po = po_map.get(approval.purchase_order_id) if approval.purchase_order_id else None
        if po is None or po.approval_status != "pending_approval":
            continue

        sup = supplier_map.get(po.supplier_id) if po.supplier_id else None
        pr = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
        rfq = rfq_map.get(po.rfq_id) if po.rfq_id else None
        quot = quotation_map.get(po.quotation_id) if po.quotation_id else None

        eval_result = quot.evaluation_result if (quot and isinstance(quot.evaluation_result, dict)) else {}
        tech_compliance = eval_result.get("technical_compliance")
        if not isinstance(tech_compliance, dict):
            tech_compliance = {}
        commercial_eval = eval_result.get("commercial_evaluation")
        if not isinstance(commercial_eval, dict):
            commercial_eval = {}
        ranking_eval = eval_result.get("ranking")
        if not isinstance(ranking_eval, dict):
            ranking_eval = {}

        raw_score = commercial_eval.get("weighted_score") or commercial_eval.get("total_score")
        quotation_score = Decimal(str(raw_score)) if raw_score is not None else None
        raw_rank = ranking_eval.get("rank")
        quotation_rank = int(raw_rank) if raw_rank is not None else None
        quotation_compliance_status = (
            eval_result.get("overall_status") or tech_compliance.get("overall_status")
        )

        assigned_id = approval.assigned_to_user_id or po.assigned_approver_id
        can_decide = False
        blocked_reason: str | None = None
        if membership.role not in APPROVER_ROLES:
            blocked_reason = "Your role cannot approve Purchase Orders."
        elif po.created_by is not None and po.created_by == membership.user_id:
            blocked_reason = "Separation of duties: You cannot decide on a PO you created."
        elif assigned_id is None:
            blocked_reason = "No eligible approver assigned yet."
        elif assigned_id != membership.user_id:
            blocked_reason = "Assigned to another approver."
        else:
            can_decide = True

        items.append(
            {
                "approval": approval,
                "po": po,
                "supplier_name": sup.name if sup else None,
                "purchase_request_title": pr.title if pr else None,
                "purchase_request_budget": pr.budget if pr else None,
                "rfq_number": rfq.rfq_number if rfq else None,
                "quotation_score": quotation_score,
                "quotation_rank": quotation_rank,
                "quotation_compliance_status": quotation_compliance_status,
                "technical_compliance_summary": tech_compliance,
                "can_current_user_decide": can_decide,
                "blocked_reason": blocked_reason,
            }
        )

    items.sort(key=lambda x: str(getattr(x["approval"], "created_at", "") or ""), reverse=True)
    return items
