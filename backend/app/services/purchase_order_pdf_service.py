"""
Server-Side Purchase Order PDF Generation & Private Storage Service (Phase 6.4).

Uses existing PyMuPDF (`fitz`) dependency to render multi-page A4 vector PDFs
exclusively for approved, issued Purchase Orders. Never modifies approved PO
commercial terms and stores files privately outside public directories.
"""

from __future__ import annotations

import hashlib
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID

import fitz
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config
from app.models.approval import Approval
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_order_execution import PurchaseOrderDocument
from app.models.purchase_request import PurchaseRequest
from app.models.rfq import RFQ
from app.models.supplier import Supplier
from app.services.procurement_audit import record_member_audit_event


SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
SUPPORTING_DOC_ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg"}


def get_private_storage_root() -> Path:
    root = Path(config.PO_PRIVATE_STORAGE_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def sanitize_filename(raw_name: str, default_name: str = "document.pdf") -> str:
    cleaned = SAFE_FILENAME_RE.sub("_", Path(raw_name or default_name).name).strip("._")
    return cleaned or default_name


def save_private_bytes(relative_key: str, content: bytes) -> str:
    root = get_private_storage_root()
    clean_rel = relative_key.lstrip("/\\")
    target = (root / clean_rel).resolve()
    if not target.is_relative_to(root):
        raise ValueError("Invalid storage path traversal attempt.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(content)
    return clean_rel.replace("\\", "/")


def read_private_bytes(storage_key: str) -> bytes:
    root = get_private_storage_root()
    target = (root / storage_key.lstrip("/\\")).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Stored document file could not be located.",
        )
    return target.read_bytes()


def validate_and_store_supporting_document(
    *,
    organization_id: UUID,
    po_id: UUID,
    category: str,
    filename: str | None,
    content: bytes,
) -> tuple[str, str]:
    """Validate extension, magic bytes, and size before storing privately."""
    if not content:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded document is empty.")
    if len(content) > config.PO_SUPPORTING_DOC_MAX_BYTES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded document exceeds maximum allowed size ({config.PO_SUPPORTING_DOC_MAX_BYTES // (1024 * 1024)} MB).",
        )
    ext = Path(filename or "").suffix.lower()
    if ext not in SUPPORTING_DOC_ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported document type. Allowed formats: PDF, PNG, JPG, JPEG.",
        )

    # Validate basic magic signatures
    if ext == ".pdf" and not content.startswith(b"%PDF"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid PDF signature.")
    if ext == ".png" and not content.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid PNG signature.")
    if ext in (".jpg", ".jpeg") and not content.startswith(b"\xff\xd8\xff"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid JPEG signature.")

    safe_name = sanitize_filename(filename or f"{category}{ext}", f"{category}{ext}")
    rel_key = f"{organization_id}/{po_id}/{category}/{uuid.uuid4()}_{safe_name}"
    stored_key = save_private_bytes(rel_key, content)
    return safe_name, stored_key


def _format_money(value: Any, currency: str) -> str:
    try:
        dec = Decimal(str(value or 0))
    except Exception:
        dec = Decimal("0.00")
    return f"{currency} {dec:,.2f}"


def _format_dt(dt: datetime | None) -> str:
    if dt is None:
        return "N/A"
    aware = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    return aware.strftime("%Y-%m-%d %H:%M UTC")


def render_purchase_order_pdf_bytes(
    *,
    po: PurchaseOrder,
    organization: Organization | None,
    supplier: Supplier | None,
    purchase_request: PurchaseRequest | None,
    rfq: RFQ | None,
    approver_label: str | None,
) -> bytes:
    """Render an official supplier-facing Purchase Order PDF using PyMuPDF."""
    doc = fitz.open()
    page_w, page_h = 595, 842  # A4 portrait
    margin = 40
    content_w = page_w - 2 * margin

    page = doc.new_page(width=page_w, height=page_h)
    y = 42.0

    def _new_page():
        nonlocal page, y
        page = doc.new_page(width=page_w, height=page_h)
        y = 45.0

    def _ensure_space(needed: float):
        if y + needed > page_h - 55:
            _new_page()

    org_name = (getattr(organization, "name", None) or "ProcureFlow AI Buyer Organization").strip()
    revision = int(getattr(po, "revision_number", 1) or 1)
    currency = po.currency or "INR"

    # Header Banner
    page.draw_rect(fitz.Rect(margin, y, page_w - margin, y + 66), color=(0.12, 0.25, 0.55), fill=(0.12, 0.25, 0.55))
    page.insert_text((margin + 14, y + 26), "PURCHASE ORDER", fontsize=18, fontname="helv", color=(1, 1, 1))
    page.insert_text((margin + 14, y + 46), f"{org_name}  •  ProcureFlow AI", fontsize=10, fontname="helv", color=(0.86, 0.91, 1.0))

    right_meta = f"PO #: {po.po_number}\nRevision: #{revision}\nIssued: {_format_dt(po.approved_at or po.created_at)}"
    page.insert_textbox(
        fitz.Rect(page_w - margin - 210, y + 10, page_w - margin - 12, y + 60),
        right_meta,
        fontsize=9,
        fontname="helv",
        color=(1, 1, 1),
        align=fitz.TEXT_ALIGN_RIGHT,
    )
    y += 82

    # Buyer / Supplier Two-Column Block
    sup_name = getattr(supplier, "name", None) or "Authorized Supplier"
    sup_email = getattr(supplier, "email", None) or "N/A"
    sup_phone = getattr(supplier, "phone", None) or "N/A"
    sup_addr = getattr(supplier, "address", None) or "N/A"
    sup_gst = getattr(supplier, "gst_number", None)

    supplier_lines = [
        f"SUPPLIER: {sup_name}",
        f"Email: {sup_email} | Phone: {sup_phone}",
        f"Address: {sup_addr}",
    ]
    if sup_gst:
        supplier_lines.append(f"Tax / GST ID: {sup_gst}")

    pr_title = getattr(purchase_request, "title", None) or "Approved Requisition"
    rfq_num = getattr(rfq, "rfq_number", None) or "Direct / Non-RFQ"
    delivery_txt = f"{po.delivery_days} days from issue" if po.delivery_days is not None else "Standard lead time"
    pay_terms = po.payment_terms or "Standard Net Terms"

    ref_lines = [
        f"REQUISITION REF: {pr_title}",
        f"RFQ REFERENCE: {rfq_num}",
        f"DELIVERY TIMELINE: {delivery_txt}",
        f"PAYMENT TERMS: {pay_terms}",
    ]

    box_h = 84
    col_w = (content_w - 12) / 2
    page.draw_rect(fitz.Rect(margin, y, margin + col_w, y + box_h), color=(0.85, 0.88, 0.92), fill=(0.97, 0.98, 0.99))
    page.insert_textbox(
        fitz.Rect(margin + 10, y + 8, margin + col_w - 10, y + box_h - 6),
        "\n".join(supplier_lines),
        fontsize=9,
        fontname="helv",
        color=(0.1, 0.14, 0.2),
    )

    right_x = margin + col_w + 12
    page.draw_rect(fitz.Rect(right_x, y, right_x + col_w, y + box_h), color=(0.85, 0.88, 0.92), fill=(0.97, 0.98, 0.99))
    page.insert_textbox(
        fitz.Rect(right_x + 10, y + 8, right_x + col_w - 10, y + box_h - 6),
        "\n".join(ref_lines),
        fontsize=9,
        fontname="helv",
        color=(0.1, 0.14, 0.2),
    )
    y += box_h + 18

    # Line Items Table Header
    page.insert_text((margin, y), "AUTHORIZED LINE ITEMS", fontsize=10, fontname="helv", color=(0.12, 0.25, 0.55))
    y += 8

    def _draw_table_header():
        nonlocal y
        page.draw_rect(fitz.Rect(margin, y, page_w - margin, y + 22), color=(0.82, 0.86, 0.9), fill=(0.93, 0.95, 0.98))
        page.insert_text((margin + 8, y + 15), "#", fontsize=8.5, fontname="helv", color=(0.2, 0.25, 0.35))
        page.insert_text((margin + 28, y + 15), "Item Description", fontsize=8.5, fontname="helv", color=(0.2, 0.25, 0.35))
        page.insert_text((margin + 280, y + 15), "Qty / Unit", fontsize=8.5, fontname="helv", color=(0.2, 0.25, 0.35))
        page.insert_text((margin + 365, y + 15), "Unit Price", fontsize=8.5, fontname="helv", color=(0.2, 0.25, 0.35))
        page.insert_text((margin + 445, y + 15), "Line Total", fontsize=8.5, fontname="helv", color=(0.2, 0.25, 0.35))
        y += 24

    _draw_table_header()

    items = po.line_items if isinstance(po.line_items, list) and po.line_items else [
        {
            "product_name": pr_title,
            "quantity": getattr(purchase_request, "quantity", 1) or 1,
            "unit": getattr(purchase_request, "unit", None) or "units",
            "unit_price": str(po.total_amount),
            "line_total": str(po.total_amount),
        }
    ]

    for idx, item in enumerate(items, start=1):
        _ensure_space(34)
        if y == 45.0:
            _draw_table_header()
        desc = str(item.get("product_name") or "Line Item")[:80]
        qty_str = f"{item.get('quantity', 1)} {item.get('unit', 'units')}"
        unit_p = _format_money(item.get("unit_price", 0), currency)
        line_t = _format_money(item.get("line_total", 0), currency)

        page.insert_text((margin + 8, y + 14), str(idx), fontsize=9, fontname="helv", color=(0.15, 0.18, 0.25))
        page.insert_textbox(fitz.Rect(margin + 28, y + 4, margin + 272, y + 28), desc, fontsize=9, fontname="helv", color=(0.1, 0.14, 0.2))
        page.insert_text((margin + 280, y + 14), qty_str[:18], fontsize=9, fontname="helv", color=(0.15, 0.18, 0.25))
        page.insert_text((margin + 365, y + 14), unit_p[:16], fontsize=9, fontname="helv", color=(0.15, 0.18, 0.25))
        page.insert_text((margin + 445, y + 14), line_t[:18], fontsize=9, fontname="helv", color=(0.1, 0.14, 0.2))
        page.draw_line((margin, y + 28), (page_w - margin, y + 28), color=(0.9, 0.92, 0.95), width=0.5)
        y += 30

    # Grand Total Box
    _ensure_space(60)
    y += 8
    page.draw_rect(fitz.Rect(page_w - margin - 230, y, page_w - margin, y + 32), color=(0.12, 0.25, 0.55), fill=(0.95, 0.97, 1.0))
    page.insert_text((page_w - margin - 218, y + 20), "GRAND TOTAL:", fontsize=10, fontname="helv", color=(0.12, 0.25, 0.55))
    page.insert_textbox(
        fitz.Rect(page_w - margin - 130, y + 8, page_w - margin - 10, y + 28),
        _format_money(po.total_amount, currency),
        fontsize=11,
        fontname="helv",
        color=(0.06, 0.15, 0.35),
        align=fitz.TEXT_ALIGN_RIGHT,
    )
    y += 48

    # Approved Notes
    if po.notes and po.notes.strip():
        _ensure_space(70)
        page.insert_text((margin, y), "APPROVED ORDER NOTES", fontsize=9.5, fontname="helv", color=(0.12, 0.25, 0.55))
        y += 6
        page.draw_rect(fitz.Rect(margin, y, page_w - margin, y + 46), color=(0.86, 0.88, 0.92), fill=(0.98, 0.98, 0.99))
        page.insert_textbox(
            fitz.Rect(margin + 10, y + 6, page_w - margin - 10, y + 42),
            po.notes.strip()[:500],
            fontsize=8.5,
            fontname="helv",
            color=(0.2, 0.24, 0.3),
        )
        y += 58

    # Authorization & Standard Terms
    _ensure_space(105)
    signatory = approver_label or (f"Authorized Approver ({str(po.approved_by)[:8]})" if po.approved_by else "Authorized Buyer")
    auth_line = f"Authorized Signatory: {signatory}   |   Approval Timestamp: {_format_dt(po.approved_at)}"
    page.insert_text((margin, y), auth_line, fontsize=9, fontname="helv", color=(0.15, 0.35, 0.2))
    y += 18

    terms_text = (
        "STANDARD PURCHASE ORDER TERMS:\n"
        "1. Supplier must acknowledge receipt of this Purchase Order via the secure ProcureFlow AI Supplier Portal.\n"
        "2. All goods/services must strictly conform to specifications referenced in the linked RFQ/Quotation.\n"
        "3. Reference PO Number and Revision Number on all packing slips, shipping notices, and invoices."
    )
    page.draw_line((margin, y), (page_w - margin, y), color=(0.82, 0.85, 0.9), width=0.7)
    y += 8
    page.insert_textbox(
        fitz.Rect(margin, y, page_w - margin, y + 60),
        terms_text,
        fontsize=8,
        fontname="helv",
        color=(0.35, 0.4, 0.48),
    )

    pdf_bytes = doc.tobytes(deflate=True)
    doc.close()
    return pdf_bytes


def get_current_approved_po_document(
    db: Session,
    *,
    organization_id: UUID,
    po: PurchaseOrder,
) -> PurchaseOrderDocument | None:
    revision = int(getattr(po, "revision_number", 1) or 1)
    docs = (
        db.query(PurchaseOrderDocument)
        .filter(
            PurchaseOrderDocument.organization_id == organization_id,
            PurchaseOrderDocument.purchase_order_id == po.id,
            PurchaseOrderDocument.revision_number == revision,
            PurchaseOrderDocument.document_type == "official_po_pdf",
        )
        .all()
    )
    if isinstance(docs, list) and docs:
        return docs[0]
    return None


def generate_purchase_order_pdf(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
) -> tuple[PurchaseOrderDocument, bool]:
    """
    Generate (or return existing) official supplier PDF for an approved, Issued PO.
    Returns (document_record, created_newly).
    """
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == membership.organization_id,
        )
        .first()
    )
    if not po:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase order not found.")

    if po.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Official PO PDF can only be generated for approved Purchase Orders (current approval_status='{po.approval_status}').",
        )
    if po.status not in ("Issued", "In Transit", "Delivered"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Official PO PDF cannot be generated while PO lifecycle status is '{po.status}'.",
        )

    revision = int(getattr(po, "revision_number", 1) or 1)
    existing_doc = get_current_approved_po_document(
        db,
        organization_id=membership.organization_id,
        po=po,
    )

    organization = db.query(Organization).filter(Organization.id == membership.organization_id).first()
    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == po.supplier_id, Supplier.organization_id == membership.organization_id)
        .first()
        if po.supplier_id
        else None
    )
    pr = (
        db.query(PurchaseRequest)
        .filter(PurchaseRequest.id == po.purchase_request_id, PurchaseRequest.organization_id == membership.organization_id)
        .first()
        if po.purchase_request_id
        else None
    )
    rfq = (
        db.query(RFQ)
        .filter(RFQ.id == po.rfq_id, RFQ.organization_id == membership.organization_id)
        .first()
        if po.rfq_id
        else None
    )

    approver_label = None
    approvals = (
        db.query(Approval)
        .filter(
            Approval.organization_id == membership.organization_id,
            Approval.purchase_order_id == po.id,
            Approval.decision == "approved",
        )
        .all()
    )
    if isinstance(approvals, list) and approvals:
        approvals.sort(key=lambda a: int(getattr(a, "cycle_number", 1) or 1), reverse=True)
        approver_label = approvals[0].approver_name

    # Reuse existing revision document record if present (avoid duplicate document rows for same revision)
    if existing_doc is not None:
        root = get_private_storage_root()
        target = (root / existing_doc.storage_key.lstrip("/\\")).resolve()
        if not target.is_file():
            pdf_bytes = render_purchase_order_pdf_bytes(
                po=po,
                organization=organization,
                supplier=supplier,
                purchase_request=pr,
                rfq=rfq,
                approver_label=approver_label,
            )
            save_private_bytes(existing_doc.storage_key, pdf_bytes)
        if po.current_document_id != existing_doc.id:
            po.current_document_id = existing_doc.id
            db.commit()
        return existing_doc, False

    pdf_bytes = render_purchase_order_pdf_bytes(
        po=po,
        organization=organization,
        supplier=supplier,
        purchase_request=pr,
        rfq=rfq,
        approver_label=approver_label,
    )
    checksum = hashlib.sha256(pdf_bytes).hexdigest()
    safe_filename = sanitize_filename(f"{po.po_number}-rev{revision}.pdf", "purchase_order.pdf")
    rel_key = f"{membership.organization_id}/{po.id}/rev_{revision}/{safe_filename}"
    stored_key = save_private_bytes(rel_key, pdf_bytes)
    now = datetime.now(timezone.utc)

    doc_record = PurchaseOrderDocument(
        id=uuid.uuid4(),
        organization_id=membership.organization_id,
        purchase_order_id=po.id,
        revision_number=revision,
        document_type="official_po_pdf",
        file_name=safe_filename,
        storage_key=stored_key,
        content_type="application/pdf",
        file_size_bytes=len(pdf_bytes),
        sha256_checksum=checksum,
        generated_by=membership.user_id,
        generated_at=now,
    )

    try:
        db.add(doc_record)
        db.flush()
        po.current_document_id = doc_record.id

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_pdf_generated",
            previous_status=po.status,
            new_status=po.status,
            details={
                "po_number": po.po_number,
                "document_id": str(doc_record.id),
                "revision_number": revision,
                "file_name": safe_filename,
                "file_size_bytes": len(pdf_bytes),
                "sha256_checksum": checksum,
            },
        )
        db.commit()
        db.refresh(doc_record)
        return doc_record, True
    except IntegrityError:
        db.rollback()
        fallback = get_current_approved_po_document(
            db,
            organization_id=membership.organization_id,
            po=po,
        )
        if fallback is not None:
            return fallback, False
        raise


def get_po_pdf_download(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> tuple[PurchaseOrderDocument, bytes]:
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == organization_id,
        )
        .first()
    )
    if not po:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase order not found.")
    if po.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Official PO PDF is unavailable for unapproved Purchase Orders.",
        )

    doc_record = get_current_approved_po_document(db, organization_id=organization_id, po=po)
    if doc_record is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No PDF document generated yet for the current approved PO revision.",
        )
    content = read_private_bytes(doc_record.storage_key)
    return doc_record, content


def list_po_documents(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> list[PurchaseOrderDocument]:
    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == po_id,
            PurchaseOrder.organization_id == organization_id,
        )
        .first()
    )
    if not po:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase order not found.")

    docs = (
        db.query(PurchaseOrderDocument)
        .filter(
            PurchaseOrderDocument.organization_id == organization_id,
            PurchaseOrderDocument.purchase_order_id == po.id,
        )
        .all()
    )
    doc_list = list(docs) if isinstance(docs, list) else []
    doc_list.sort(key=lambda d: (int(getattr(d, "revision_number", 1) or 1), str(getattr(d, "generated_at", "") or "")), reverse=True)
    return doc_list
