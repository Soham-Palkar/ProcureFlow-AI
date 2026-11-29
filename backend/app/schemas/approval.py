from datetime import datetime
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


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
    approver_name: str | None = None
    decision: str | None = None
    comments: str | None = None
    decided_at: datetime | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
