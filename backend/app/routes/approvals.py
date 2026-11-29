from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database.connection import get_db
from app.core.auth import get_current_membership, require_roles
from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.schemas.approval import ApprovalCreate, ApprovalDecisionUpdate, ApprovalResponse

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

    approval.decision = data.decision
    approval.comments = data.comments
    approval.approver_name = data.approver_name or f"User {str(membership.user_id)[:8]}"
    approval.decided_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(approval)
    return approval
