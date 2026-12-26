import copy
import logging
import uuid
from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, status
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.supplier import Supplier
from app.models.organization_member import OrganizationMember
from app.models.supplier_verification import (
    SupplierReview,
    SupplierDocument,
    SupplierAuditLog,
    DEFAULT_CHECKLIST,
)
from app.schemas.supplier_verification import (
    SupplierReviewUpdate,
    SupplierReviewDetailResponse,
    SupplierDocumentCreate,
    SupplierDocumentResponse,
    SupplierAuditLogResponse,
    ApproveSupplierRequest,
    RequestChangesRequest,
    RejectSupplierRequest,
)

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/suppliers",
    tags=["Supplier Verification"]
)

ALLOWED_DOCUMENT_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".doc", ".docx"}
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MB


def _mask_account_number(account_no: str | None) -> str | None:
    if not account_no:
        return None
    clean = account_no.strip()
    if len(clean) <= 4:
        return "****"
    return f"**** **** **** {clean[-4:]}"


_ALLOWED_CHECKLIST_STATUSES = {"pending", "verified", "failed", "not_applicable"}
_PASSING_MANDATORY_STATUSES = {"verified", "not_applicable"}
_DEFAULT_CHECKLIST_META = {item["key"]: item for item in DEFAULT_CHECKLIST}


def _normalize_checklist(raw_checklist: list | None) -> list[dict]:
    """
    Return a deep-copied checklist containing all canonical mandatory/optional items
    while preserving any extra persisted items. Canonical keys always keep their
    authoritative label and is_mandatory policy.
    """
    existing_by_key: dict[str, dict] = {}
    extras: list[dict] = []
    if isinstance(raw_checklist, list):
        for entry in raw_checklist:
            if not isinstance(entry, dict):
                continue
            key = entry.get("key")
            if not key:
                continue
            item_copy = copy.deepcopy(entry)
            if key in _DEFAULT_CHECKLIST_META:
                existing_by_key[key] = item_copy
            else:
                extras.append(item_copy)

    normalized: list[dict] = []
    for template in DEFAULT_CHECKLIST:
        key = template["key"]
        base = copy.deepcopy(template)
        if key in existing_by_key:
            saved = existing_by_key[key]
            saved_status = saved.get("status")
            base["status"] = saved_status if saved_status in _ALLOWED_CHECKLIST_STATUSES else "pending"
            base["notes"] = saved.get("notes") if saved.get("notes") is not None else ""
            base["verified_by"] = saved.get("verified_by")
            base["verified_at"] = saved.get("verified_at")
        normalized.append(base)

    normalized.extend(extras)
    return normalized


def _get_or_create_review(db: Session, supplier: Supplier, membership: OrganizationMember) -> SupplierReview:
    review = db.query(SupplierReview).filter(
        SupplierReview.supplier_id == supplier.id,
        SupplierReview.organization_id == membership.organization_id
    ).first()

    if not review:
        import uuid as _uuid
        review = SupplierReview(
            id=_uuid.uuid4(),
            supplier_id=supplier.id,
            organization_id=membership.organization_id,
            legal_name=supplier.name,
            country=supplier.address or "Standard Location",
            contact_person=None,
            contact_type="Primary",
            data_source="Imported / Manual",
            is_contact_verified=False,
            checklist=copy.deepcopy(DEFAULT_CHECKLIST),
        )
        db.add(review)
        db.commit()
        db.refresh(review)

    return review


# ---------------------------------------------------------------------------
# 1. GET /api/suppliers/{supplier_id}/review
# ---------------------------------------------------------------------------
@router.get("/{supplier_id}/review", response_model=SupplierReviewDetailResponse)
def get_supplier_review(
    supplier_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    review = _get_or_create_review(db, supplier, membership)

    docs = db.query(SupplierDocument).filter(
        SupplierDocument.supplier_id == supplier.id,
        SupplierDocument.organization_id == membership.organization_id
    ).order_by(SupplierDocument.uploaded_at.desc()).all()

    audits = db.query(SupplierAuditLog).filter(
        SupplierAuditLog.supplier_id == supplier.id,
        SupplierAuditLog.organization_id == membership.organization_id
    ).order_by(SupplierAuditLog.created_at.desc()).all()

    # Mask banking info if not owner, admin, or procurement_manager
    can_view_sensitive = membership.role in ("owner", "admin", "procurement_manager")
    masked_acc = _mask_account_number(review.bank_account_number)
    full_acc = review.bank_account_number if can_view_sensitive else None

    return SupplierReviewDetailResponse(
        id=review.id or supplier.id,
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        supplier_name=supplier.name,
        supplier_status=supplier.status or "pending",
        supplier_category=supplier.category,
        supplier_email=supplier.email,
        supplier_phone=supplier.phone,
        supplier_website=supplier.website,
        supplier_address=supplier.address,
        supplier_gst_number=supplier.gst_number,
        legal_name=review.legal_name,
        business_registration_number=review.business_registration_number,
        country=review.country,
        contact_person=review.contact_person,
        contact_type=review.contact_type,
        data_source=review.data_source,
        is_contact_verified=bool(review.is_contact_verified),
        bank_account_holder=review.bank_account_holder,
        bank_name=review.bank_name,
        bank_account_number_masked=masked_acc,
        bank_account_number_full=full_acc,
        bank_ifsc_code=review.bank_ifsc_code,
        bank_document_ref=review.bank_document_ref,
        internal_comments=review.internal_comments,
        outstanding_issues=review.outstanding_issues,
        checklist=_normalize_checklist(review.checklist),
        reviewed_by=review.reviewed_by,
        reviewer_name=review.reviewer_name,
        reviewed_at=review.reviewed_at,
        documents=[SupplierDocumentResponse.model_validate(d) for d in docs],
        audit_logs=[SupplierAuditLogResponse.model_validate(a) for a in audits],
        created_at=review.created_at,
        updated_at=review.updated_at,
    )


# ---------------------------------------------------------------------------
# 2. PUT /api/suppliers/{supplier_id}/review
# ---------------------------------------------------------------------------
@router.put("/{supplier_id}/review", response_model=SupplierReviewDetailResponse)
def update_supplier_review(
    supplier_id: UUID,
    payload: SupplierReviewUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    review = _get_or_create_review(db, supplier, membership)
    prev_status = supplier.status

    # If supplier is currently pending and review begins, transition to under_review
    if supplier.status == "pending":
        supplier.status = "under_review"
        audit = SupplierAuditLog(
            supplier_id=supplier.id,
            organization_id=membership.organization_id,
            action="review_started",
            previous_status="pending",
            new_status="under_review",
            reviewer_id=membership.user_id,
            reason="Supplier review started by reviewer",
        )
        db.add(audit)

    # Update basic fields if provided
    update_data = payload.model_dump(exclude_unset=True)
    for field in [
        "legal_name", "business_registration_number", "country",
        "contact_person", "contact_type", "data_source", "is_contact_verified",
        "bank_account_holder", "bank_name", "bank_ifsc_code",
        "internal_comments", "outstanding_issues"
    ]:
        if field in update_data and update_data[field] is not None:
            setattr(review, field, update_data[field])

    if "bank_account_number" in update_data and update_data["bank_account_number"]:
        review.bank_account_number = update_data["bank_account_number"].strip()

    # Update checklist items if provided.
    # Always deep-copy and mark JSONB column modified so SQLAlchemy persists in-place dict updates.
    if payload.checklist is not None:
        current_checklist = _normalize_checklist(review.checklist)
        now_iso = datetime.now(timezone.utc).isoformat()

        for item_update in payload.checklist:
            found = False
            for existing in current_checklist:
                if existing.get("key") == item_update.key:
                    existing["status"] = item_update.status
                    if item_update.notes is not None:
                        existing["notes"] = item_update.notes
                    if item_update.status in ("verified", "failed", "not_applicable"):
                        existing["verified_by"] = str(membership.user_id)
                        existing["verified_at"] = now_iso
                    else:
                        existing["verified_by"] = None
                        existing["verified_at"] = None
                    found = True
                    break
            if not found:
                current_checklist.append({
                    "key": item_update.key,
                    "label": item_update.key.replace("_", " ").title(),
                    "status": item_update.status,
                    "notes": item_update.notes or "",
                    "verified_by": str(membership.user_id) if item_update.status != "pending" else None,
                    "verified_at": now_iso if item_update.status != "pending" else None,
                    "is_mandatory": True,
                })

        review.checklist = current_checklist
        flag_modified(review, "checklist")

    review.updated_at = datetime.now(timezone.utc)
    review.reviewed_by = membership.user_id
    db.commit()
    db.refresh(review)
    db.refresh(supplier)

    return get_supplier_review(supplier_id=supplier_id, membership=membership, db=db)


# ---------------------------------------------------------------------------
# 3. POST /api/suppliers/{supplier_id}/documents
# ---------------------------------------------------------------------------
@router.post("/{supplier_id}/documents", response_model=SupplierDocumentResponse, status_code=status.HTTP_201_CREATED)
def upload_supplier_document(
    supplier_id: UUID,
    payload: SupplierDocumentCreate | None = None,
    document_type: str = Form(None),
    title: str = Form(None),
    notes: str = Form(None),
    file: UploadFile = File(None),
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    doc_type = document_type or (payload.document_type if payload else None)
    doc_title = title or (payload.title if payload else None)
    doc_notes = notes or (payload.notes if payload else None)

    if not doc_type or not doc_title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="document_type and title are required"
        )

    file_name = "document.pdf"
    file_size = 0
    mime_type = "application/pdf"
    storage_path = None

    if file:
        file_name = file.filename or "uploaded_file"
        # Validate extension
        ext = ("." + file_name.split(".")[-1].lower()) if "." in file_name else ""
        if ext not in ALLOWED_DOCUMENT_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_DOCUMENT_EXTENSIONS))}"
            )

        # Read contents to check size (in memory for size validation)
        content = file.file.read()
        file_size = len(content)
        if file_size > MAX_FILE_SIZE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"File exceeds maximum allowed size of 10MB (got {file_size / (1024*1024):.2f}MB)"
            )
        mime_type = file.content_type or "application/octet-stream"
        storage_path = f"private/organizations/{membership.organization_id}/suppliers/{supplier.id}/{file_name}"
    elif payload:
        file_name = payload.file_name
        file_size = payload.file_size or 0
        mime_type = payload.mime_type or "application/pdf"
        storage_path = payload.storage_path or f"private/organizations/{membership.organization_id}/suppliers/{supplier.id}/{file_name}"

    doc = SupplierDocument(
        id=uuid.uuid4(),
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        document_type=doc_type,
        title=doc_title,
        file_name=file_name,
        file_size=file_size,
        mime_type=mime_type,
        storage_path=storage_path,
        verification_status="verified",
        notes=doc_notes,
        uploaded_by=membership.user_id,
    )
    db.add(doc)

    # Record audit log
    audit = SupplierAuditLog(
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        action="document_uploaded",
        previous_status=supplier.status,
        new_status=supplier.status,
        reviewer_id=membership.user_id,
        reason=f"Uploaded document '{doc_title}' ({doc_type})"
    )
    db.add(audit)

    db.commit()
    db.refresh(doc)

    return doc


# ---------------------------------------------------------------------------
# 4. GET /api/suppliers/{supplier_id}/documents
# ---------------------------------------------------------------------------
@router.get("/{supplier_id}/documents", response_model=list[SupplierDocumentResponse])
def get_supplier_documents(
    supplier_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    return db.query(SupplierDocument).filter(
        SupplierDocument.supplier_id == supplier.id,
        SupplierDocument.organization_id == membership.organization_id
    ).order_by(SupplierDocument.uploaded_at.desc()).all()


# ---------------------------------------------------------------------------
# 5. POST /api/suppliers/{supplier_id}/approve
# ---------------------------------------------------------------------------
@router.post("/{supplier_id}/approve", response_model=SupplierReviewDetailResponse)
def approve_supplier(
    supplier_id: UUID,
    payload: ApproveSupplierRequest = ApproveSupplierRequest(),
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    review = _get_or_create_review(db, supplier, membership)

    # Validation: Require all mandatory verification items in persisted checklist to pass
    checklist = _normalize_checklist(review.checklist)
    incomplete_checks = []
    for item in checklist:
        if item.get("is_mandatory", True):
            item_status = item.get("status")
            if item_status not in _PASSING_MANDATORY_STATUSES:
                incomplete_checks.append(item.get("label", item.get("key", "Unknown Check")))

    if incomplete_checks:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Cannot approve supplier: the following mandatory verification checks are incomplete or failed: "
                f"{', '.join(incomplete_checks)}. Complete and save these checks before approving."
            )
        )

    prev_status = supplier.status
    now_utc = datetime.now(timezone.utc)

    supplier.status = "approved"
    review.reviewed_by = membership.user_id
    review.reviewed_at = now_utc
    if payload.comments:
        review.internal_comments = payload.comments

    # Audit history
    audit = SupplierAuditLog(
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        action="approved",
        previous_status=prev_status,
        new_status="approved",
        reviewer_id=membership.user_id,
        reason=payload.comments or "Supplier verified and approved for procurement operations.",
    )
    db.add(audit)

    db.commit()
    db.refresh(supplier)
    db.refresh(review)

    return get_supplier_review(supplier_id=supplier_id, membership=membership, db=db)


# ---------------------------------------------------------------------------
# 6. POST /api/suppliers/{supplier_id}/request-changes
# ---------------------------------------------------------------------------
@router.post("/{supplier_id}/request-changes", response_model=SupplierReviewDetailResponse)
def request_changes_for_supplier(
    supplier_id: UUID,
    payload: RequestChangesRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    if not payload.reason.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A specific reason or list of requested changes is required."
        )

    review = _get_or_create_review(db, supplier, membership)
    prev_status = supplier.status
    now_utc = datetime.now(timezone.utc)

    supplier.status = "changes_requested"
    review.outstanding_issues = payload.reason
    review.reviewed_by = membership.user_id
    review.reviewed_at = now_utc

    # Audit history
    audit = SupplierAuditLog(
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        action="changes_requested",
        previous_status=prev_status,
        new_status="changes_requested",
        reviewer_id=membership.user_id,
        reason=payload.reason,
    )
    db.add(audit)

    db.commit()
    db.refresh(supplier)
    db.refresh(review)

    return get_supplier_review(supplier_id=supplier_id, membership=membership, db=db)


# ---------------------------------------------------------------------------
# 7. POST /api/suppliers/{supplier_id}/reject
# ---------------------------------------------------------------------------
@router.post("/{supplier_id}/reject", response_model=SupplierReviewDetailResponse)
def reject_supplier(
    supplier_id: UUID,
    payload: RejectSupplierRequest,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    supplier = db.query(Supplier).filter(
        Supplier.id == supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supplier not found in your organization"
        )

    if not payload.reason.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A rejection reason is required."
        )

    review = _get_or_create_review(db, supplier, membership)
    prev_status = supplier.status
    now_utc = datetime.now(timezone.utc)

    supplier.status = "rejected"
    review.reviewed_by = membership.user_id
    review.reviewed_at = now_utc
    review.internal_comments = f"Rejected: {payload.reason}"

    # Audit history
    audit = SupplierAuditLog(
        supplier_id=supplier.id,
        organization_id=membership.organization_id,
        action="rejected",
        previous_status=prev_status,
        new_status="rejected",
        reviewer_id=membership.user_id,
        reason=payload.reason,
    )
    db.add(audit)

    db.commit()
    db.refresh(supplier)
    db.refresh(review)

    return get_supplier_review(supplier_id=supplier_id, membership=membership, db=db)
