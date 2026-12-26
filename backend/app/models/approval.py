from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database.connection import Base


APPROVAL_ALLOWED_TYPES = (
    "purchase_request",
    "purchase_order",
)


class Approval(Base):
    __tablename__ = "approvals"

    __table_args__ = (
        CheckConstraint(
            "approval_type IN ('purchase_request', 'purchase_order')",
            name="ck_approvals_approval_type",
        ),
        Index("ix_approvals_quotation_id", "quotation_id"),
        Index("ix_approvals_purchase_order_id", "purchase_order_id"),
        Index("ix_approvals_po_cycle", "purchase_order_id", "cycle_number"),
        Index(
            "ix_approvals_org_assigned_decision",
            "organization_id",
            "assigned_to_user_id",
            "decision",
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

    purchase_request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_requests.id", ondelete="CASCADE"),
        nullable=True
    )

    # Phase 6 — Quotation & Purchase Order approval linkage
    approval_type = Column(
        String(30),
        nullable=False,
        default="purchase_request",
        server_default=text("'purchase_request'"),
    )
    quotation_id = Column(
        UUID(as_uuid=True),
        ForeignKey("quotations.id", ondelete="SET NULL"),
        nullable=True,
    )
    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True,
    )
    purchase_order_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_orders.id", ondelete="SET NULL"),
        nullable=True,
    )
    approver_user_id = Column(UUID(as_uuid=True), nullable=True)

    # Phase 6.3 — Approver assignment & multi-cycle tracking
    assigned_to_user_id = Column(UUID(as_uuid=True), nullable=True)
    assigned_by_user_id = Column(UUID(as_uuid=True), nullable=True)
    assigned_at = Column(DateTime(timezone=True), nullable=True)
    cycle_number = Column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    requested_by_user_id = Column(UUID(as_uuid=True), nullable=True)

    approver_name = Column(String(255), nullable=True)
    decision = Column(String(30), nullable=True)
    comments = Column(Text, nullable=True)
    decided_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )

    # Relationships
    purchase_request = relationship(
        "PurchaseRequest",
        foreign_keys=[purchase_request_id],
    )
    quotation = relationship(
        "Quotation",
        foreign_keys=[quotation_id],
    )
    supplier = relationship(
        "Supplier",
        foreign_keys=[supplier_id],
    )
    purchase_order = relationship(
        "PurchaseOrder",
        foreign_keys=[purchase_order_id],
    )

    def __init__(self, **kwargs):
        kwargs.setdefault("approval_type", "purchase_request")
        kwargs.setdefault("cycle_number", 1)
        super().__init__(**kwargs)
