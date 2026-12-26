"""
Public Token-Gated Supplier RFQ Portal Endpoints (Phase 6.2).

Endpoints:
    GET  /api/rfq-portal/{token}
    POST /api/rfq-portal/{token}/submit
    POST /api/rfq-portal/{token}/decline

Security guarantees:
- Authenticated strictly by cryptographically random invitation token -> SHA-256 hash lookup.
- Never requires or accepts internal Supabase JWTs.
- Never trusts client-supplied organization_id, supplier_id, purchase_request_id, or rfq_id.
- Never serializes ORM objects directly or exposes internal budgets, notes, other bids, or tokens.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Body,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.models.organization import Organization
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQInvitation
from app.models.supplier import Supplier
from app.schemas.rfq_portal import (
    SupplierPortalDeclineRequest,
    SupplierPortalDeclineResponse,
    SupplierPortalRFQResponse,
    SupplierPortalSubmissionResponse,
)
from app.services.procurement_audit import record_audit_event
from app.services.quotation_analysis_pipeline import process_portal_quotation_analysis
from app.services.quotation_extractor import extract_quotation
from app.services.rfq_tokens import validate_portal_token


router = APIRouter(
    prefix="/api/rfq-portal",
    tags=["Supplier RFQ Portal"],
)

CURRENCY_RE = re.compile(r"^[A-Z]{3}$")


def _resolve_org_and_supplier_names(
    db: Session,
    invitation: RFQInvitation,
) -> tuple[str, str]:
    org = db.query(Organization).filter(Organization.id == invitation.organization_id).first()
    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.id == invitation.supplier_id,
            Supplier.organization_id == invitation.organization_id,
        )
        .first()
    )
    org_name = str(org.name) if org and getattr(org, "name", None) else "ProcureFlow Buyer Organization"
    supplier_name = str(supplier.name) if supplier and getattr(supplier, "name", None) else "Invited Supplier"
    return org_name, supplier_name


# ---------------------------------------------------------------------------
# GET /api/rfq-portal/{token} — Sanitized Supplier RFQ View
# ---------------------------------------------------------------------------

@router.get("/{token}", response_model=SupplierPortalRFQResponse)
def get_supplier_portal_rfq(
    token: str,
    db: Session = Depends(get_db),
):
    invitation, rfq = validate_portal_token(db, token)
    org_name, supplier_name = _resolve_org_and_supplier_names(db, invitation)
    now = datetime.now(timezone.utc)

    # Track viewed state safely without modifying submitted/declined terminal states
    if invitation.status in ("pending", "sent", "delivery_failed"):
        prev_status = invitation.status
        invitation.status = "viewed"
        invitation.last_viewed_at = now
        record_audit_event(
            db,
            organization_id=invitation.organization_id,
            entity_type="rfq_invitation",
            entity_id=invitation.id,
            action="rfq_portal_viewed",
            actor_type="supplier_token",
            actor_id=invitation.supplier_id,
            actor_label=supplier_name,
            previous_status=prev_status,
            new_status="viewed",
            details={"rfq_id": str(rfq.id)},
        )
        db.commit()
    elif invitation.status == "viewed":
        invitation.last_viewed_at = now
        db.commit()

    is_open = (
        rfq.status == "published"
        and invitation.status in ("pending", "sent", "delivery_failed", "viewed")
    )

    return SupplierPortalRFQResponse(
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
        rfq_status=rfq.status,
        organization_name=org_name,
        supplier_name=supplier_name,
        invitation_status=invitation.status,
        submitted_at=invitation.submitted_at,
        declined_at=invitation.declined_at,
        can_submit=is_open,
        can_decline=is_open,
    )


# ---------------------------------------------------------------------------
# POST /api/rfq-portal/{token}/submit — Supplier Quotation Submission
# ---------------------------------------------------------------------------

@router.post(
    "/{token}/submit",
    response_model=SupplierPortalSubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_supplier_portal_quotation(
    token: str,
    background_tasks: BackgroundTasks,
    total_amount: Decimal = Form(..., gt=0),
    currency: str = Form("INR"),
    delivery_days: int = Form(..., ge=0, le=3650),
    warranty: str | None = Form(default=None),
    payment_terms: str | None = Form(default=None),
    supplier_notes: str | None = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    invitation, rfq = validate_portal_token(db, token)

    if invitation.status == "submitted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A quotation has already been submitted for this invitation.",
        )

    if invitation.status == "declined":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation has already been declined.",
        )

    if rfq.status != "published":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=f"This RFQ is {rfq.status} and is no longer accepting submissions.",
        )

    clean_currency = (currency or "").strip().upper()
    if not CURRENCY_RE.match(clean_currency):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Currency must be a valid 3-letter ISO code (e.g. INR, USD, EUR).",
        )

    # Check canonical duplicate quotation constraint before writing file to disk
    existing_quote = (
        db.query(Quotation)
        .filter(
            Quotation.rfq_invitation_id == invitation.id,
            Quotation.organization_id == invitation.organization_id,
        )
        .first()
    )
    if existing_quote is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A quotation has already been submitted for this invitation.",
        )

    # Read and strictly validate file contents (size, extension, magic bytes, parser check)
    file_bytes = await file.read()
    try:
        extract_quotation(file_bytes, file.filename or "")
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        )

    extension = Path(file.filename or "").suffix.lower()
    stored_filename = f"{uuid.uuid4()}{extension}"
    upload_directory = Path(__file__).resolve().parents[2] / "uploads" / "quotations"
    upload_directory.mkdir(parents=True, exist_ok=True)
    file_path = upload_directory / stored_filename

    now = datetime.now(timezone.utc)
    _, supplier_name = _resolve_org_and_supplier_names(db, invitation)

    quotation = Quotation(
        id=uuid.uuid4(),
        organization_id=invitation.organization_id,
        supplier_id=invitation.supplier_id,
        purchase_request_id=rfq.purchase_request_id,
        rfq_id=rfq.id,
        rfq_invitation_id=invitation.id,
        submission_source="supplier_portal",
        supplier_notes=supplier_notes.strip() if supplier_notes and supplier_notes.strip() else None,
        total_amount=total_amount,
        currency=clean_currency,
        delivery_days=delivery_days,
        warranty=warranty.strip() if warranty and warranty.strip() else None,
        payment_terms=payment_terms.strip() if payment_terms and payment_terms.strip() else None,
        document_path=f"uploads/quotations/{stored_filename}",
        status="received",
        analysis_status="not_analyzed",
        evaluation_status="not_evaluated",
    )

    try:
        file_path.write_bytes(file_bytes)

        prev_inv_status = invitation.status
        invitation.status = "submitted"
        invitation.submitted_at = now

        db.add(quotation)
        db.flush()

        # Move PR into evaluation state once first bid arrives if still in rfq_in_progress
        pr = (
            db.query(PurchaseRequest)
            .filter(
                PurchaseRequest.id == rfq.purchase_request_id,
                PurchaseRequest.organization_id == invitation.organization_id,
            )
            .first()
        )
        if pr and (pr.status or "").lower() == "rfq_in_progress":
            pr.status = "evaluation"

        record_audit_event(
            db,
            organization_id=invitation.organization_id,
            entity_type="quotation",
            entity_id=quotation.id,
            action="rfq_quotation_submitted",
            actor_type="supplier_token",
            actor_id=invitation.supplier_id,
            actor_label=supplier_name,
            previous_status=prev_inv_status,
            new_status="submitted",
            details={
                "rfq_id": str(rfq.id),
                "rfq_number": rfq.rfq_number,
                "rfq_invitation_id": str(invitation.id),
                "submission_source": "supplier_portal",
                "currency": clean_currency,
            },
        )

        db.commit()
    except IntegrityError:
        db.rollback()
        if file_path.exists():
            file_path.unlink()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A quotation has already been submitted for this invitation.",
        )
    except Exception:
        db.rollback()
        if file_path.exists():
            file_path.unlink()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Could not persist submitted quotation.",
        )

    # Trigger existing extraction & Gemini analysis pipeline asynchronously
    background_tasks.add_task(
        process_portal_quotation_analysis,
        quotation.id,
        quotation.organization_id,
    )

    return SupplierPortalSubmissionResponse(
        message="Quotation submitted successfully and queued for verification.",
        rfq_number=rfq.rfq_number,
        invitation_status="submitted",
        submitted_at=now,
        analysis_status=quotation.analysis_status or "not_analyzed",
    )


# ---------------------------------------------------------------------------
# POST /api/rfq-portal/{token}/decline — Supplier Declines Invitation
# ---------------------------------------------------------------------------

@router.post("/{token}/decline", response_model=SupplierPortalDeclineResponse)
def decline_supplier_portal_rfq(
    token: str,
    payload: SupplierPortalDeclineRequest | None = Body(default=None),
    db: Session = Depends(get_db),
):
    invitation, rfq = validate_portal_token(db, token)

    if invitation.status == "submitted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot decline because a quotation has already been submitted.",
        )

    if invitation.status == "declined":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This invitation has already been declined.",
        )

    if rfq.status != "published":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail=f"This RFQ is {rfq.status}.",
        )

    now = datetime.now(timezone.utc)
    _, supplier_name = _resolve_org_and_supplier_names(db, invitation)
    prev_status = invitation.status
    clean_reason = (
        payload.reason.strip()
        if payload and payload.reason and payload.reason.strip()
        else None
    )

    invitation.status = "declined"
    invitation.declined_at = now
    invitation.decline_reason = clean_reason

    record_audit_event(
        db,
        organization_id=invitation.organization_id,
        entity_type="rfq_invitation",
        entity_id=invitation.id,
        action="rfq_invitation_declined",
        actor_type="supplier_token",
        actor_id=invitation.supplier_id,
        actor_label=supplier_name,
        previous_status=prev_status,
        new_status="declined",
        details={
            "rfq_id": str(rfq.id),
            "rfq_number": rfq.rfq_number,
            "has_reason": clean_reason is not None,
        },
    )

    db.commit()

    return SupplierPortalDeclineResponse(
        message="You have declined this RFQ invitation.",
        rfq_number=rfq.rfq_number,
        invitation_status="declined",
        declined_at=now,
    )
