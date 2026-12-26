from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.purchase_order import PurchaseOrderResponse


class ApprovalCreate(BaseModel):
    purchase_request_id: UUID
    approver_name: str | None = None
    decision: str = Field(default="pending")  # approved, rejected, changes_requested
    comments: str | None = None


class ApprovalDecisionUpdate(BaseModel):
    decision: str = Field(..., pattern="^(approved|rejected|changes_requested)$")
    comments: str | None = None
    approver_name: str | None = None


class ApprovalResponse(BaseModel):
    id: UUID
    organization_id: UUID
    purchase_request_id: UUID | None = None
    approval_type: str | None = None
    quotation_id: UUID | None = None
    supplier_id: UUID | None = None
    purchase_order_id: UUID | None = None
    approver_user_id: UUID | None = None
    approver_name: str | None = None
    assigned_to_user_id: UUID | None = None
    assigned_by_user_id: UUID | None = None
    assigned_at: datetime | None = None
    cycle_number: int | None = None
    requested_by_user_id: UUID | None = None
    decision: str | None = None
    comments: str | None = None
    decided_at: datetime | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PendingPOApprovalResponse(BaseModel):
    approval_id: UUID
    cycle_number: int = 1
    decision: str = "pending"
    assigned_to_user_id: UUID | None = None
    assigned_by_user_id: UUID | None = None
    assigned_at: datetime | None = None
    requested_by_user_id: UUID | None = None
    comments: str | None = None
    created_at: datetime | None = None
    purchase_order: PurchaseOrderResponse
    supplier_name: str | None = None
    purchase_request_title: str | None = None
    purchase_request_budget: Decimal | None = None
    rfq_number: str | None = None
    quotation_score: Decimal | None = None
    quotation_rank: int | None = None
    quotation_compliance_status: str | None = None
    technical_compliance_summary: dict[str, Any] = Field(default_factory=dict)
    can_current_user_decide: bool = False
    blocked_reason: str | None = None
