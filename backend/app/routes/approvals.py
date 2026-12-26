from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.routes.purchase_orders import _enrich_po_responses
from app.schemas.approval import (
    ApprovalCreate,
    ApprovalDecisionUpdate,
    ApprovalResponse,
    PendingPOApprovalResponse,
)
from app.services.purchase_order_approval_service import (
    decide_po_approval,
    list_pending_po_approvals,
)

router = APIRouter(
    prefix="/api/approvals",
    tags=["Approvals"]
)


@router.post("/", response_model=ApprovalResponse, status_code=status.HTTP_201_CREATED)
def create_approval(
    data: ApprovalCreate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager", "requester")
    ),
    db: Session = Depends(get_db)
):
    approval = Approval(
        **data.model_dump(),
        organization_id=membership.organization_id
    )
    db.add(approval)
    db.commit()
    db.refresh(approval)
    return approval


@router.get("/", response_model=list[ApprovalResponse])
def list_approvals(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    return db.query(Approval).filter(
        Approval.organization_id == membership.organization_id
    ).order_by(Approval.created_at.desc()).all()


@router.get("/pending", response_model=list[PendingPOApprovalResponse])
def list_pending_approvals(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    rows = list_pending_po_approvals(db, membership=membership)
    if not rows:
        return []

    po_list = [row["po"] for row in rows]
    enriched_pos = _enrich_po_responses(db, po_list, membership.organization_id)
    enriched_map = {p.id: p for p in enriched_pos}

    results: list[PendingPOApprovalResponse] = []
    for row in rows:
        approval = row["approval"]
        po = row["po"]
        enriched_po = enriched_map.get(po.id)
        if enriched_po is None:
            continue
        results.append(
            PendingPOApprovalResponse(
                approval_id=approval.id,
                cycle_number=int(getattr(approval, "cycle_number", 1) or 1),
                decision=approval.decision or "pending",
                assigned_to_user_id=approval.assigned_to_user_id or po.assigned_approver_id,
                assigned_by_user_id=approval.assigned_by_user_id,
                assigned_at=approval.assigned_at,
                requested_by_user_id=approval.requested_by_user_id or po.created_by,
                comments=approval.comments,
                created_at=approval.created_at,
                purchase_order=enriched_po,
                supplier_name=row["supplier_name"],
                purchase_request_title=row["purchase_request_title"],
                purchase_request_budget=row["purchase_request_budget"],
                rfq_number=row["rfq_number"],
                quotation_score=row["quotation_score"],
                quotation_rank=row["quotation_rank"],
                quotation_compliance_status=row["quotation_compliance_status"],
                technical_compliance_summary=row["technical_compliance_summary"],
                can_current_user_decide=row["can_current_user_decide"],
                blocked_reason=row["blocked_reason"],
            )
        )
    return results


@router.get("/{approval_id}", response_model=ApprovalResponse)
def get_approval(
    approval_id: UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db)
):
    approval = db.query(Approval).filter(
        Approval.id == approval_id,
        Approval.organization_id == membership.organization_id
    ).first()

    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")

    return approval


@router.post("/{approval_id}/decision", response_model=ApprovalResponse)
def record_decision(
    approval_id: UUID,
    data: ApprovalDecisionUpdate,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "approver")
    ),
    db: Session = Depends(get_db)
):
    approval = db.query(Approval).filter(
        Approval.id == approval_id,
        Approval.organization_id == membership.organization_id
    ).first()

    if not approval:
        raise HTTPException(status_code=404, detail="Approval request not found")

    if approval.approval_type == "purchase_order" and approval.purchase_order_id is not None:
        _, updated_approval = decide_po_approval(
            db,
            membership=membership,
            po_id=approval.purchase_order_id,
            decision=data.decision,
            comments=data.comments,
        )
        return updated_approval

    approval.decision = data.decision
    approval.comments = data.comments
    approval.approver_name = data.approver_name or f"User {str(membership.user_id)[:8]}"
    approval.decided_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(approval)
    return approval
