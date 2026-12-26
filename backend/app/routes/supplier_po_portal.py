"""
Public Token-Gated Supplier Purchase Order Portal Routes (Phase 6.4).

Endpoints:
    GET  /api/supplier/po/{token}
    GET  /api/supplier/po/{token}/pdf
    POST /api/supplier/po/{token}/acknowledge
    POST /api/supplier/po/{token}/raise-issue
    POST /api/supplier/po/{token}/shipment
    POST /api/supplier/po/{token}/delivery-report

Security guarantees:
- Authenticated strictly by dedicated SHA-256 hashed PurchaseOrderDispatch token.
- Never accepts or requires buyer Supabase JWTs.
- Enforces sliding-window rate limiting and strictly sanitized response schemas.
"""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.schemas.purchase_order import (
    SupplierPortalAcknowledgementSummary,
    SupplierPortalDeliverySummary,
    SupplierPortalPOAcknowledgeRequest,
    SupplierPortalPORaiseIssueRequest,
    SupplierPortalPOResponse,
    SupplierPortalShipmentSummary,
)
from app.services.po_tokens import check_po_portal_rate_limit
from app.services.rfq_tokens import hash_token
from app.services.purchase_order_execution_service import (
    get_supplier_portal_pdf_bytes,
    get_supplier_portal_po_view,
    supplier_acknowledge_po,
    supplier_report_delivery,
    supplier_submit_shipment,
)


router = APIRouter(
    prefix="/api/supplier/po",
    tags=["Supplier PO Portal"],
)


def _enforce_rate_limit(request: Request, token: str) -> None:
    client_host = request.client.host if request.client else "unknown"
    token_digest_prefix = hash_token((token or "").strip())[:12]
    check_po_portal_rate_limit(f"po_portal:{client_host}:{token_digest_prefix}")


def _parse_iso_datetime(raw: str | None, field_name: str) -> datetime | None:
    if raw is None or not raw.strip():
        return None
    try:
        cleaned = raw.strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(cleaned)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid ISO datetime format for '{field_name}'.",
        )


@router.get("/{token}", response_model=SupplierPortalPOResponse)
def get_supplier_po_portal(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    data = get_supplier_portal_po_view(db, raw_token=token)
    return SupplierPortalPOResponse(
        organization_name=data["organization_name"],
        supplier_name=data["supplier_name"],
        po_number=data["po_number"],
        issue_date=data["issue_date"],
        revision_number=data["revision_number"],
        order_title=data["order_title"],
        currency=data["currency"],
        total_amount=data["total_amount"],
        delivery_days=data["delivery_days"],
        payment_terms=data["payment_terms"],
        line_items=data["line_items"],
        lifecycle_status=data["lifecycle_status"],
        acknowledgement_status=data["acknowledgement_status"],
        shipment_status=data["shipment_status"],
        acknowledgement_deadline=data["acknowledgement_deadline"],
        pdf_available=data["pdf_available"],
        pdf_filename=data["pdf_filename"],
        current_acknowledgement=(
            SupplierPortalAcknowledgementSummary.model_validate(data["current_acknowledgement"])
            if data["current_acknowledgement"]
            else None
        ),
        shipments=[SupplierPortalShipmentSummary.model_validate(s) for s in data["shipments"]],
        delivery_confirmations=[
            SupplierPortalDeliverySummary.model_validate(d) for d in data["delivery_confirmations"]
        ],
        can_acknowledge=data["can_acknowledge"],
        can_submit_shipment=data["can_submit_shipment"],
        can_report_delivery=data["can_report_delivery"],
    )


@router.get("/{token}/pdf")
def download_supplier_po_pdf(
    token: str,
    request: Request,
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    doc, content = get_supplier_portal_pdf_bytes(db, raw_token=token)
    return Response(
        content=content,
        media_type=doc.content_type or "application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{doc.file_name}"',
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )


@router.post("/{token}/acknowledge", response_model=SupplierPortalAcknowledgementSummary)
def acknowledge_supplier_po(
    token: str,
    request: Request,
    payload: SupplierPortalPOAcknowledgeRequest | None = None,
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    _, ack = supplier_acknowledge_po(
        db,
        raw_token=token,
        decision="acknowledged",
        supplier_reference=payload.supplier_reference if payload else None,
        comments=payload.comments if payload else None,
    )
    return SupplierPortalAcknowledgementSummary.model_validate(ack)


@router.post("/{token}/raise-issue", response_model=SupplierPortalAcknowledgementSummary)
def raise_supplier_po_issue(
    token: str,
    request: Request,
    payload: SupplierPortalPORaiseIssueRequest,
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    _, ack = supplier_acknowledge_po(
        db,
        raw_token=token,
        decision="issue_raised",
        reason=payload.reason,
        supplier_reference=payload.supplier_reference,
        comments=payload.comments,
    )
    return SupplierPortalAcknowledgementSummary.model_validate(ack)


@router.post(
    "/{token}/shipment",
    response_model=SupplierPortalShipmentSummary,
    status_code=status.HTTP_201_CREATED,
)
async def submit_supplier_po_shipment(
    token: str,
    request: Request,
    shipment_reference: str = Form(..., min_length=2, max_length=120),
    carrier: str = Form(..., min_length=2, max_length=120),
    tracking_number: str = Form(..., min_length=2, max_length=120),
    dispatched_at: str | None = Form(default=None),
    estimated_delivery_date: str | None = Form(default=None),
    shipment_notes: str | None = Form(default=None),
    supporting_document: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    parsed_dispatched = _parse_iso_datetime(dispatched_at, "dispatched_at")
    parsed_eta = _parse_iso_datetime(estimated_delivery_date, "estimated_delivery_date")

    doc_name: str | None = None
    doc_bytes: bytes | None = None
    if supporting_document is not None:
        doc_name = supporting_document.filename
        doc_bytes = await supporting_document.read()

    _, shipment = supplier_submit_shipment(
        db,
        raw_token=token,
        shipment_reference=shipment_reference,
        carrier=carrier,
        tracking_number=tracking_number,
        dispatched_at=parsed_dispatched,
        estimated_delivery_date=parsed_eta,
        shipment_notes=shipment_notes,
        supporting_filename=doc_name,
        supporting_bytes=doc_bytes,
    )
    return SupplierPortalShipmentSummary.model_validate(shipment)


@router.post(
    "/{token}/delivery-report",
    response_model=SupplierPortalDeliverySummary,
    status_code=status.HTTP_201_CREATED,
)
async def submit_supplier_delivery_report(
    token: str,
    request: Request,
    delivery_date: str = Form(...),
    received_quantity: Decimal | None = Form(default=None, gt=0),
    notes: str | None = Form(default=None),
    proof_document: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    _enforce_rate_limit(request, token)
    parsed_date = _parse_iso_datetime(delivery_date, "delivery_date")
    if parsed_date is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="delivery_date is required.",
        )

    proof_name: str | None = None
    proof_bytes: bytes | None = None
    if proof_document is not None:
        proof_name = proof_document.filename
        proof_bytes = await proof_document.read()

    _, confirmation = supplier_report_delivery(
        db,
        raw_token=token,
        delivery_date=parsed_date,
        received_quantity=received_quantity,
        notes=notes,
        proof_filename=proof_name,
        proof_bytes=proof_bytes,
    )
    return SupplierPortalDeliverySummary.model_validate(confirmation)
