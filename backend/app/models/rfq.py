"""
SQLAlchemy models for Phase 6 RFQ & Supplier Invitation lifecycle.

Tables:
    rfqs             — Request for Quotation linked to a PurchaseRequest
    rfq_invitations  — Supplier invitations, hashed portal tokens, and tracking
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database.connection import Base


RFQ_ALLOWED_STATUSES = (
    "draft",
    "published",
    "closed",
    "expired",
    "cancelled",
)

RFQ_INVITATION_ALLOWED_STATUSES = (
    "pending",
    "sent",
    "delivery_failed",
    "viewed",
    "submitted",
    "declined",
    "expired",
    "revoked",
)


class RFQ(Base):
    __tablename__ = "rfqs"

    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "rfq_number",
            name="uq_rfqs_organization_rfq_number",
        ),
        CheckConstraint(
            "status IN ('draft', 'published', 'closed', 'expired', 'cancelled')",
            name="ck_rfqs_status",
        ),
        Index("ix_rfqs_organization_status", "organization_id", "status"),
        Index("ix_rfqs_purchase_request_id", "purchase_request_id"),
        Index("ix_rfqs_status_submission_deadline", "status", "submission_deadline"),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )

    purchase_request_id = Column(
        UUID(as_uuid=True),
        ForeignKey("purchase_requests.id", ondelete="CASCADE"),
        nullable=False,
    )

    rfq_number = Column(String(50), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    category = Column(String(100), nullable=True)

    quantity = Column(Integer, nullable=False)
    unit = Column(String(50), nullable=True)

    specifications = Column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )

    delivery_requirements = Column(Text, nullable=True)
    required_by = Column(Date, nullable=True)
    submission_deadline = Column(DateTime(timezone=True), nullable=False)

    status = Column(
        String(30),
        nullable=False,
        default="draft",
        server_default=text("'draft'"),
    )

    created_by = Column(UUID(as_uuid=True), nullable=False)

    published_at = Column(DateTime(timezone=True), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    closure_reason = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("NOW()"),
    )

    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        onupdate=func.now(),
        server_default=text("NOW()"),
    )

    # Relationships
    organization = relationship(
        "Organization",
        foreign_keys=[organization_id],
    )
    purchase_request = relationship(
        "PurchaseRequest",
        foreign_keys=[purchase_request_id],
    )
    invitations = relationship(
        "RFQInvitation",
        back_populates="rfq",
        cascade="all, delete-orphan",
        foreign_keys="[RFQInvitation.rfq_id]",
    )
    quotations = relationship(
        "Quotation",
        back_populates="rfq",
        foreign_keys="[Quotation.rfq_id]",
    )

    def __init__(self, **kwargs):
        kwargs.setdefault("status", "draft")
        kwargs.setdefault("specifications", {})
        super().__init__(**kwargs)


class RFQInvitation(Base):
    __tablename__ = "rfq_invitations"

    __table_args__ = (
        UniqueConstraint(
            "rfq_id",
            "supplier_id",
            name="uq_rfq_invitations_rfq_supplier",
        ),
        CheckConstraint(
            "status IN ('pending', 'sent', 'delivery_failed', 'viewed', 'submitted', 'declined', 'expired', 'revoked')",
            name="ck_rfq_invitations_status",
        ),
        Index("ix_rfq_invitations_organization_rfq", "organization_id", "rfq_id"),
        Index("ix_rfq_invitations_token_hash", "token_hash"),
    )

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()"),
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False,
    )

    rfq_id = Column(
        UUID(as_uuid=True),
        ForeignKey("rfqs.id", ondelete="CASCADE"),
        nullable=False,
    )

    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="CASCADE"),
        nullable=False,
    )

    supplier_email = Column(String(255), nullable=False)
    token_hash = Column(String(128), nullable=True, unique=True)
    token_expires_at = Column(DateTime(timezone=True), nullable=True)

    status = Column(
        String(30),
        nullable=False,
        default="pending",
        server_default=text("'pending'"),
    )

    invited_at = Column(DateTime(timezone=True), nullable=True)
    last_viewed_at = Column(DateTime(timezone=True), nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    declined_at = Column(DateTime(timezone=True), nullable=True)
    decline_reason = Column(Text, nullable=True)

    reminder_count = Column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    last_reminded_at = Column(DateTime(timezone=True), nullable=True)
    last_email_status = Column(String(30), nullable=True)
    last_email_error = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("NOW()"),
    )

    # Relationships
    # Canonical link to submitted Quotation lives on Quotation.rfq_invitation_id (unique FK)
    # to avoid circular foreign-key dependencies.
    organization = relationship(
        "Organization",
        foreign_keys=[organization_id],
    )
    rfq = relationship(
        "RFQ",
        back_populates="invitations",
        foreign_keys=[rfq_id],
    )
    supplier = relationship(
        "Supplier",
        foreign_keys=[supplier_id],
    )
    quotation = relationship(
        "Quotation",
        back_populates="rfq_invitation",
        uselist=False,
        foreign_keys="[Quotation.rfq_invitation_id]",
    )

    def __init__(self, **kwargs):
        kwargs.setdefault("status", "pending")
        kwargs.setdefault("reminder_count", 0)
        super().__init__(**kwargs)
