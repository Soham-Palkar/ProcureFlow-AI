"""
SQLAlchemy ORM Models for Phase 6.4: Purchase Order Execution & Lifecycle.

Tables:
- purchase_order_documents
- purchase_order_dispatches
- purchase_order_dispatch_attempts
- purchase_order_acknowledgements
- purchase_order_shipments
- purchase_order_delivery_confirmations
"""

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
    desc,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database.connection import Base


PO_DISPATCH_ALLOWED_STATUSES = (
    "not_sent",
    "pending",
    "sending",
    "sent",
    "failed",
    "reconciliation_required",
)

PO_ACK_ALLOWED_STATUSES = (
    "not_sent",
    "pending",
    "acknowledged",
    "issue_raised",
)

PO_SHIPMENT_ALLOWED_STATUSES = (
    "not_shipped",
    "in_transit",
    "delivery_reported",
    "delivered",
    "cancelled",
)


class PurchaseOrderDocument(Base):
    __tablename__ = "purchase_order_documents"

    __table_args__ = (
        UniqueConstraint(
            "purchase_order_id",
            "revision_number",
            "document_type",
            name="uq_po_documents_po_rev_type",
        ),
        CheckConstraint("file_size_bytes > 0", name="ck_po_documents_file_size"),
        CheckConstraint("revision_number >= 1", name="ck_po_documents_revision"),
        Index(
            "ix_po_documents_org_po_rev",
            "organization_id",
            "purchase_order_id",
            "revision_number",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    document_type = Column(
        String(40),
        nullable=False,
        default="official_po_pdf",
        server_default=text("'official_po_pdf'"),
    )
    file_name = Column(String(255), nullable=False)
    storage_key = Column(String(500), nullable=False)
    content_type = Column(
        String(100),
        nullable=False,
        default="application/pdf",
        server_default=text("'application/pdf'"),
    )
    file_size_bytes = Column(Integer, nullable=False)
    sha256_checksum = Column(String(128), nullable=False)
    generated_by = Column(UUID(as_uuid=True), nullable=True)
    generated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        kwargs.setdefault("document_type", "official_po_pdf")
        kwargs.setdefault("content_type", "application/pdf")
        super().__init__(**kwargs)


class PurchaseOrderDispatch(Base):
    __tablename__ = "purchase_order_dispatches"

    __table_args__ = (
        UniqueConstraint(
            "purchase_order_id",
            "revision_number",
            name="uq_po_dispatches_po_revision",
        ),
        CheckConstraint(
            "dispatch_status IN ('not_sent', 'pending', 'sending', 'sent', 'failed', 'reconciliation_required')",
            name="ck_po_dispatches_status",
        ),
        Index("ix_po_dispatches_org_po", "organization_id", "purchase_order_id"),
        Index("ix_po_dispatches_token_hash", "token_hash"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    document_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_order_documents.id", ondelete="SET NULL"),
        nullable=True,
    )
    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True,
    )
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    recipient_email = Column(String(255), nullable=False)
    dispatch_status = Column(
        String(30),
        nullable=False,
        default="pending",
        server_default=text("'pending'"),
    )
    attempt_count = Column(Integer, nullable=False, default=0, server_default=text("0"))
    last_attempt_at = Column(DateTime(timezone=True), nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)
    provider = Column(String(40), nullable=True)
    provider_message_id = Column(String(255), nullable=True)
    failure_category = Column(String(60), nullable=True)
    error_message = Column(Text, nullable=True)
    idempotency_key = Column(String(128), nullable=True)
    reconciled_at = Column(DateTime(timezone=True), nullable=True)
    reconciled_by = Column(UUID(as_uuid=True), nullable=True)
    reconciliation_notes = Column(Text, nullable=True)
    token_hash = Column(String(128), nullable=True, unique=True)
    token_expires_at = Column(DateTime(timezone=True), nullable=True)
    token_revoked_at = Column(DateTime(timezone=True), nullable=True)
    dispatched_by = Column(UUID(as_uuid=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        kwargs.setdefault("dispatch_status", "pending")
        kwargs.setdefault("attempt_count", 0)
        super().__init__(**kwargs)


class PurchaseOrderDispatchAttempt(Base):
    __tablename__ = "purchase_order_dispatch_attempts"

    __table_args__ = (
        CheckConstraint("status IN ('sending', 'sent', 'failed')", name="ck_po_dispatch_attempts_status"),
        Index(
            "ix_po_dispatch_attempts_org_po",
            "organization_id",
            "purchase_order_id",
            desc("attempted_at"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    dispatch_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_order_dispatches.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    attempt_number = Column(Integer, nullable=False)
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    recipient_email = Column(String(255), nullable=False)
    provider = Column(String(40), nullable=False)
    status = Column(String(30), nullable=False)
    provider_message_id = Column(String(255), nullable=True)
    failure_category = Column(String(60), nullable=True)
    error_message = Column(Text, nullable=True)
    idempotency_key = Column(String(128), nullable=True)
    reconciled_at = Column(DateTime(timezone=True), nullable=True)
    reconciled_by = Column(UUID(as_uuid=True), nullable=True)
    reconciliation_notes = Column(Text, nullable=True)
    attempted_by = Column(UUID(as_uuid=True), nullable=True)
    attempted_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        super().__init__(**kwargs)


class PurchaseOrderAcknowledgement(Base):
    __tablename__ = "purchase_order_acknowledgements"

    __table_args__ = (
        UniqueConstraint(
            "purchase_order_id",
            "revision_number",
            name="uq_po_acknowledgements_po_revision",
        ),
        CheckConstraint("status IN ('acknowledged', 'issue_raised')", name="ck_po_acknowledgements_status"),
        Index("ix_po_acknowledgements_org_po", "organization_id", "purchase_order_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    dispatch_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_order_dispatches.id", ondelete="SET NULL"),
        nullable=True,
    )
    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True,
    )
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    status = Column(String(40), nullable=False)
    reason = Column(Text, nullable=True)
    supplier_reference = Column(String(255), nullable=True)
    comments = Column(Text, nullable=True)
    acknowledged_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        super().__init__(**kwargs)


class PurchaseOrderShipment(Base):
    __tablename__ = "purchase_order_shipments"

    __table_args__ = (
        CheckConstraint(
            "status IN ('in_transit', 'delivery_reported', 'delivered', 'cancelled')",
            name="ck_po_shipments_status",
        ),
        Index(
            "ix_po_shipments_org_po",
            "organization_id",
            "purchase_order_id",
            desc("created_at"),
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True,
    )
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    shipment_reference = Column(String(120), nullable=False)
    carrier = Column(String(120), nullable=False)
    tracking_number = Column(String(120), nullable=False)
    dispatched_at = Column(DateTime(timezone=True), nullable=True)
    estimated_delivery_date = Column(DateTime(timezone=True), nullable=True)
    shipment_notes = Column(Text, nullable=True)
    supporting_document_name = Column(String(255), nullable=True)
    supporting_document_key = Column(String(500), nullable=True)
    status = Column(String(40), nullable=False, default="in_transit", server_default=text("'in_transit'"))
    submitted_by_actor = Column(
        String(40),
        nullable=False,
        default="supplier_token",
        server_default=text("'supplier_token'"),
    )
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        kwargs.setdefault("status", "in_transit")
        kwargs.setdefault("submitted_by_actor", "supplier_token")
        super().__init__(**kwargs)


class PurchaseOrderDeliveryConfirmation(Base):
    __tablename__ = "purchase_order_delivery_confirmations"

    __table_args__ = (
        CheckConstraint("source IN ('supplier_report', 'buyer_confirmation')", name="ck_po_delivery_source"),
        Index(
            "uq_po_delivery_buyer_confirmation",
            "purchase_order_id",
            unique=True,
            postgresql_where=text("source = 'buyer_confirmation'"),
        ),
        Index(
            "uq_po_delivery_supplier_report",
            "purchase_order_id",
            "revision_number",
            unique=True,
            postgresql_where=text("source = 'supplier_report'"),
        ),
        Index("ix_po_delivery_confirmations_org_po", "organization_id", "purchase_order_id"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, server_default=text("gen_random_uuid()"))
    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="CASCADE"),
        nullable=False,
    )
    shipment_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_order_shipments.id", ondelete="SET NULL"),
        nullable=True,
    )
    revision_number = Column(Integer, nullable=False, default=1, server_default=text("1"))
    source = Column(String(30), nullable=False)
    delivery_date = Column(DateTime(timezone=True), nullable=False)
    received_quantity = Column(Numeric(12, 2), nullable=True)
    line_item_receipts = Column(
        JSONB,
        nullable=False,
        default=list,
        server_default=text("'[]'::jsonb"),
    )
    notes = Column(Text, nullable=True)
    proof_document_name = Column(String(255), nullable=True)
    proof_document_key = Column(String(500), nullable=True)
    confirmed_by_user_id = Column(UUID(as_uuid=True), nullable=True)
    confirmed_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=text("NOW()"))

    def __init__(self, **kwargs):
        kwargs.setdefault("revision_number", 1)
        kwargs.setdefault("line_item_receipts", [])
        super().__init__(**kwargs)
