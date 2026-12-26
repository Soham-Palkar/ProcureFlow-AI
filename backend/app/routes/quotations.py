import uuid
from pathlib import Path
from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    UploadFile,
    File,
    status,
)
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.quotation import Quotation
from app.models.supplier import Supplier
from app.models.purchase_request import PurchaseRequest
from app.models.organization_member import OrganizationMember

from app.schemas.quotation import (
    QuotationCreate,
    QuotationUpdate,
    QuotationResponse,
)

from app.services.quotation_extractor import extract_quotation
from app.services.quotation_analysis_pipeline import run_quotation_analysis
from app.services.quotation_analyzer import analyze_quotation
from app.services.specification_matcher import compare_specifications
from app.services.technical_compliance import evaluate_technical_compliance


router = APIRouter(
    prefix="/api/quotations",
    tags=["Quotations"],
)


def reset_quotation_analysis(quotation: Quotation):
    quotation.analysis_result = None
    quotation.analysis_status = "not_analyzed"
    quotation.analyzed_at = None
    quotation.analysis_error = None

    quotation.evaluation_result = None
    quotation.evaluation_status = "not_evaluated"
    quotation.evaluated_at = None


@router.post(
    "/",
    response_model=QuotationResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_quotation(
    quotation_data: QuotationCreate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    supplier = db.query(Supplier).filter(
        Supplier.id == quotation_data.supplier_id,
        Supplier.organization_id == membership.organization_id
    ).first()

    if not supplier:
        raise HTTPException(
            status_code=404,
            detail="Supplier not found in your organization",
        )

    purchase_request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == quotation_data.purchase_request_id,
        PurchaseRequest.organization_id == membership.organization_id
    ).first()

    if not purchase_request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found in your organization",
        )

    quotation = Quotation(
        **quotation_data.model_dump(),
        organization_id=membership.organization_id
    )

    db.add(quotation)
    db.commit()
    db.refresh(quotation)

    return quotation


@router.get("/", response_model=list[QuotationResponse])
def get_quotations(
    purchase_request_id: UUID | None = None,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    query = db.query(Quotation).filter(
        Quotation.organization_id == membership.organization_id
    )
    if purchase_request_id:
        query = query.filter(Quotation.purchase_request_id == purchase_request_id)

    return query.order_by(Quotation.created_at.desc()).all()


@router.get("/{quotation_id}", response_model=QuotationResponse)
def get_quotation(
    quotation_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    return quotation


@router.patch("/{quotation_id}", response_model=QuotationResponse)
def update_quotation(
    quotation_id: UUID,
    quotation_data: QuotationUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    updates = quotation_data.model_dump(exclude_unset=True)

    if updates:
        for field, value in updates.items():
            setattr(quotation, field, value)

        # Updated quotation data invalidates old results.
        reset_quotation_analysis(quotation)

        db.commit()
        db.refresh(quotation)

    return quotation


@router.delete("/{quotation_id}")
def delete_quotation(
    quotation_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin")
    ),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    db.delete(quotation)
    db.commit()

    return {
        "message": "Quotation deleted successfully"
    }


@router.post("/{quotation_id}/upload")
async def upload_quotation_document(
    quotation_id: UUID,
    file: UploadFile = File(...),
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    file_bytes = await file.read()

    try:
        extracted = extract_quotation(
            file_bytes,
            file.filename or "",
        )
    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error),
        )

    extension = Path(file.filename or "").suffix.lower()
    stored_filename = f"{uuid.uuid4()}{extension}"

    upload_directory = (
        Path(__file__).resolve().parents[2]
        / "uploads"
        / "quotations"
    )

    upload_directory.mkdir(
        parents=True,
        exist_ok=True,
    )

    file_path = upload_directory / stored_filename

    try:
        file_path.write_bytes(file_bytes)

        quotation.document_path = (
            f"uploads/quotations/{stored_filename}"
        )

        # New document means old results are no longer valid.
        reset_quotation_analysis(quotation)

        db.commit()
        db.refresh(quotation)

    except Exception:
        db.rollback()

        if file_path.exists():
            file_path.unlink()

        raise HTTPException(
            status_code=500,
            detail="Could not save quotation document",
        )

    return {
        "message": "Quotation document uploaded successfully",
        "quotation_id": str(quotation.id),
        "filename": extracted["filename"],
        "file_type": extracted["file_type"],
        "document_path": quotation.document_path,
        "extracted_text": extracted["text"],
        "warning": extracted["warning"],
    }


@router.post("/{quotation_id}/analyze")
def analyze_quotation_endpoint(
    quotation_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    purchase_request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == quotation.purchase_request_id,
        PurchaseRequest.organization_id == membership.organization_id
    ).first()

    if not purchase_request:
        raise HTTPException(
            status_code=404,
            detail="Linked purchase request not found",
        )

    if not quotation.document_path:
        raise HTTPException(
            status_code=400,
            detail="Upload a quotation document before analysis",
        )

    try:
        analysis_result = run_quotation_analysis(db, quotation, purchase_request)
        return {
            "message": "Quotation analysis completed successfully",
            "analysis_status": quotation.analysis_status,
            "analysis": analysis_result,
        }
    except FileNotFoundError:
        raise HTTPException(
            status_code=404,
            detail="Quotation document not found on server",
        )
    except ValueError as error:
        err_msg = str(error)
        if err_msg == "Invalid quotation document path":
            raise HTTPException(status_code=400, detail=err_msg)
        raise HTTPException(status_code=422, detail=err_msg)
    except Exception:
        raise HTTPException(
            status_code=502,
            detail=(
                "Quotation analysis failed. "
                "Check the server logs and retry."
            ),
        )


@router.post("/{quotation_id}/evaluate-compliance")
def evaluate_quotation_compliance_endpoint(
    quotation_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    quotation = db.query(Quotation).filter(
        Quotation.id == quotation_id,
        Quotation.organization_id == membership.organization_id,
    ).first()

    if not quotation:
        raise HTTPException(
            status_code=404,
            detail="Quotation not found",
        )

    purchase_request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == quotation.purchase_request_id,
        PurchaseRequest.organization_id == membership.organization_id,
    ).first()

    if not purchase_request:
        raise HTTPException(
            status_code=404,
            detail="Linked purchase request not found",
        )

    if quotation.analysis_status != "completed" or not quotation.analysis_result:
        raise HTTPException(
            status_code=400,
            detail="Quotation must be analyzed before technical compliance can be evaluated.",
        )

    compliance_result = evaluate_technical_compliance(
        purchase_request=purchase_request,
        quotation=quotation,
    )

    quotation.evaluation_result = compliance_result
    quotation.evaluation_status = (
        "evaluated" if compliance_result.get("overall_status") != "not_evaluable" else "failed"
    )
    quotation.evaluated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(quotation)

    return {
        "message": "Technical compliance evaluated successfully",
        "evaluation_status": quotation.evaluation_status,
        "evaluation": quotation.evaluation_result,
    }
