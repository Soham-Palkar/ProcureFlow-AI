"""
Shared Quotation Document Extraction & Gemini Analysis Pipeline (Phases 3 + 6.2).

Reused by:
- Internal manual analysis endpoint: POST /api/quotations/{quotation_id}/analyze
- Supplier RFQ portal background task after portal submission
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path
from uuid import UUID

from sqlalchemy.orm import Session

from app.database.connection import SessionLocal
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.services.quotation_analyzer import analyze_quotation
from app.services.quotation_extractor import extract_quotation
from app.services.specification_matcher import compare_specifications


logger = logging.getLogger(__name__)


def resolve_quotation_document_path(document_path_str: str) -> Path:
    """
    Resolve and path-traversal-validate a quotation document inside uploads/quotations.
    Raises ValueError if path escapes uploads/quotations, FileNotFoundError if missing.
    """
    base_directory = Path(__file__).resolve().parents[2]
    upload_directory = (base_directory / "uploads" / "quotations").resolve()
    document_path = (base_directory / document_path_str).resolve()

    try:
        document_path.relative_to(upload_directory)
    except ValueError as exc:
        raise ValueError("Invalid quotation document path") from exc

    if not document_path.is_file():
        raise FileNotFoundError("Quotation document not found on server")

    return document_path


def run_quotation_analysis(
    db: Session,
    quotation: Quotation,
    purchase_request: PurchaseRequest,
    *,
    preserve_existing_commercials: bool = False,
) -> dict:
    """
    Run text extraction, Gemini quotation analysis, and specification comparison
    on an uploaded Quotation document, persisting results onto the Quotation row.
    """
    if not quotation.document_path:
        raise ValueError("Upload a quotation document before analysis")

    document_path = resolve_quotation_document_path(quotation.document_path)
    requested_specs = (
        purchase_request.specifications
        if isinstance(purchase_request.specifications, dict)
        else {}
    )

    quotation.analysis_status = "processing"
    quotation.analysis_error = None
    db.commit()

    try:
        file_bytes = document_path.read_bytes()
        extracted = extract_quotation(file_bytes, document_path.name)
        extracted_text = extracted.get("text", "")

        if not extracted_text or not extracted_text.strip():
            raise ValueError(
                "No readable text found in quotation document. "
                "The document may require OCR."
            )

        ai_result = analyze_quotation(extracted_text)
        quotation_data = ai_result["data"]
        quoted_items = quotation_data.get("items", [])

        if not quoted_items:
            raise ValueError("Gemini could not identify any quoted products.")

        if len(quoted_items) > 1:
            matched_item = next(
                (
                    it
                    for it in quoted_items
                    if purchase_request.title.lower()
                    in (it.get("product_name") or "").lower()
                ),
                quoted_items[0],
            )
            item = matched_item
        else:
            item = quoted_items[0]

        quoted_specs = item.get("specifications", [])
        comparison = compare_specifications(
            requested_specs,
            quoted_specs,
            quoted_item=item,
        )

        comparisons = [
            {
                "product_name": item.get("product_name"),
                "comparison": comparison,
            }
        ]

        total_specs = comparison["total_specifications"]
        total_matched = comparison["matched"]
        total_mismatched = comparison["mismatched"]
        total_missing = comparison["missing"]
        total_not_comparable = comparison.get("not_comparable", 0)

        has_specs = total_specs > 0
        all_matched = has_specs and total_matched == total_specs

        analysis_result = {
            "quotation_id": str(quotation.id),
            "purchase_request_id": str(purchase_request.id),
            "model": ai_result.get("model"),
            "extraction": quotation_data,
            "specification_comparisons": comparisons,
            "summary": {
                "total_specifications": total_specs,
                "matched": total_matched,
                "mismatched": total_mismatched,
                "missing": total_missing,
                "not_comparable": total_not_comparable,
                "match_percentage": round(
                    (total_matched / (total_specs - total_not_comparable)) * 100,
                    2,
                )
                if (total_specs - total_not_comparable) > 0
                else 0.0,
                "overall_status": (
                    "match"
                    if all_matched
                    else "no_specifications"
                    if not has_specs
                    else "review_required"
                ),
                "has_specifications": has_specs,
                "message": (
                    "All technical specifications matched successfully."
                    if all_matched
                    else "No technical specifications were provided in this purchase request. Add requirements to enable technical comparison."
                    if not has_specs
                    else "Review Required: Specification variance or missing items detected."
                ),
            },
            "document_warning": extracted.get("warning"),
        }

        # Synchronize commercial scalar fields if absent (or always for internal uploads)
        if quotation_data.get("total_amount") is not None and (
            not preserve_existing_commercials or quotation.total_amount is None
        ):
            try:
                quotation.total_amount = Decimal(str(quotation_data["total_amount"]))
            except Exception:
                pass
        if quotation_data.get("currency") and (
            not preserve_existing_commercials or not quotation.currency
        ):
            quotation.currency = str(quotation_data["currency"])
        if quotation_data.get("delivery_days") is not None and (
            not preserve_existing_commercials or quotation.delivery_days is None
        ):
            try:
                quotation.delivery_days = int(quotation_data["delivery_days"])
            except Exception:
                pass
        if quotation_data.get("warranty") and (
            not preserve_existing_commercials or not quotation.warranty
        ):
            quotation.warranty = str(quotation_data["warranty"])
        if quotation_data.get("payment_terms") and (
            not preserve_existing_commercials or not quotation.payment_terms
        ):
            quotation.payment_terms = str(quotation_data["payment_terms"])

        quotation.analysis_result = analysis_result
        quotation.analysis_status = "completed"
        quotation.analyzed_at = datetime.now(timezone.utc)
        quotation.analysis_error = None

        db.commit()
        db.refresh(quotation)
        return analysis_result

    except Exception as error:
        db.rollback()
        refreshed = (
            db.query(Quotation)
            .filter(
                Quotation.id == quotation.id,
                Quotation.organization_id == quotation.organization_id,
            )
            .first()
        )
        if refreshed:
            refreshed.analysis_status = "failed"
            refreshed.analysis_error = str(error)[:1000]
            db.commit()
        raise


def process_portal_quotation_analysis(
    quotation_id: UUID,
    organization_id: UUID,
) -> None:
    """
    Background task entrypoint for supplier portal submissions.
    Preserves the submitted Quotation and document even if AI extraction fails,
    recording a retryable 'failed' analysis_status.
    """
    db = SessionLocal()
    try:
        quotation = (
            db.query(Quotation)
            .filter(
                Quotation.id == quotation_id,
                Quotation.organization_id == organization_id,
            )
            .first()
        )
        if not quotation:
            return

        purchase_request = (
            db.query(PurchaseRequest)
            .filter(
                PurchaseRequest.id == quotation.purchase_request_id,
                PurchaseRequest.organization_id == organization_id,
            )
            .first()
        )
        if not purchase_request:
            quotation.analysis_status = "failed"
            quotation.analysis_error = "Linked purchase request not found."
            db.commit()
            return

        run_quotation_analysis(
            db,
            quotation,
            purchase_request,
            preserve_existing_commercials=True,
        )
    except Exception as exc:
        logger.warning(
            "Background portal quotation analysis failed quotation_id=%s error=%s",
            quotation_id,
            type(exc).__name__,
        )
    finally:
        db.close()
