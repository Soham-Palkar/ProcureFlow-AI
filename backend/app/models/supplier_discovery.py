"""
SQLAlchemy models for Phase 4 Supplier Intelligence.

Tables:
    supplier_discovery_sessions  — one discovery run per Purchase Request
    discovered_suppliers         — individual candidates found during a session
    organization_discovery_usage — monthly credit/session counters per org
"""

from sqlalchemy import (
    Boolean, Column, Integer, String, Text,
    DateTime, ForeignKey, UniqueConstraint, text
)
from sqlalchemy.dialects.postgresql import UUID, JSONB, ARRAY

from app.database.connection import Base


class SupplierDiscoverySession(Base):
    __tablename__ = "supplier_discovery_sessions"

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
        nullable=False
    )
    created_by = Column(
        UUID(as_uuid=True),
        nullable=False
    )

    # Search metadata
    search_query = Column(Text, nullable=False)
    query_generation_method = Column(
        String(32),
        server_default=text("'deterministic'"),
        nullable=False
    )

    # Lifecycle — queued | running | completed | partial_failure | failed
    status = Column(
        String(32),
        server_default=text("'queued'"),
        nullable=False
    )
    job_id = Column(UUID(as_uuid=True), unique=True, nullable=True)
    steps_completed = Column(JSONB, server_default=text("'[]'::jsonb"))

    # Credit tracking
    credits_consumed = Column(Integer, server_default=text("0"), nullable=False)
    search_credits = Column(Integer, server_default=text("0"), nullable=False)
    scrape_credits = Column(Integer, server_default=text("0"), nullable=False)

    # Result summary
    candidates_found = Column(Integer, server_default=text("0"), nullable=False)
    candidates_imported = Column(Integer, server_default=text("0"), nullable=False)

    # Error capture
    error_message = Column(Text, nullable=True)
    partial_failure_detail = Column(JSONB, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()"),
        nullable=False
    )
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()"),
        nullable=False
    )


class DiscoveredSupplier(Base):
    __tablename__ = "discovered_suppliers"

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
    session_id = Column(
        UUID(as_uuid=True),
        ForeignKey("supplier_discovery_sessions.id", ondelete="CASCADE"),
        nullable=False
    )

    # Raw discovery data from Olostep Search
    source_url = Column(Text, nullable=False)
    source_domain = Column(Text, nullable=False)   # normalized: no www., lowercase
    source_title = Column(Text, nullable=True)
    source_snippet = Column(Text, nullable=True)
    # direct_company_website | b2b_directory_listing | industry_association | unknown
    source_type = Column(
        String(64),
        server_default=text("'unknown'"),
        nullable=False
    )

    # Extracted profile (Gemini analysis of scraped Markdown)
    company_name = Column(Text, nullable=True)
    contact_email = Column(Text, nullable=True)
    contact_phone = Column(Text, nullable=True)
    website = Column(Text, nullable=True)
    country = Column(Text, nullable=True)
    description = Column(Text, nullable=True)
    certifications = Column(JSONB, server_default=text("'[]'::jsonb"))
    indicative_pricing = Column(Text, nullable=True)

    # Field-level provenance  { field: {value, source_url, extraction_method, confidence} }
    source_evidence = Column(JSONB, server_default=text("'{}'::jsonb"), nullable=False)
    # Data quality per field  { field: 'extracted' | 'unverified_claim' | 'independently_verified' }
    data_quality = Column(JSONB, server_default=text("'{}'::jsonb"), nullable=False)

    # Scrape status — pending | ok | scrape_failed | blocked
    scrape_status = Column(
        String(32),
        server_default=text("'pending'"),
        nullable=False
    )
    scrape_error = Column(Text, nullable=True)

    # Duplicate detection
    is_duplicate = Column(Boolean, server_default=text("false"), nullable=False)
    duplicate_of_supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True
    )
    duplicate_of_candidate_id = Column(
        UUID(as_uuid=True),
        ForeignKey("discovered_suppliers.id", ondelete="SET NULL"),
        nullable=True
    )
    duplicate_match_method = Column(String(64), nullable=True)

    # Import lifecycle — pending_review | imported | rejected
    import_status = Column(
        String(32),
        server_default=text("'pending_review'"),
        nullable=False
    )
    imported_supplier_id = Column(
        UUID(as_uuid=True),
        ForeignKey("suppliers.id", ondelete="SET NULL"),
        nullable=True
    )
    imported_at = Column(DateTime(timezone=True), nullable=True)
    imported_by = Column(UUID(as_uuid=True), nullable=True)
    import_idempotency_key = Column(Text, unique=True, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()"),
        nullable=False
    )
    updated_at = Column(
        DateTime(timezone=True),
        server_default=text("NOW()"),
        nullable=False
    )


class OrganizationDiscoveryUsage(Base):
    __tablename__ = "organization_discovery_usage"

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
    month = Column(String(7), nullable=False)         # YYYY-MM
    sessions_count = Column(Integer, server_default=text("0"), nullable=False)
    credits_estimated = Column(Integer, server_default=text("0"), nullable=False)
    last_updated = Column(
        DateTime(timezone=True),
        server_default=text("NOW()"),
        nullable=False
    )

    __table_args__ = (
        UniqueConstraint("organization_id", "month", name="uq_org_usage_month"),
    )
