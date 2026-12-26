from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


class PurchaseOrderCreate(BaseModel):
    supplier_id: UUID | None = None
    purchase_request_id: UUID | None = None
    quotation_id: UUID | None = None
    po_number: str = Field(min_length=2, max_length=100)
    total_amount: Decimal = Field(gt=0)
    status: str = "Issued"


class PurchaseOrderGenerateRequest(BaseModel):
    """
    Strict PO generation request schema (Phase 6.3.1).
    Only accepts quotation_id and optional user notes; all commercial,
    supplier, PR, RFQ, approval, and dispatch values are resolved server-side.
    """

    model_config = ConfigDict(extra="forbid")

    quotation_id: UUID
    notes: str | None = Field(default=None, max_length=2000)


class POLineItemInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    product_name: str = Field(min_length=1, max_length=300)
    quantity: int = Field(gt=0)
    unit: str = Field(default="units", min_length=1, max_length=50)
    unit_price: Decimal = Field(gt=0)
    line_total: Decimal | None = Field(default=None, gt=0)
    currency: str | None = Field(default=None, max_length=16)
    specifications: dict[str, Any] = Field(default_factory=dict)


class POAssignApproverRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approver_user_id: UUID


class POApproveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    comments: str | None = Field(default=None, max_length=2000)


class _POReasonRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=2000)

    @field_validator("reason")
    @classmethod
    def _strip_non_empty_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Reason must contain at least 3 non-whitespace characters.")
        return cleaned


class PORejectRequest(_POReasonRequest):
    pass


class PORequestChangesRequest(_POReasonRequest):
    pass


class POResubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    delivery_days: int | None = Field(default=None, gt=0)
    payment_terms: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=2000)
    total_amount: Decimal | None = Field(default=None, gt=0)
    line_items: list[POLineItemInput] | None = None
    resubmission_notes: str | None = Field(default=None, max_length=2000)
    approver_user_id: UUID | None = None


class PurchaseOrderStatusUpdate(BaseModel):
    status: str = Field(..., pattern="^(Issued|In Transit|Delivered|Cancelled)$")


class EligibleApproverResponse(BaseModel):
    user_id: UUID
    role: str
    label: str


class POApprovalCycleResponse(BaseModel):
    id: UUID
    cycle_number: int = 1
    decision: str | None = None
    assigned_to_user_id: UUID | None = None
    assigned_by_user_id: UUID | None = None
    assigned_at: datetime | None = None
    approver_user_id: UUID | None = None
    approver_name: str | None = None
    requested_by_user_id: UUID | None = None
    comments: str | None = None
    decided_at: datetime | None = None
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class POAuditEventResponse(BaseModel):
    id: UUID
    actor_user_id: UUID | None = None
    actor_role: str | None = None
    action: str
    previous_status: str | None = None
    new_status: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PurchaseOrderResponse(BaseModel):
    id: UUID
    organization_id: UUID
    supplier_id: UUID | None = None
    purchase_request_id: UUID | None = None
    quotation_id: UUID | None = None
    rfq_id: UUID | None = None
    po_number: str
    total_amount: Decimal
    currency: str = "INR"
    delivery_days: int | None = None
    payment_terms: str | None = None
    notes: str | None = None
    line_items: list[dict[str, Any]] = Field(default_factory=list)
    status: str | None = None
    approval_status: str = "approved"
    approved_by: UUID | None = None
    approved_at: datetime | None = None
    created_by: UUID | None = None
    assigned_approver_id: UUID | None = None
    revision_number: int = 1
    resubmitted_at: datetime | None = None
    last_change_request_reason: str | None = None
    sent_to_supplier_at: datetime | None = None
    supplier_dispatch_status: str = "not_sent"
    current_document_id: UUID | None = None
    acknowledgement_status: str = "not_sent"
    acknowledged_at: datetime | None = None
    shipment_status: str = "not_shipped"
    delivered_at: datetime | None = None
    cancelled_at: datetime | None = None
    cancellation_reason: str | None = None
    created_at: datetime | None = None

    # Enriched display fields (nullable for backward compatibility)
    supplier_name: str | None = None
    purchase_request_title: str | None = None
    rfq_number: str | None = None
    approval_id: UUID | None = None

    model_config = ConfigDict(from_attributes=True)


class POApprovalHistoryResponse(BaseModel):
    purchase_order: PurchaseOrderResponse
    approval_cycles: list[POApprovalCycleResponse] = Field(default_factory=list)
    audit_events: list[POAuditEventResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Phase 6.4 — PO Execution, PDF, Dispatch, Acknowledgement, Shipment & Delivery
# ---------------------------------------------------------------------------

class PODocumentResponse(BaseModel):
    id: UUID
    purchase_order_id: UUID
    revision_number: int = 1
    document_type: str = "official_po_pdf"
    file_name: str
    content_type: str = "application/pdf"
    file_size_bytes: int
    sha256_checksum: str
    generated_by: UUID | None = None
    generated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PODispatchResponse(BaseModel):
    id: UUID
    purchase_order_id: UUID
    document_id: UUID | None = None
    supplier_id: UUID | None = None
    revision_number: int = 1
    recipient_email: str
    dispatch_status: str
    attempt_count: int = 0
    last_attempt_at: datetime | None = None
    sent_at: datetime | None = None
    provider: str | None = None
    provider_message_id: str | None = None
    failure_category: str | None = None
    error_message: str | None = None
    idempotency_key: str | None = None
    reconciled_at: datetime | None = None
    reconciled_by: UUID | None = None
    reconciliation_notes: str | None = None
    token_expires_at: datetime | None = None
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PODispatchAttemptResponse(BaseModel):
    id: UUID
    dispatch_id: UUID
    purchase_order_id: UUID
    attempt_number: int
    revision_number: int = 1
    recipient_email: str
    provider: str
    status: str
    provider_message_id: str | None = None
    failure_category: str | None = None
    error_message: str | None = None
    idempotency_key: str | None = None
    reconciled_at: datetime | None = None
    reconciled_by: UUID | None = None
    reconciliation_notes: str | None = None
    attempted_by: UUID | None = None
    attempted_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PODispatchReconcileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    outcome: str = Field(..., pattern="^(confirm_sent|confirm_failed)$")
    provider_message_id: str | None = Field(default=None, max_length=255)
    notes: str = Field(..., min_length=3, max_length=2000)

    @field_validator("notes")
    @classmethod
    def _clean_reconcile_notes(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Reconciliation notes must contain at least 3 characters.")
        return cleaned


class PODispatchActionResponse(BaseModel):
    purchase_order: PurchaseOrderResponse
    dispatch: PODispatchResponse
    latest_attempt: PODispatchAttemptResponse


class PODispatchHistoryResponse(BaseModel):
    purchase_order: PurchaseOrderResponse
    dispatches: list[PODispatchResponse] = Field(default_factory=list)
    attempts: list[PODispatchAttemptResponse] = Field(default_factory=list)


class POAcknowledgementResponse(BaseModel):
    id: UUID
    purchase_order_id: UUID
    revision_number: int = 1
    status: str
    reason: str | None = None
    supplier_reference: str | None = None
    comments: str | None = None
    acknowledged_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class POShipmentResponse(BaseModel):
    id: UUID
    purchase_order_id: UUID
    revision_number: int = 1
    shipment_reference: str
    carrier: str
    tracking_number: str
    dispatched_at: datetime | None = None
    estimated_delivery_date: datetime | None = None
    shipment_notes: str | None = None
    supporting_document_name: str | None = None
    status: str
    submitted_by_actor: str = "supplier_token"
    created_at: datetime | None = None
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PODeliveryConfirmationResponse(BaseModel):
    id: UUID
    purchase_order_id: UUID
    shipment_id: UUID | None = None
    revision_number: int = 1
    source: str
    delivery_date: datetime
    received_quantity: Decimal | None = None
    line_item_receipts: list[dict[str, Any]] = Field(default_factory=list)
    notes: str | None = None
    proof_document_name: str | None = None
    confirmed_by_user_id: UUID | None = None
    confirmed_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class POConfirmDeliveryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    delivery_date: datetime | None = None
    received_quantity: Decimal | None = Field(default=None, gt=0)
    notes: str | None = Field(default=None, max_length=2000)


class POCancelRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=3, max_length=2000)
    override_in_transit: bool = False

    @field_validator("reason")
    @classmethod
    def _clean_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Cancellation reason must contain at least 3 characters.")
        return cleaned


class POExecutionOverviewResponse(BaseModel):
    purchase_order: PurchaseOrderResponse
    documents: list[PODocumentResponse] = Field(default_factory=list)
    dispatches: list[PODispatchResponse] = Field(default_factory=list)
    dispatch_attempts: list[PODispatchAttemptResponse] = Field(default_factory=list)
    current_acknowledgement: POAcknowledgementResponse | None = None
    acknowledgements: list[POAcknowledgementResponse] = Field(default_factory=list)
    shipments: list[POShipmentResponse] = Field(default_factory=list)
    delivery_confirmations: list[PODeliveryConfirmationResponse] = Field(default_factory=list)
    audit_events: list[POAuditEventResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Public Token-Gated Supplier PO Portal Schemas (Strictly Sanitized)
# ---------------------------------------------------------------------------

class SupplierPortalPOAcknowledgeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    supplier_reference: str | None = Field(default=None, max_length=200)
    comments: str | None = Field(default=None, max_length=2000)


class SupplierPortalPORaiseIssueRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=5, max_length=2000)
    supplier_reference: str | None = Field(default=None, max_length=200)
    comments: str | None = Field(default=None, max_length=2000)

    @field_validator("reason")
    @classmethod
    def _clean_issue_reason(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Issue reason must contain at least 5 characters.")
        return cleaned


class SupplierPortalAcknowledgementSummary(BaseModel):
    revision_number: int = 1
    status: str
    reason: str | None = None
    supplier_reference: str | None = None
    comments: str | None = None
    acknowledged_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class SupplierPortalShipmentSummary(BaseModel):
    shipment_reference: str
    carrier: str
    tracking_number: str
    dispatched_at: datetime | None = None
    estimated_delivery_date: datetime | None = None
    shipment_notes: str | None = None
    supporting_document_name: str | None = None
    status: str
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class SupplierPortalDeliverySummary(BaseModel):
    revision_number: int = 1
    source: str
    delivery_date: datetime
    received_quantity: Decimal | None = None
    notes: str | None = None
    proof_document_name: str | None = None
    confirmed_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class SupplierPortalPOResponse(BaseModel):
    organization_name: str
    supplier_name: str
    po_number: str
    issue_date: datetime | None = None
    revision_number: int = 1
    order_title: str
    currency: str
    total_amount: Decimal
    delivery_days: int | None = None
    payment_terms: str | None = None
    line_items: list[dict[str, Any]] = Field(default_factory=list)
    lifecycle_status: str | None = None
    acknowledgement_status: str
    shipment_status: str
    acknowledgement_deadline: datetime | None = None
    pdf_available: bool = False
    pdf_filename: str | None = None
    current_acknowledgement: SupplierPortalAcknowledgementSummary | None = None
    shipments: list[SupplierPortalShipmentSummary] = Field(default_factory=list)
    delivery_confirmations: list[SupplierPortalDeliverySummary] = Field(default_factory=list)
    can_acknowledge: bool = False
    can_submit_shipment: bool = False
    can_report_delivery: bool = False
