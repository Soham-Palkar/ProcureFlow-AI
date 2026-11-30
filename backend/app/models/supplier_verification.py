import uuid
from sqlalchemy import Column, String, Text, Integer, Boolean, DateTime, ForeignKey, text
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.database.connection import Base

# Standard verification checklist item keys and labels
DEFAULT_CHECKLIST = [
    {
        "key": "company_identity",
        "label": "Company identity verified",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": True,
    },
    {
        "key": "contact_info",
        "label": "Contact information verified",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": True,
    },
    {
        "key": "business_registration",
        "label": "Business registration verified",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": True,
    },
    {
        "key": "tax_info",
        "label": "Tax information verified",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": True,
    },
    {
        "key": "documents_reviewed",
        "label": "Required documents reviewed",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": True,
    },
    {
        "key": "certifications",
        "label": "Certifications checked",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": False,
    },
    {
        "key": "banking_details",
        "label": "Banking details verified, if required",
        "status": "pending",
        "notes": "",
        "verified_by": None,
        "verified_at": None,
        "is_mandatory": False,
    },
]


class SupplierReview(Base):
    __tablename__ = "supplier_reviews"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()")
    )

    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="CASCADE"),
        nullable=False,
        unique=True
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False
    )

    # Company Details
    legal_name = Column(String(255), nullable=True)
    business_registration_number = Column(String(100), nullable=True)
    country = Column(String(100), nullable=True)

    # Contact Details
    contact_person = Column(String(255), nullable=True)
    contact_type = Column(String(50), nullable=True, server_default=text("'Primary'"))
    data_source = Column(String(100), nullable=True, server_default=text("'Manual Entry'"))
    is_contact_verified = Column(Boolean, server_default=text("false"))

    # Banking Information (restricted access)
    bank_account_holder = Column(String(255), nullable=True)
    bank_name = Column(String(255), nullable=True)
    bank_account_number = Column(String(100), nullable=True)
    bank_ifsc_code = Column(String(50), nullable=True)
    bank_document_ref = Column(String(255), nullable=True)

    # Review Information
    internal_comments = Column(Text, nullable=True)
    outstanding_issues = Column(Text, nullable=True)
    checklist = Column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))

    reviewed_by = Column(UUID(as_uuid=True), nullable=True)
    reviewer_name = Column(String(255), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )


class SupplierDocument(Base):
    __tablename__ = "supplier_documents"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()")
    )

    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="CASCADE"),
        nullable=False
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False
    )

    document_type = Column(String(50), nullable=False)
    title = Column(String(255), nullable=False)
    file_name = Column(String(255), nullable=False)
    file_size = Column(Integer, nullable=True)
    mime_type = Column(String(100), nullable=True)
    storage_path = Column(Text, nullable=True)
    verification_status = Column(String(30), nullable=False, server_default=text("'pending'"))
    notes = Column(Text, nullable=True)

    uploaded_by = Column(UUID(as_uuid=True), nullable=True)
    uploaded_by_name = Column(String(255), nullable=True)
    uploaded_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )


class SupplierAuditLog(Base):
    __tablename__ = "supplier_audit_logs"

    id = Column(
        UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=text("gen_random_uuid()")
    )

    supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="CASCADE"),
        nullable=False
    )

    organization_id = Column(
        UUID(as_uuid=True),
        ForeignKey("organizations.id", ondelete="CASCADE"),
        nullable=False
    )

    action = Column(String(50), nullable=False)
    previous_status = Column(String(30), nullable=True)
    new_status = Column(String(30), nullable=True)

    reviewer_id = Column(UUID(as_uuid=True), nullable=True)
    reviewer_email = Column(String(255), nullable=True)
    reason = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()")
    )
