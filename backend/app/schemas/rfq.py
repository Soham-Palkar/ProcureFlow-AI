from __future__ import annotations

from datetime import date, datetime, timezone
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _ensure_future_utc_deadline(value: datetime) -> datetime:
    dt = value
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)

    if dt <= datetime.now(timezone.utc):
        raise ValueError("submission_deadline must be in the future.")
    return dt


class RFQCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    purchase_request_id: UUID
    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = None
    category: str | None = Field(default=None, max_length=100)
    quantity: int | None = Field(default=None, gt=0)
    unit: str | None = Field(default=None, max_length=50)
    specifications: dict[str, Any] | None = None
    delivery_requirements: str | None = None
    required_by: date | None = None
    submission_deadline: datetime

    @field_validator("submission_deadline")
    @classmethod
    def validate_deadline(cls, v: datetime) -> datetime:
        return _ensure_future_utc_deadline(v)


class RFQUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=2, max_length=255)
    description: str | None = None
    category: str | None = Field(default=None, max_length=100)
    quantity: int | None = Field(default=None, gt=0)
    unit: str | None = Field(default=None, max_length=50)
    specifications: dict[str, Any] | None = None
    delivery_requirements: str | None = None
    required_by: date | None = None
    submission_deadline: datetime | None = None

    @field_validator("submission_deadline")
    @classmethod
    def validate_deadline(cls, v: datetime | None) -> datetime | None:
        if v is None:
            return None
        return _ensure_future_utc_deadline(v)


class RFQInvitationCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    supplier_id: UUID | None = None
    supplier_ids: list[UUID] | None = None

    @model_validator(mode="after")
    def validate_suppliers(self) -> "RFQInvitationCreate":
        if self.supplier_id is None and not self.supplier_ids:
            raise ValueError("Provide either supplier_id or a non-empty supplier_ids list.")
        return self

    def resolved_supplier_ids(self) -> list[UUID]:
        ids: list[UUID] = []
        if self.supplier_id is not None:
            ids.append(self.supplier_id)
        if self.supplier_ids:
            ids.extend(self.supplier_ids)
        return ids


class RFQInvitationResponse(BaseModel):
    """Public/internal API view of an invitation — intentionally omits token_hash."""

    id: UUID
    organization_id: UUID
    rfq_id: UUID
    supplier_id: UUID
    supplier_name: str | None = None
    supplier_email: str
    status: str
    invited_at: datetime | None = None
    last_viewed_at: datetime | None = None
    submitted_at: datetime | None = None
    declined_at: datetime | None = None
    decline_reason: str | None = None
    reminder_count: int = 0
    last_reminded_at: datetime | None = None
    last_email_status: str | None = None
    last_email_error: str | None = None
    quotation_id: UUID | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class RFQResponse(BaseModel):
    id: UUID
    organization_id: UUID
    purchase_request_id: UUID
    rfq_number: str
    title: str
    description: str | None = None
    category: str | None = None
    quantity: int
    unit: str | None = None
    specifications: dict[str, Any] = Field(default_factory=dict)
    delivery_requirements: str | None = None
    required_by: date | None = None
    submission_deadline: datetime
    status: str
    created_by: UUID
    published_at: datetime | None = None
    closed_at: datetime | None = None
    closure_reason: str | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None
    invitation_count: int = 0

    model_config = ConfigDict(from_attributes=True)


class RFQListResponse(BaseModel):
    items: list[RFQResponse] = Field(default_factory=list)
    total: int = 0


class RFQDetailResponse(RFQResponse):
    invitations: list[RFQInvitationResponse] = Field(default_factory=list)


class RFQCloseRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=1000)


class RFQPublishResponse(BaseModel):
    rfq: RFQDetailResponse
    total_invitations: int
    emails_sent: int
    emails_failed: int
    warnings: list[str] = Field(default_factory=list)


class RFQReminderResponse(BaseModel):
    invitation: RFQInvitationResponse
    email_sent: bool
    email_status: str
    error: str | None = None


class ProcurementAuditLogResponse(BaseModel):
    id: UUID
    organization_id: UUID
    entity_type: str
    entity_id: UUID
    action: str
    actor_type: str
    actor_id: UUID | None = None
    actor_label: str | None = None
    previous_status: str | None = None
    new_status: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)
