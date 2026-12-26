from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.supplier import Supplier
from app.models.organization_member import OrganizationMember
from app.schemas.purchase_request import (
    PurchaseRequestCreate,
    PurchaseRequestUpdate,
    PurchaseRequestResponse
)
from app.schemas.quotation_explanation import EvaluationExplanationResponse
from app.services.quotation_scoring import evaluate_and_rank_quotations
from app.services.quotation_explanation import generate_evaluation_explanation


class ScoringWeightsPayload(BaseModel):
    price: Optional[float] = Field(default=None, ge=0)
    delivery: Optional[float] = Field(default=None, ge=0)
    warranty: Optional[float] = Field(default=None, ge=0)
    payment_terms: Optional[float] = Field(default=None, ge=0)

router = APIRouter(
    prefix="/api/purchase-requests",
    tags=["Purchase Requests"]
)


@router.post(
    "/",
    response_model=PurchaseRequestResponse,
    status_code=status.HTTP_201_CREATED
)
def create_purchase_request(
    request_data: PurchaseRequestCreate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "requester")
    ),
    db: Session = Depends(get_db)
):
    purchase_request = PurchaseRequest(
        **request_data.model_dump(),
        organization_id=membership.organization_id
    )

    db.add(purchase_request)
    db.commit()
    db.refresh(purchase_request)

    return purchase_request


@router.get("/", response_model=list[PurchaseRequestResponse])
def get_purchase_requests(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    return db.query(PurchaseRequest).filter(
        PurchaseRequest.organization_id == membership.organization_id
    ).order_by(
        PurchaseRequest.created_at.desc()
    ).all()


@router.get("/{request_id}", response_model=PurchaseRequestResponse)
def get_purchase_request(
    request_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == request_id,
        PurchaseRequest.organization_id == membership.organization_id
    ).first()

    if not request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found"
        )

    return request


@router.patch("/{request_id}", response_model=PurchaseRequestResponse)
def update_purchase_request(
    request_id: UUID,
    request_data: PurchaseRequestUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "requester")
    ),
    db: Session = Depends(get_db)
):
    request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == request_id,
        PurchaseRequest.organization_id == membership.organization_id
    ).first()

    if not request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found"
        )

    updates = request_data.model_dump(exclude_unset=True)

    for field, value in updates.items():
        setattr(request, field, value)

    db.commit()
    db.refresh(request)

    return request


@router.delete("/{request_id}")
def delete_purchase_request(
    request_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db)
):
    request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == request_id,
        PurchaseRequest.organization_id == membership.organization_id
    ).first()

    if not request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found"
        )

    db.delete(request)
    db.commit()

    return {
        "message": "Purchase request deleted successfully"
    }


@router.post(
    "/{request_id}/evaluate-quotations",
    status_code=status.HTTP_200_OK,
)
def evaluate_quotations_for_purchase_request(
    request_id: UUID,
    weights_payload: Optional[ScoringWeightsPayload] = None,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    purchase_request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == request_id,
        PurchaseRequest.organization_id == membership.organization_id,
    ).first()

    if not purchase_request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found",
        )

    quotations = db.query(Quotation).filter(
        Quotation.purchase_request_id == request_id,
        Quotation.organization_id == membership.organization_id,
    ).all()

    if not quotations:
        raise HTTPException(
            status_code=404,
            detail="No quotations found for this purchase request",
        )

    custom_weights = (
        weights_payload.model_dump(exclude_none=True)
        if weights_payload
        else None
    )

    try:
        evaluation_result = evaluate_and_rank_quotations(
            purchase_request=purchase_request,
            quotations=quotations,
            custom_weights=custom_weights,
        )
    except ValueError as val_err:
        raise HTTPException(
            status_code=422,
            detail=str(val_err),
        )

    now = datetime.now(timezone.utc)
    for q in quotations:
        if q.id in evaluation_result.get("quotations_evaluated", {}):
            combined = evaluation_result["quotations_evaluated"][q.id]
            q.evaluation_result = combined
            q.evaluation_status = (
                "evaluated"
                if combined.get("overall_status") != "not_evaluable"
                else "failed"
            )
            q.evaluated_at = now

    db.commit()

    return evaluation_result


@router.post(
    "/{request_id}/generate-evaluation-explanation",
    response_model=EvaluationExplanationResponse,
    status_code=status.HTTP_200_OK,
)
def generate_evaluation_explanation_endpoint(
    request_id: UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    purchase_request = db.query(PurchaseRequest).filter(
        PurchaseRequest.id == request_id,
        PurchaseRequest.organization_id == membership.organization_id,
    ).first()

    if not purchase_request:
        raise HTTPException(
            status_code=404,
            detail="Purchase request not found",
        )

    quotations = db.query(Quotation).filter(
        Quotation.purchase_request_id == request_id,
        Quotation.organization_id == membership.organization_id,
    ).all()

    if not quotations:
        raise HTTPException(
            status_code=404,
            detail="No quotations found for this purchase request",
        )

    # Check that quotations have been evaluated by Task 1.3
    evaluated_quotes = [
        q for q in quotations
        if q.evaluation_result and isinstance(q.evaluation_result, dict) and q.evaluation_status == "evaluated"
    ]
    if not evaluated_quotes:
        raise HTTPException(
            status_code=400,
            detail="Quotations must be evaluated before an explanation can be generated. Run /evaluate-quotations first.",
        )

    # Resolve supplier names
    supplier_ids = [q.supplier_id for q in quotations if q.supplier_id]
    suppliers = (
        db.query(Supplier).filter(Supplier.id.in_(supplier_ids)).all()
        if supplier_ids
        else []
    )
    supplier_name_map = {s.id: s.name for s in suppliers}

    # Extract purchase request summary
    pr_summary = {
        "id": str(purchase_request.id),
        "title": purchase_request.title,
        "category": purchase_request.category,
        "quantity": purchase_request.quantity,
        "unit": purchase_request.unit,
        "specifications": purchase_request.specifications or {},
        "budget": float(purchase_request.budget) if purchase_request.budget else None,
    }

    # Extract evaluation summary from persisted evaluation results
    first_eval = evaluated_quotes[0].evaluation_result
    ranking_meta = first_eval.get("ranking", {})
    comm_meta = first_eval.get("commercial_evaluation", {})

    comparison_status = ranking_meta.get("comparison_status", "competitive_evaluation")
    total_quotes = len(quotations)
    total_eligible = len([
        q for q in quotations
        if q.evaluation_result and q.evaluation_result.get("is_eligible_for_ranking")
    ])
    total_disqualified = len([
        q for q in quotations
        if q.evaluation_result and q.evaluation_result.get("is_disqualified")
    ])

    # Find recommended quotation ID if competitive
    recommended_q_id = None
    if comparison_status == "competitive_evaluation":
        for q in quotations:
            if (
                q.evaluation_result
                and q.evaluation_result.get("ranking", {}).get("is_recommended")
            ):
                recommended_q_id = str(q.id)
                break

    evaluation_summary = {
        "comparison_status": comparison_status,
        "total_quotations": total_quotes,
        "eligible_quotations": total_eligible,
        "disqualified_quotations": total_disqualified,
        "recommended_quotation_id": recommended_q_id,
        "common_effective_weights": comm_meta.get("effective_weights", {}),
        "common_active_criteria": comm_meta.get("common_active_criteria", []),
        "common_excluded_criteria": comm_meta.get("common_excluded_criteria", {}),
    }

    # Assemble quotation summaries
    quotations_data = []
    for q in quotations:
        q_eval = q.evaluation_result or {}
        c_eval = q_eval.get("commercial_evaluation", {})
        r_info = q_eval.get("ranking", {})
        criteria = c_eval.get("criteria", {})

        quotations_data.append({
            "id": str(q.id),
            "supplier_name": supplier_name_map.get(q.supplier_id, "Unknown Supplier"),
            "overall_status": q_eval.get("overall_status"),
            "is_eligible_for_ranking": q_eval.get("is_eligible_for_ranking", False),
            "is_disqualified": q_eval.get("is_disqualified", False),
            "disqualification_reasons": q_eval.get("disqualification_reasons", []),
            "rank": r_info.get("rank"),
            "is_recommended": r_info.get("is_recommended", False),
            "weighted_score": c_eval.get("weighted_score"),
            "currency": q.currency,
            "total_amount": float(q.total_amount) if q.total_amount is not None else None,
            "delivery_days": q.delivery_days,
            "warranty": q.warranty,
            "payment_terms": q.payment_terms,
            "criteria_scores": {
                c: criteria.get(c, {}).get("score")
                for c in ("price", "delivery", "warranty", "payment_terms")
            },
        })

    # Call AI explanation service
    try:
        explanation = generate_evaluation_explanation(
            purchase_request_summary=pr_summary,
            evaluation_summary=evaluation_summary,
            quotations_data=quotations_data,
        )
    except TimeoutError as te:
        raise HTTPException(
            status_code=504,
            detail=f"Gemini request timed out: {str(te)}",
        )
    except RuntimeError as re_err:
        err_str = str(re_err)
        if "quota" in err_str.lower() or "429" in err_str:
            raise HTTPException(
                status_code=429,
                detail=f"Gemini quota or rate limit exceeded: {err_str}",
            )
        raise HTTPException(
            status_code=502,
            detail=f"Gemini service error: {err_str}",
        )
    except ValueError as ve:
        raise HTTPException(
            status_code=502,
            detail=f"AI returned invalid or malformed explanation: {str(ve)}",
        )
    except Exception as exc:
        raise HTTPException(
            status_code=500,
            detail=f"Unexpected error while generating explanation: {str(exc)}",
        )

    # Persist explanation without modifying scoring or technical compliance data
    explanation_dict = explanation.model_dump()
    for q in quotations:
        if q.evaluation_result and isinstance(q.evaluation_result, dict):
            q_eval = dict(q.evaluation_result)
            q_eval["ai_explanation"] = explanation_dict
            q.evaluation_result = q_eval

    db.commit()

    return explanation
