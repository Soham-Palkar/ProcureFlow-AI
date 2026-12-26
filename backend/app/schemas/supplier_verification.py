from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


ChecklistStatusLiteral = Literal["pending", "verified", "failed", "not_applicable"]


class ChecklistItem(BaseModel):
    key: str
    label: str
    status: ChecklistStatusLiteral = Field(default="pending", description="pending, verified, failed, not_applicable")
    notes: str | None = None
    verified_by: UUID | None = None
    verified_at: datetime | None = None
    is_mandatory: bool = True

    model_config = ConfigDict(from_attributes=True)


class ChecklistItemUpdate(BaseModel):
    key: str
    status: ChecklistStatusLiteral = Field(description="pending, verified, failed, not_applicable")
    notes: str | None = None


class SupplierDocumentCreate(BaseModel):
    document_type: str = Field(description="gst_certificate, pan_document, certificate_of_incorporation, iso_certificate, bank_cheque, other")
    title: str
    file_name: str
    file_size: int | None = None
    mime_type: str | None = None
    storage_path: str | None = None
    notes: str | None = None


class SupplierDocumentResponse(BaseModel):
    id: UUID
    supplier_id: UUID
    organization_id: UUID
    document_type: str
    title: str
    file_name: str
    file_size: int | None = None
    mime_type: str | None = None
    storage_path: str | None = None
    verification_status: str
    notes: str | None = None
    uploaded_by: UUID | None = None
    uploaded_by_name: str | None = None
    uploaded_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class SupplierAuditLogResponse(BaseModel):
    id: UUID
    supplier_id: UUID
    organization_id: UUID
    action: str
    previous_status: str | None = None
    new_status: str | None = None
    reviewer_id: UUID | None = None
    reviewer_email: str | None = None
    reason: str | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class SupplierReviewUpdate(BaseModel):
    legal_name: str | None = None
    business_registration_number: str | None = None
    country: str | None = None
    contact_person: str | None = None
    contact_type: str | None = None
    data_source: str | None = None
    is_contact_verified: bool | None = None
    bank_account_holder: str | None = None
    bank_name: str | None = None
    bank_account_number: str | None = None
    bank_ifsc_code: str | None = None
    internal_comments: str | None = None
    outstanding_issues: str | None = None
    checklist: list[ChecklistItemUpdate] | None = None


class SupplierReviewDetailResponse(BaseModel):
    id: UUID
    supplier_id: UUID
    organization_id: UUID
    supplier_name: str
    supplier_status: str
    supplier_category: str | None = None
    supplier_email: str | None = None
    supplier_phone: str | None = None
    supplier_website: str | None = None
    supplier_address: str | None = None
    supplier_gst_number: str | None = None

    legal_name: str | None = None
    business_registration_number: str | None = None
    country: str | None = None
    contact_person: str | None = None
    contact_type: str | None = None
    data_source: str | None = None
    is_contact_verified: bool = False

    bank_account_holder: str | None = None
    bank_name: str | None = None
    bank_account_number_masked: str | None = None
    bank_account_number_full: str | None = None
    bank_ifsc_code: str | None = None
    bank_document_ref: str | None = None

    internal_comments: str | None = None
    outstanding_issues: str | None = None
    checklist: list[dict] = Field(default_factory=list)

    reviewed_by: UUID | None = None
    reviewer_name: str | None = None
    reviewed_at: datetime | None = None

    documents: list[SupplierDocumentResponse] = Field(default_factory=list)
    audit_logs: list[SupplierAuditLogResponse] = Field(default_factory=list)

    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class ApproveSupplierRequest(BaseModel):
    comments: str | None = None


class RequestChangesRequest(BaseModel):
    reason: str = Field(min_length=3, description="Detailed explanation of changes or documents requested")
    issues: list[str] | None = None


class RejectSupplierRequest(BaseModel):
    reason: str = Field(min_length=3, description="Detailed reason for supplier rejection")

