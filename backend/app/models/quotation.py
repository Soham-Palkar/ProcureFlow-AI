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
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import relationship

from app.database.connection import Base


QUOTATION_ALLOWED_SUBMISSION_SOURCES = (
    "internal_upload",
    "supplier_portal",
)


class Quotation(Base):
    __tablename__ = "quotations"

    __table_args__ = (
        CheckConstraint(
            "submission_source IN ('internal_upload', 'supplier_portal')",
            name="ck_quotations_submission_source",
        ),
        Index("ix_quotations_rfq_id", "rfq_id"),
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

    supplier_id = Column(UUID(as_uuid=True), ForeignKey("suppliers.id", ondelete="CASCADE"), nullable=False)
    purchase_request_id = Column(UUID(as_uuid=True), ForeignKey("purchase_requests.id", ondelete="CASCADE"), nullable=False)

    # Phase 6 — RFQ & Supplier Portal provenance (nullable for backward compatibility)
    rfq_id = Column(
        UUID(as_uuid=True),
        ForeignKey("rfqs.id", ondelete="SET NULL"),
        nullable=True,
    )
    rfq_invitation_id = Column(
        UUID(as_uuid=True),
        ForeignKey("rfq_invitations.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
    )
    submission_source = Column(
        String(30),
        nullable=False,
        default="internal_upload",
        server_default=text("'internal_upload'"),
    )
    supplier_notes = Column(Text, nullable=True)

    total_amount = Column(Numeric(12, 2), nullable=True)
    currency = Column(String(10), server_default=text("'INR'"))
    delivery_days = Column(Integer, nullable=True)
    warranty = Column(Text, nullable=True)
    payment_terms = Column(Text, nullable=True)
    document_path = Column(Text, nullable=True)
    status = Column(String(30), server_default=text("'received'"))
    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )

    # AI quotation analysis fields
    analysis_result = Column(JSONB, nullable=True)

    analysis_status = Column(
        String(30),
        server_default=text("'not_analyzed'")
    )

    analyzed_at = Column(DateTime(timezone=True), nullable=True)

    analysis_error = Column(Text, nullable=True)

    # Phase 5 — evaluation fields
    # Populated by the scoring engine after multi-quotation evaluation.
    # Intentionally separate from analysis_result so that re-uploading a
    # document resets analysis without destroying evaluation data, and
    # re-running an evaluation can reset these without touching analysis.
    evaluation_result = Column(JSONB, nullable=True)

    evaluation_status = Column(
        String(30),
        server_default=text("'not_evaluated'")
    )

    evaluated_at = Column(DateTime(timezone=True), nullable=True)

    # Relationships
    rfq = relationship(
        "RFQ",
        back_populates="quotations",
        foreign_keys=[rfq_id],
    )
    rfq_invitation = relationship(
        "RFQInvitation",
        back_populates="quotation",
        foreign_keys=[rfq_invitation_id],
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
        kwargs.setdefault("submission_source", "internal_upload")
        super().__init__(**kwargs)
