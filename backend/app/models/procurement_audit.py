"""
SQLAlchemy model for immutable Phase 6 procurement audit logging.

Table:
    procurement_audit_logs — append-only event log across PR, RFQ, Quotation,
                             Approval, and Purchase Order transitions.
"""

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    String,
    desc,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database.connection import Base


AUDIT_ALLOWED_ENTITY_TYPES = (
    "purchase_request",
    "rfq",
    "rfq_invitation",
    "quotation",
    "approval",
    "purchase_order",
)

AUDIT_ALLOWED_ACTOR_TYPES = (
    "user",
    "supplier_token",
    "system",
)


class ProcurementAuditLog(Base):
    __tablename__ = "procurement_audit_logs"

    __table_args__ = (
        CheckConstraint(
            "entity_type IN ('purchase_request', 'rfq', 'rfq_invitation', 'quotation', 'approval', 'purchase_order')",
            name="ck_procurement_audit_logs_entity_type",
        ),
        CheckConstraint(
            "actor_type IN ('user', 'supplier_token', 'system')",
            name="ck_procurement_audit_logs_actor_type",
        ),
        Index(
            "ix_procurement_audit_logs_org_entity_created",
            "organization_id",
            "entity_type",
            "entity_id",
            desc("created_at"),
        ),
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

    entity_type = Column(String(50), nullable=False)
    entity_id = Column(UUID(as_uuid=True), nullable=False)
    action = Column(String(60), nullable=False)
    actor_type = Column(String(30), nullable=False)
    actor_id = Column(UUID(as_uuid=True), nullable=True)
    actor_label = Column(String(255), nullable=True)
    previous_status = Column(String(40), nullable=True)
    new_status = Column(String(40), nullable=True)

    details = Column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )

    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("NOW()"),
    )

    organization = relationship(
        "Organization",
        foreign_keys=[organization_id],
    )

    def __init__(self, **kwargs):
        kwargs.setdefault("details", {})
        super().__init__(**kwargs)
