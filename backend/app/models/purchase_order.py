from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database.connection import Base


PO_ALLOWED_APPROVAL_STATUSES = (
    "pending_approval",
    "approved",
    "rejected",
    "changes_requested",
)

PO_ALLOWED_SUPPLIER_DISPATCH_STATUSES = (
    "not_sent",
    "sent",
    "failed",
)

PO_EXECUTION_DISPATCH_ALLOWED_STATUSES = (
    "not_sent",
    "pending",
    "sending",
    "sent",
    "failed",
    "reconciliation_required",
)

PO_ALLOWED_ACKNOWLEDGEMENT_STATUSES = (
    "not_sent",
    "pending",
    "acknowledged",
    "issue_raised",
)

PO_ALLOWED_SHIPMENT_STATUSES = (
    "not_shipped",
    "in_transit",
    "delivery_reported",
    "delivered",
    "cancelled",
)


class PurchaseOrder(Base):
    __tablename__ = "purchase_orders"

    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "po_number",
            name="uq_purchase_orders_org_po_number",
        ),
        CheckConstraint(
            "approval_status IN ('pending_approval', 'approved', 'rejected', 'changes_requested')",
            name="ck_purchase_orders_approval_status",
        ),
        CheckConstraint(
            "supplier_dispatch_status IN ('not_sent', 'pending', 'sending', 'sent', 'failed', 'reconciliation_required')",
            name="ck_purchase_orders_supplier_dispatch_status",
        ),
        CheckConstraint(
            "acknowledgement_status IN ('not_sent', 'pending', 'acknowledged', 'issue_raised')",
            name="ck_purchase_orders_acknowledgement_status",
        ),
        CheckConstraint(
            "shipment_status IN ('not_shipped', 'in_transit', 'delivery_reported', 'delivered', 'cancelled')",
            name="ck_purchase_orders_shipment_status",
        ),
        Index("ix_purchase_orders_rfq_id", "rfq_id"),
        Index(
            "ix_purchase_orders_org_approver_status",
            "organization_id",
            "assigned_approver_id",
            "approval_status",
        ),
        Index(
            "uq_purchase_orders_active_quotation",
            "quotation_id",
            unique=True,
            postgresql_where=text(
                "quotation_id IS NOT NULL AND COALESCE(status, '') != 'Cancelled'"
            ),
        ),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        server_default=text("gen_random_uuid()")
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False
    )

    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True
    )

    purchase_request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_requests.id", ondelete="SET NULL"),
        nullable=True
    )

    quotation_id = Column(
        UUID(as_uuid=True),
        ForeignKey("quotations.id", ondelete="SET NULL"),
        nullable=True
    )

    # Phase 6 — RFQ link, commercial metadata, line items, approval workflow & supplier dispatch
    rfq_id = Column(
        UUID(as_uuid=True),
        ForeignKey("rfqs.id", ondelete="SET NULL"),
        nullable=True,
    )
    currency = Column(
        String(10),
        nullable=False,
        default="INR",
        server_default=text("'INR'"),
    )
    delivery_days = Column(Integer, nullable=True)
    payment_terms = Column(Text, nullable=True)
    notes = Column(Text, nullable=True)
    line_items = Column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )

    approval_status = Column(
        String(30),
        nullable=False,
        default="approved",
        server_default=text("'approved'"),
    )
    approved_by = Column(UUID(as_uuid=True), nullable=True)
    approved_at = Column(DateTime(timezone=True), nullable=True)

    # Phase 6.3 — Creator tracking (SoD), approver assignment & resubmission cycles
    created_by = Column(UUID(as_uuid=True), nullable=True)
    assigned_approver_id = Column(UUID(as_uuid=True), nullable=True)
    revision_number = Column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    resubmitted_at = Column(DateTime(timezone=True), nullable=True)
    last_change_request_reason = Column(Text, nullable=True)

    sent_to_supplier_at = Column(DateTime(timezone=True), nullable=True)
    supplier_dispatch_status = Column(
        String(30),
        nullable=False,
        default="not_sent",
        server_default=text("'not_sent'"),
    )

    # Phase 6.4 — PO Document, Supplier Acknowledgement, Shipment, Delivery & Cancellation
    current_document_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_order_documents.id", ondelete="SET NULL"),
        nullable=True,
    )
    acknowledgement_status = Column(
        String(40),
        nullable=False,
        default="not_sent",
        server_default=text("'not_sent'"),
    )
    acknowledged_at = Column(DateTime(timezone=True), nullable=True)
    shipment_status = Column(
        String(40),
        nullable=False,
        default="not_shipped",
        server_default=text("'not_shipped'"),
    )
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    cancelled_at = Column(DateTime(timezone=True), nullable=True)
    cancellation_reason = Column(Text, nullable=True)

    po_number = Column(String(100), nullable=False)
    total_amount = Column(Numeric(12, 2), nullable=False)
    status = Column(String(30), server_default=text("'Issued'"))
    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )

    # Relationships
    rfq = relationship(
        "RFQ",
        foreign_keys=[rfq_id],
    )
    quotation = relationship(
        "Quotation",
        foreign_keys=[quotation_id],
    )
    supplier = relationship(
        "Supplier",
        foreign_keys=[supplier_id],
    )
    purchase_request = relationship(
        "PurchaseRequest",
        foreign_keys=[purchase_request_id],
    )

    def __init__(self, **kwargs):
        kwargs.setdefault("currency", "INR")
        kwargs.setdefault("line_items", [])
        kwargs.setdefault("approval_status", "approved")
        kwargs.setdefault("supplier_dispatch_status", "not_sent")
        kwargs.setdefault("acknowledgement_status", "not_sent")
        kwargs.setdefault("shipment_status", "not_shipped")
        kwargs.setdefault("revision_number", 1)
        super().__init__(**kwargs)
