"""
Internal RFQ CRUD, Approved Supplier Invitation Gate, Distribution,
Reminders, Closure & Audit Trail Routes (Phase 6, Tasks 6.1.2 & 6.2).

Endpoints:
    POST   /api/rfqs
    GET    /api/rfqs
    GET    /api/rfqs/{rfq_id}
    PATCH  /api/rfqs/{rfq_id}
    DELETE /api/rfqs/{rfq_id}
    POST   /api/rfqs/{rfq_id}/invitations
    POST   /api/rfqs/{rfq_id}/publish
    POST   /api/rfqs/{rfq_id}/invitations/{invitation_id}/remind
    POST   /api/rfqs/{rfq_id}/close
    GET    /api/rfqs/{rfq_id}/audit
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config
from app.core.auth import get_current_membership, require_roles
from app.database.connection import get_db
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier
from app.schemas.rfq import (
    ProcurementAuditLogResponse,
    RFQCloseRequest,
    RFQCreate,
    RFQDetailResponse,
    RFQInvitationCreate,
    RFQInvitationResponse,
    RFQListResponse,
    RFQPublishResponse,
    RFQReminderResponse,
    RFQResponse,
    RFQUpdate,
)
from app.services.email_service import (
    build_portal_url,
    build_rfq_invitation_email,
    email_service,
)
from app.services.procurement_audit import (
    list_audit_events,
    record_member_audit_event,
)
from app.services.rfq_tokens import issue_invitation_token


router = APIRouter(
    prefix="/api/rfqs",
    tags=["RFQs"],
)

RFQ_WRITE_ROLES = ("owner", "admin", "procurement_manager")


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _generate_rfq_number(db: Session, organization_id: UUID) -> str:
    year = datetime.now(timezone.utc).year
    count = (
        db.query(RFQ)
        .filter(RFQ.organization_id == organization_id)
        .count()
    )
    seq = (count if isinstance(count, int) else 0) + 1
    candidate = f"RFQ-{year}-{seq:04d}"

    existing = (
        db.query(RFQ)
        .filter(
            RFQ.organization_id == organization_id,
            RFQ.rfq_number == candidate,
        )
        .first()
    )
    if isinstance(existing, RFQ):
        candidate = f"RFQ-{year}-{uuid.uuid4().hex[:6].upper()}"
    return candidate


def _get_org_rfq_or_404(
    db: Session,
    rfq_id: UUID,
    organization_id: UUID,
    *,
    for_update: bool = False,
) -> RFQ:
    query = db.query(RFQ).filter(
        RFQ.id == rfq_id,
        RFQ.organization_id == organization_id,
    )
    if for_update and hasattr(query, "with_for_update"):
        query = query.with_for_update()
    rfq = query.first()
    if not rfq:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="RFQ not found",
        )
    return rfq


def _to_invitation_response(
    invitation: RFQInvitation,
    supplier_name: str | None = None,
    quotation_id: UUID | None = None,
) -> RFQInvitationResponse:
    return RFQInvitationResponse(
        id=invitation.id,
        organization_id=invitation.organization_id,
        rfq_id=invitation.rfq_id,
        supplier_id=invitation.supplier_id,
        supplier_name=supplier_name,
        supplier_email=invitation.supplier_email,
        status=invitation.status,
        invited_at=invitation.invited_at,
        last_viewed_at=invitation.last_viewed_at,
        submitted_at=invitation.submitted_at,
        declined_at=invitation.declined_at,
        decline_reason=invitation.decline_reason,
        reminder_count=invitation.reminder_count or 0,
        last_reminded_at=invitation.last_reminded_at,
        last_email_status=invitation.last_email_status,
        last_email_error=invitation.last_email_error,
        quotation_id=quotation_id,
        created_at=invitation.created_at,
    )


def _to_rfq_response(rfq: RFQ, invitation_count: int = 0) -> RFQResponse:
    return RFQResponse(
        id=rfq.id,
        organization_id=rfq.organization_id,
        purchase_request_id=rfq.purchase_request_id,
        rfq_number=rfq.rfq_number,
        title=rfq.title,
        description=rfq.description,
        category=rfq.category,
        quantity=rfq.quantity,
        unit=rfq.unit,
        specifications=rfq.specifications if isinstance(rfq.specifications, dict) else {},
        delivery_requirements=rfq.delivery_requirements,
        required_by=rfq.required_by,
        submission_deadline=rfq.submission_deadline,
        status=rfq.status,
        created_by=rfq.created_by,
        published_at=rfq.published_at,
        closed_at=rfq.closed_at,
        closure_reason=rfq.closure_reason,
        created_at=rfq.created_at,
        updated_at=rfq.updated_at,
        invitation_count=invitation_count,
    )


def _build_rfq_detail_response(
    db: Session,
    rfq: RFQ,
    organization_id: UUID,
) -> RFQDetailResponse:
    invitations = (
        db.query(RFQInvitation)
        .filter(
            RFQInvitation.rfq_id == rfq.id,
            RFQInvitation.organization_id == organization_id,
        )
        .order_by(RFQInvitation.created_at.asc())
        .all()
    )
    inv_list = invitations if isinstance(invitations, list) else []

    supplier_ids = [inv.supplier_id for inv in inv_list if inv.supplier_id]
    supplier_name_map: dict[UUID, str] = {}
    if supplier_ids:
        suppliers = (
            db.query(Supplier)
            .filter(
                Supplier.organization_id == organization_id,
                Supplier.id.in_(supplier_ids),
            )
            .all()
        )
        if isinstance(suppliers, list):
            supplier_name_map = {s.id: s.name for s in suppliers}

    # Resolve canonical invitation -> quotation ID map without exposing sensitive data
    inv_quotation_map: dict[UUID, UUID] = {}
    if inv_list:
        quotations = (
            db.query(Quotation)
            .filter(
                Quotation.rfq_id == rfq.id,
                Quotation.organization_id == organization_id,
            )
            .all()
        )
        if isinstance(quotations, list):
            for q in quotations:
                if q.rfq_invitation_id:
                    inv_quotation_map[q.rfq_invitation_id] = q.id

    inv_responses = [
        _to_invitation_response(
            inv,
            supplier_name=supplier_name_map.get(inv.supplier_id),
            quotation_id=inv_quotation_map.get(inv.id),
        )
        for inv in inv_list
    ]

    base = _to_rfq_response(rfq, invitation_count=len(inv_responses))
    return RFQDetailResponse(**base.model_dump(), invitations=inv_responses)


def _get_organization_display_name(db: Session, organization_id: UUID) -> str:
    org = db.query(Organization).filter(Organization.id == organization_id).first()
    if org and getattr(org, "name", None):
        return str(org.name)
    return "ProcureFlow Buyer Organization"


# ---------------------------------------------------------------------------
# POST /api/rfqs — Create Draft RFQ from Purchase Request
# ---------------------------------------------------------------------------

@router.post(
    "",
    response_model=RFQDetailResponse,
    status_code=status.HTTP_201_CREATED,
)
@router.post(
    "/",
    response_model=RFQDetailResponse,
    status_code=status.HTTP_201_CREATED,
    include_in_schema=False,
)
def create_rfq(
    payload: RFQCreate,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    pr = (
        db.query(PurchaseRequest)
        .filter(
            PurchaseRequest.id == payload.purchase_request_id,
            PurchaseRequest.organization_id == membership.organization_id,
        )
        .first()
    )
    if not pr:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Purchase request not found in your organization",
        )

    resolved_quantity = payload.quantity if payload.quantity is not None else pr.quantity
    if resolved_quantity is None or resolved_quantity <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="RFQ quantity must be greater than zero.",
        )

    resolved_title = (payload.title or pr.title or "").strip()
    if len(resolved_title) < 2:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="RFQ title must be at least 2 characters.",
        )

    resolved_specs = (
        payload.specifications
        if payload.specifications is not None
        else (pr.specifications if isinstance(pr.specifications, dict) else {})
    )

    rfq_id = uuid.uuid4()
    rfq_number = _generate_rfq_number(db, membership.organization_id)

    rfq = RFQ(
        id=rfq_id,
        organization_id=membership.organization_id,
        purchase_request_id=pr.id,
        rfq_number=rfq_number,
        title=resolved_title,
        description=payload.description if payload.description is not None else pr.description,
        category=payload.category if payload.category is not None else pr.category,
        quantity=resolved_quantity,
        unit=payload.unit if payload.unit is not None else pr.unit,
        specifications=dict(resolved_specs),
        delivery_requirements=payload.delivery_requirements,
        required_by=payload.required_by if payload.required_by is not None else pr.required_by,
        submission_deadline=payload.submission_deadline,
        status="draft",
        created_by=membership.user_id,
    )

    try:
        db.add(rfq)
        db.flush()

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="rfq",
            entity_id=rfq.id,
            action="rfq_created",
            previous_status=None,
            new_status="draft",
            details={
                "rfq_number": rfq.rfq_number,
                "purchase_request_id": str(pr.id),
                "quantity": rfq.quantity,
            },
        )

        db.commit()
        db.refresh(rfq)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Could not create RFQ due to a conflicting RFQ number.",
        )

    return _build_rfq_detail_response(db, rfq, membership.organization_id)


# ---------------------------------------------------------------------------
# GET /api/rfqs — List Organization RFQs
# ---------------------------------------------------------------------------

@router.get("", response_model=RFQListResponse)
@router.get("/", response_model=RFQListResponse, include_in_schema=False)
def list_rfqs(
    purchase_request_id: UUID | None = Query(default=None),
    rfq_status: str | None = Query(default=None, alias="status"),
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    query = db.query(RFQ).filter(RFQ.organization_id == membership.organization_id)
    if purchase_request_id is not None:
        query = query.filter(RFQ.purchase_request_id == purchase_request_id)
    if rfq_status is not None:
        query = query.filter(RFQ.status == rfq_status)

    rfqs = query.order_by(RFQ.created_at.desc()).all()
    rfq_list = rfqs if isinstance(rfqs, list) else []

    inv_counts: dict[UUID, int] = {}
    if rfq_list:
        rfq_ids = [r.id for r in rfq_list]
        invitations = (
            db.query(RFQInvitation)
            .filter(
                RFQInvitation.organization_id == membership.organization_id,
                RFQInvitation.rfq_id.in_(rfq_ids),
            )
            .all()
        )
        if isinstance(invitations, list):
            for inv in invitations:
                inv_counts[inv.rfq_id] = inv_counts.get(inv.rfq_id, 0) + 1

    items = [_to_rfq_response(r, invitation_count=inv_counts.get(r.id, 0)) for r in rfq_list]
    return RFQListResponse(items=items, total=len(items))


# ---------------------------------------------------------------------------
# GET /api/rfqs/{rfq_id} — RFQ Detail (including Invitations)
# ---------------------------------------------------------------------------

@router.get("/{rfq_id}", response_model=RFQDetailResponse)
def get_rfq(
    rfq_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)
    return _build_rfq_detail_response(db, rfq, membership.organization_id)


# ---------------------------------------------------------------------------
# PATCH /api/rfqs/{rfq_id} — Update Draft RFQ
# ---------------------------------------------------------------------------

@router.patch("/{rfq_id}", response_model=RFQDetailResponse)
def update_rfq(
    rfq_id: UUID,
    payload: RFQUpdate,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)

    if rfq.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only draft RFQs can be modified (current status: '{rfq.status}').",
        )

    updates = payload.model_dump(exclude_unset=True)
    if updates:
        for field, value in updates.items():
            setattr(rfq, field, value)

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="rfq",
            entity_id=rfq.id,
            action="rfq_updated",
            previous_status=rfq.status,
            new_status=rfq.status,
            details={"updated_fields": sorted(updates.keys())},
        )
        db.commit()
        db.refresh(rfq)

    return _build_rfq_detail_response(db, rfq, membership.organization_id)


# ---------------------------------------------------------------------------
# DELETE /api/rfqs/{rfq_id} — Controlled Draft-Only Deletion
# ---------------------------------------------------------------------------

@router.delete("/{rfq_id}", status_code=status.HTTP_200_OK)
def delete_rfq(
    rfq_id: UUID,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)

    if rfq.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only draft RFQs can be deleted (current status: '{rfq.status}').",
        )

    linked_quotations = (
        db.query(Quotation)
        .filter(
            Quotation.rfq_id == rfq.id,
            Quotation.organization_id == membership.organization_id,
        )
        .first()
    )
    if linked_quotations is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete RFQ because quotations are linked to it.",
        )

    active_invitation = (
        db.query(RFQInvitation)
        .filter(
            RFQInvitation.rfq_id == rfq.id,
            RFQInvitation.organization_id == membership.organization_id,
            RFQInvitation.status != "pending",
        )
        .first()
    )
    if active_invitation is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot delete RFQ with active or dispatched supplier invitations.",
        )

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="rfq",
        entity_id=rfq.id,
        action="rfq_deleted",
        previous_status=rfq.status,
        new_status=None,
        details={"rfq_number": rfq.rfq_number},
    )

    db.delete(rfq)
    db.commit()

    return {"message": "RFQ deleted successfully"}


# ---------------------------------------------------------------------------
# POST /api/rfqs/{rfq_id}/invitations — Approved Supplier Invitation Gate
# ---------------------------------------------------------------------------

@router.post(
    "/{rfq_id}/invitations",
    response_model=list[RFQInvitationResponse],
    status_code=status.HTTP_201_CREATED,
)
def add_rfq_invitations(
    rfq_id: UUID,
    payload: RFQInvitationCreate,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)

    if rfq.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Suppliers can only be invited while RFQ is in draft status (current: '{rfq.status}').",
        )

    supplier_ids = payload.resolved_supplier_ids()
    if len(set(supplier_ids)) != len(supplier_ids):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Duplicate supplier_id values in request payload.",
        )

    validated_suppliers: list[Supplier] = []
    for sup_id in supplier_ids:
        supplier = (
            db.query(Supplier)
            .filter(
                Supplier.id == sup_id,
                Supplier.organization_id == membership.organization_id,
            )
            .first()
        )
        if not supplier:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Supplier not found in your organization",
            )

        supplier_status = (supplier.status or "").lower()
        if supplier_status != "approved":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Supplier '{supplier.name}' has status '{supplier.status}' and cannot be invited. "
                    "Only approved suppliers are eligible for RFQs."
                ),
            )

        supplier_email = (supplier.email or "").strip()
        if not supplier_email:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Supplier '{supplier.name}' must have a valid contact email address before invitation.",
            )

        existing_inv = (
            db.query(RFQInvitation)
            .filter(
                RFQInvitation.rfq_id == rfq.id,
                RFQInvitation.supplier_id == supplier.id,
                RFQInvitation.organization_id == membership.organization_id,
            )
            .first()
        )
        if existing_inv is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Supplier '{supplier.name}' is already invited to this RFQ.",
            )

        validated_suppliers.append(supplier)

    created_invitations: list[tuple[RFQInvitation, str]] = []
    try:
        for supplier in validated_suppliers:
            inv = RFQInvitation(
                id=uuid.uuid4(),
                organization_id=membership.organization_id,
                rfq_id=rfq.id,
                supplier_id=supplier.id,
                supplier_email=supplier.email.strip(),
                token_hash=None,
                status="pending",
            )
            db.add(inv)
            db.flush()

            record_member_audit_event(
                db,
                membership=membership,
                entity_type="rfq_invitation",
                entity_id=inv.id,
                action="rfq_invitation_created",
                previous_status=None,
                new_status="pending",
                details={
                    "rfq_id": str(rfq.id),
                    "supplier_id": str(supplier.id),
                    "supplier_email": inv.supplier_email,
                },
            )
            created_invitations.append((inv, supplier.name))

        db.commit()
        for inv, _ in created_invitations:
            db.refresh(inv)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate supplier invitation conflict.",
        )

    return [
        _to_invitation_response(inv, supplier_name=sup_name)
        for inv, sup_name in created_invitations
    ]


# ---------------------------------------------------------------------------
# POST /api/rfqs/{rfq_id}/publish — Publish RFQ & Dispatch Supplier Emails
# ---------------------------------------------------------------------------

@router.post("/{rfq_id}/publish", response_model=RFQPublishResponse)
def publish_rfq(
    rfq_id: UUID,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(
        db,
        rfq_id,
        membership.organization_id,
        for_update=True,
    )

    if rfq.status != "draft":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only draft RFQs can be published (current status: '{rfq.status}').",
        )

    now = datetime.now(timezone.utc)
    if _to_utc(rfq.submission_deadline) <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Submission deadline must be in the future before publishing.",
        )

    invitations = (
        db.query(RFQInvitation)
        .filter(
            RFQInvitation.rfq_id == rfq.id,
            RFQInvitation.organization_id == membership.organization_id,
        )
        .all()
    )
    inv_list = invitations if isinstance(invitations, list) else []
    if not inv_list:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one approved supplier invitation is required before publishing.",
        )

    # Re-verify every invited supplier still meets eligibility and has valid email
    supplier_map: dict[UUID, Supplier] = {}
    for inv in inv_list:
        supplier = (
            db.query(Supplier)
            .filter(
                Supplier.id == inv.supplier_id,
                Supplier.organization_id == membership.organization_id,
            )
            .first()
        )
        if not supplier:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="One or more invited suppliers no longer exist in this organization.",
            )
        if (supplier.status or "").lower() != "approved":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Cannot publish RFQ: supplier '{supplier.name}' is currently '{supplier.status}' "
                    "and must be 'approved'."
                ),
            )
        email_addr = (supplier.email or inv.supplier_email or "").strip()
        if not email_addr or "@" not in email_addr:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot publish RFQ: supplier '{supplier.name}' has no valid email address.",
            )
        inv.supplier_email = email_addr
        supplier_map[inv.id] = supplier

    # Phase 1 commit: persist published state & token hashes BEFORE outbound email I/O
    raw_tokens: dict[UUID, str] = {}
    for inv in inv_list:
        raw_tokens[inv.id] = issue_invitation_token(
            inv,
            rfq.submission_deadline,
            now=now,
        )

    rfq.status = "published"
    rfq.published_at = now

    pr = (
        db.query(PurchaseRequest)
        .filter(
            PurchaseRequest.id == rfq.purchase_request_id,
            PurchaseRequest.organization_id == membership.organization_id,
        )
        .first()
    )
    if pr and (pr.status or "").lower() in ("draft", "submitted", "approved"):
        pr.status = "rfq_in_progress"

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="rfq",
        entity_id=rfq.id,
        action="rfq_published",
        previous_status="draft",
        new_status="published",
        details={
            "rfq_number": rfq.rfq_number,
            "invited_count": len(inv_list),
        },
    )

    db.commit()

    # Phase 2: Dispatch individual emails and record per-invitation delivery status
    org_name = _get_organization_display_name(db, membership.organization_id)
    emails_sent = 0
    emails_failed = 0
    warnings: list[str] = []

    try:
        for inv in inv_list:
            supplier = supplier_map[inv.id]
            portal_url = build_portal_url(raw_tokens[inv.id])
            email_msg = build_rfq_invitation_email(
                to_email=inv.supplier_email,
                supplier_name=supplier.name,
                organization_name=org_name,
                rfq_number=rfq.rfq_number,
                rfq_title=rfq.title,
                rfq_description=rfq.description,
                quantity=rfq.quantity,
                unit=rfq.unit,
                submission_deadline=rfq.submission_deadline,
                portal_url=portal_url,
                is_reminder=False,
            )

            result = email_service.send_email(email_msg)
            prev_inv_status = inv.status

            if result.success:
                inv.status = "sent"
                inv.invited_at = now
                inv.last_email_status = "sent"
                inv.last_email_error = None
                emails_sent += 1
                record_member_audit_event(
                    db,
                    membership=membership,
                    entity_type="rfq_invitation",
                    entity_id=inv.id,
                    action="rfq_invitation_sent",
                    previous_status=prev_inv_status,
                    new_status="sent",
                    details={
                        "rfq_id": str(rfq.id),
                        "supplier_id": str(supplier.id),
                        "provider": result.provider,
                    },
                )
            else:
                inv.status = "delivery_failed"
                inv.last_email_status = "failed"
                inv.last_email_error = (result.error or "Email delivery failed")[:500]
                emails_failed += 1
                warnings.append(f"Email delivery failed for {supplier.name}: {inv.last_email_error}")
                record_member_audit_event(
                    db,
                    membership=membership,
                    entity_type="rfq_invitation",
                    entity_id=inv.id,
                    action="rfq_invitation_delivery_failed",
                    previous_status=prev_inv_status,
                    new_status="delivery_failed",
                    details={
                        "rfq_id": str(rfq.id),
                        "supplier_id": str(supplier.id),
                        "provider": result.provider,
                        "error": inv.last_email_error,
                    },
                )

        db.commit()
    finally:
        raw_tokens.clear()

    detail = _build_rfq_detail_response(db, rfq, membership.organization_id)
    return RFQPublishResponse(
        rfq=detail,
        total_invitations=len(inv_list),
        emails_sent=emails_sent,
        emails_failed=emails_failed,
        warnings=warnings,
    )


# ---------------------------------------------------------------------------
# POST /api/rfqs/{rfq_id}/invitations/{invitation_id}/remind — Manual Reminder
# ---------------------------------------------------------------------------

@router.post(
    "/{rfq_id}/invitations/{invitation_id}/remind",
    response_model=RFQReminderResponse,
)
def remind_rfq_invitation(
    rfq_id: UUID,
    invitation_id: UUID,
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)

    if rfq.status != "published":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Reminders can only be sent for open published RFQs (current status: '{rfq.status}').",
        )

    now = datetime.now(timezone.utc)
    if now >= _to_utc(rfq.submission_deadline):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot send reminder because the RFQ submission deadline has passed.",
        )

    invitation = (
        db.query(RFQInvitation)
        .filter(
            RFQInvitation.id == invitation_id,
            RFQInvitation.rfq_id == rfq.id,
            RFQInvitation.organization_id == membership.organization_id,
        )
        .first()
    )
    if not invitation:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="RFQ invitation not found",
        )

    if invitation.status in ("submitted", "declined", "expired", "revoked"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot send reminder for an invitation with status '{invitation.status}'.",
        )

    # Enforce cooldown for previously delivered reminders (allow immediate retry after failed delivery)
    if (
        invitation.last_email_status != "failed"
        and invitation.last_reminded_at is not None
    ):
        cooldown = timedelta(hours=max(1, config.RFQ_REMINDER_COOLDOWN_HOURS))
        elapsed = now - _to_utc(invitation.last_reminded_at)
        if elapsed < cooldown:
            remaining_mins = max(1, int((cooldown - elapsed).total_seconds() // 60))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Reminder cooldown active. Retry in approximately {remaining_mins} minute(s).",
            )

    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.id == invitation.supplier_id,
            Supplier.organization_id == membership.organization_id,
        )
        .first()
    )
    if not supplier or (supplier.status or "").lower() != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invited supplier is no longer approved for RFQ participation.",
        )

    recipient_email = (supplier.email or invitation.supplier_email or "").strip()
    if not recipient_email or "@" not in recipient_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Supplier '{supplier.name}' has no valid email address.",
        )
    invitation.supplier_email = recipient_email

    # Issue a fresh replacement token (invalidates prior token hash) and persist before email dispatch
    raw_token = issue_invitation_token(
        invitation,
        rfq.submission_deadline,
        now=now,
    )
    db.commit()

    org_name = _get_organization_display_name(db, membership.organization_id)
    try:
        portal_url = build_portal_url(raw_token)
        msg = build_rfq_invitation_email(
            to_email=invitation.supplier_email,
            supplier_name=supplier.name,
            organization_name=org_name,
            rfq_number=rfq.rfq_number,
            rfq_title=rfq.title,
            rfq_description=rfq.description,
            quantity=rfq.quantity,
            unit=rfq.unit,
            submission_deadline=rfq.submission_deadline,
            portal_url=portal_url,
            is_reminder=True,
        )
        result = email_service.send_email(msg)
    finally:
        raw_token = ""

    prev_status = invitation.status
    if result.success:
        invitation.reminder_count = (invitation.reminder_count or 0) + 1
        invitation.last_reminded_at = now
        invitation.last_email_status = "sent"
        invitation.last_email_error = None
        if invitation.invited_at is None:
            invitation.invited_at = now
        if invitation.status in ("pending", "delivery_failed"):
            invitation.status = "sent"

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="rfq_invitation",
            entity_id=invitation.id,
            action="rfq_invitation_reminded",
            previous_status=prev_status,
            new_status=invitation.status,
            details={
                "rfq_id": str(rfq.id),
                "supplier_id": str(supplier.id),
                "reminder_count": invitation.reminder_count,
                "provider": result.provider,
            },
        )
        db.commit()
        return RFQReminderResponse(
            invitation=_to_invitation_response(invitation, supplier_name=supplier.name),
            email_sent=True,
            email_status="sent",
            error=None,
        )

    invitation.last_email_status = "failed"
    invitation.last_email_error = (result.error or "Reminder delivery failed")[:500]
    if invitation.status in ("pending", "sent"):
        invitation.status = "delivery_failed"

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="rfq_invitation",
        entity_id=invitation.id,
        action="rfq_invitation_reminder_failed",
        previous_status=prev_status,
        new_status=invitation.status,
        details={
            "rfq_id": str(rfq.id),
            "supplier_id": str(supplier.id),
            "provider": result.provider,
            "error": invitation.last_email_error,
        },
    )
    db.commit()
    return RFQReminderResponse(
        invitation=_to_invitation_response(invitation, supplier_name=supplier.name),
        email_sent=False,
        email_status="failed",
        error=invitation.last_email_error,
    )


# ---------------------------------------------------------------------------
# POST /api/rfqs/{rfq_id}/close — Manual RFQ Closure
# ---------------------------------------------------------------------------

@router.post("/{rfq_id}/close", response_model=RFQDetailResponse)
def close_rfq(
    rfq_id: UUID,
    payload: RFQCloseRequest | None = Body(default=None),
    membership: OrganizationMember = Depends(require_roles(*RFQ_WRITE_ROLES)),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(
        db,
        rfq_id,
        membership.organization_id,
        for_update=True,
    )

    if rfq.status in ("closed", "expired", "cancelled"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"RFQ is already '{rfq.status}'.",
        )

    now = datetime.now(timezone.utc)
    prev_status = rfq.status
    reason = (
        payload.reason.strip()
        if payload and payload.reason and payload.reason.strip()
        else "Manually closed by procurement manager"
    )

    rfq.status = "closed"
    rfq.closed_at = now
    rfq.closure_reason = reason

    invitations = (
        db.query(RFQInvitation)
        .filter(
            RFQInvitation.rfq_id == rfq.id,
            RFQInvitation.organization_id == membership.organization_id,
        )
        .all()
    )
    inv_list = invitations if isinstance(invitations, list) else []
    for inv in inv_list:
        if inv.status in ("pending", "sent", "delivery_failed", "viewed"):
            inv.status = "expired"

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="rfq",
        entity_id=rfq.id,
        action="rfq_closed",
        previous_status=prev_status,
        new_status="closed",
        details={
            "rfq_number": rfq.rfq_number,
            "reason": reason,
        },
    )

    db.commit()
    db.refresh(rfq)
    return _build_rfq_detail_response(db, rfq, membership.organization_id)


# ---------------------------------------------------------------------------
# GET /api/rfqs/{rfq_id}/audit — Organization-Scoped Audit History
# ---------------------------------------------------------------------------

@router.get("/{rfq_id}/audit", response_model=list[ProcurementAuditLogResponse])
def get_rfq_audit_logs(
    rfq_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    rfq = _get_org_rfq_or_404(db, rfq_id, membership.organization_id)
    events = list_audit_events(
        db,
        organization_id=membership.organization_id,
        entity_type="rfq",
        entity_id=rfq.id,
    )
    return [ProcurementAuditLogResponse.model_validate(e) for e in events]
