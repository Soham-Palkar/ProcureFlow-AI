"""
Strictly Sanitized Public Supplier RFQ Portal Schemas (Phase 6.2).

Never serializes raw ORM models, internal IDs (organization_id, supplier_id,
purchase_request_id, created_by), internal budgets, internal notes,
other suppliers, evaluation scores, or token hashes.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


class SupplierPortalRFQResponse(BaseModel):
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
    rfq_status: str
    organization_name: str
    supplier_name: str
    invitation_status: str
    submitted_at: datetime | None = None
    declined_at: datetime | None = None
    can_submit: bool
    can_decline: bool


class SupplierPortalSubmissionResponse(BaseModel):
    message: str
    rfq_number: str
    invitation_status: str
    submitted_at: datetime
    analysis_status: str


class SupplierPortalDeclineRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=1000)


class SupplierPortalDeclineResponse(BaseModel):
    message: str
    rfq_number: str
    invitation_status: str
    declined_at: datetime
