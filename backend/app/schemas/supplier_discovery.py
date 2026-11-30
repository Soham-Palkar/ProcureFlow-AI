"""
Pydantic schemas for Phase 4 Supplier Intelligence endpoints.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


# ---------------------------------------------------------------------------
# Session
# ---------------------------------------------------------------------------

class DiscoverySessionCreate(BaseModel):
    purchase_request_id: UUID


class DiscoverySessionStatusResponse(BaseModel):
    session_id: UUID
    status: str
    candidates_found: int
    credits_consumed: int
    steps_completed: list[Any]
    error_message: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class DiscoverySessionResponse(BaseModel):
    id: UUID
    organization_id: UUID
    purchase_request_id: UUID
    search_query: str
    query_generation_method: str
    status: str
    candidates_found: int
    candidates_imported: int
    credits_consumed: int
    search_credits: int
    scrape_credits: int
    error_message: str | None = None
    partial_failure_detail: Any | None = None
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Discovered supplier / candidate
# ---------------------------------------------------------------------------

class DiscoveredSupplierResponse(BaseModel):
    id: UUID
    organization_id: UUID
    session_id: UUID

    source_url: str
    source_domain: str
    source_title: str | None = None
    source_snippet: str | None = None
    source_type: str

    company_name: str | None = None
    contact_email: str | None = None
    contact_phone: str | None = None
    website: str | None = None
    country: str | None = None
    description: str | None = None
    certifications: list[str] | Any = []
    indicative_pricing: str | None = None

    source_evidence: dict[str, Any] = {}
    data_quality: dict[str, Any] = {}

    scrape_status: str
    scrape_error: str | None = None

    is_duplicate: bool
    duplicate_of_supplier_id: UUID | None = None
    duplicate_of_candidate_id: UUID | None = None
    duplicate_match_method: str | None = None

    import_status: str
    imported_supplier_id: UUID | None = None
    imported_at: datetime | None = None

    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------------------
# Import
# ---------------------------------------------------------------------------

class ImportCandidateResponse(BaseModel):
    supplier_id: UUID
    already_existed: bool
    message: str
    supplier_name: str | None = None


# ---------------------------------------------------------------------------
# Usage
# ---------------------------------------------------------------------------

class DiscoveryUsageResponse(BaseModel):
    month: str
    sessions_count: int
    sessions_limit: int
    credits_estimated: int
    credits_limit: int
    sessions_remaining: int
    credits_remaining: int
