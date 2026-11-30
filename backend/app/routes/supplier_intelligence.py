"""
Supplier Intelligence API — Phase 4.

Endpoints:
  POST   /api/supplier-intelligence/sessions
  GET    /api/supplier-intelligence/sessions
  GET    /api/supplier-intelligence/sessions/{session_id}
  GET    /api/supplier-intelligence/sessions/{session_id}/status
  GET    /api/supplier-intelligence/candidates
  GET    /api/supplier-intelligence/candidates/{candidate_id}
  POST   /api/supplier-intelligence/candidates/{candidate_id}/import
  PATCH  /api/supplier-intelligence/candidates/{candidate_id}/reject
  GET    /api/supplier-intelligence/usage
"""

from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.auth import get_current_membership, require_roles
from app.core.config import (
    DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH,
    DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH,
    OLOSTEP_API_KEY,
)
from app.database.connection import get_db
from app.models.organization_member import OrganizationMember
from app.models.supplier import Supplier
from app.models.supplier_discovery import (
    DiscoveredSupplier,
    OrganizationDiscoveryUsage,
    SupplierDiscoverySession,
)
from app.schemas.supplier_discovery import (
    DiscoveredSupplierResponse,
    DiscoverySessionCreate,
    DiscoverySessionResponse,
    DiscoverySessionStatusResponse,
    DiscoveryUsageResponse,
    ImportCandidateResponse,
)
from app.services.supplier_discovery import build_search_query, run_discovery

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/supplier-intelligence",
    tags=["Supplier Intelligence"],
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Guard: OLOSTEP_API_KEY must be set
# ---------------------------------------------------------------------------

def _require_olostep_configured() -> None:
    if not OLOSTEP_API_KEY:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Supplier discovery is not configured. "
                "Add OLOSTEP_API_KEY to backend/.env to enable this feature."
            ),
        )


# ---------------------------------------------------------------------------
# Monthly usage check
# ---------------------------------------------------------------------------

def _check_monthly_limits(db: Session, org_id: uuid.UUID) -> None:
    month = _now().strftime("%Y-%m")
    usage_row = db.query(OrganizationDiscoveryUsage).filter(
        OrganizationDiscoveryUsage.organization_id == org_id,
        OrganizationDiscoveryUsage.month == month,
    ).first()
    if usage_row:
        if usage_row.sessions_count >= DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "message": "Monthly session limit reached",
                    "limit": DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH,
                    "used": usage_row.sessions_count,
                },
            )
        if usage_row.credits_estimated >= DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "message": "Monthly credit limit reached",
                    "limit": DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH,
                    "used": usage_row.credits_estimated,
                },
            )


# ---------------------------------------------------------------------------
# Helper: tenant-scoped session lookup (returns 404 on cross-tenant)
# ---------------------------------------------------------------------------

def _get_session_for_org(
    session_id: uuid.UUID,
    org_id: uuid.UUID,
    db: Session,
) -> SupplierDiscoverySession:
    obj = db.query(SupplierDiscoverySession).filter(
        SupplierDiscoverySession.id == session_id,
        SupplierDiscoverySession.organization_id == org_id,
    ).first()
    if not obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    return obj


def _get_candidate_for_org(
    candidate_id: uuid.UUID,
    org_id: uuid.UUID,
    db: Session,
) -> DiscoveredSupplier:
    obj = db.query(DiscoveredSupplier).filter(
        DiscoveredSupplier.id == candidate_id,
        DiscoveredSupplier.organization_id == org_id,
    ).first()
    if not obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Candidate not found")
    return obj


# ---------------------------------------------------------------------------
# POST /sessions — create and queue a discovery session
# ---------------------------------------------------------------------------

@router.post(
    "/sessions",
    response_model=DiscoverySessionStatusResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
def create_discovery_session(
    body: DiscoverySessionCreate,
    background_tasks: BackgroundTasks,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    _require_olostep_configured()
    _check_monthly_limits(db, membership.organization_id)

    # Verify the PR belongs to this org
    pr_row = db.execute(
        text(
            "SELECT id, title, category, specifications FROM purchase_requests "
            "WHERE id = :pr_id AND organization_id = :org_id"
        ),
        {"pr_id": str(body.purchase_request_id), "org_id": str(membership.organization_id)},
    ).fetchone()
    if not pr_row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Purchase request not found",
        )

    pr_title = pr_row[1] or "Procurement Item"
    pr_category = pr_row[2]
    pr_specs = pr_row[3] or {}

    query = build_search_query(pr_title, pr_category, pr_specs)
    job_id = uuid.uuid4()

    session = SupplierDiscoverySession(
        organization_id=membership.organization_id,
        purchase_request_id=body.purchase_request_id,
        created_by=membership.user_id,
        search_query=query,
        query_generation_method="deterministic",
        status="queued",
        job_id=job_id,
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    # Enqueue background discovery task (run_discovery manages its own DB session)
    background_tasks.add_task(run_discovery, session.id)

    return DiscoverySessionStatusResponse(
        session_id=session.id,
        status=session.status,
        candidates_found=0,
        credits_consumed=0,
        steps_completed=[],
    )


# ---------------------------------------------------------------------------
# GET /sessions — list sessions for org
# ---------------------------------------------------------------------------

@router.get("/sessions", response_model=list[DiscoverySessionResponse])
def list_discovery_sessions(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    sessions = db.query(SupplierDiscoverySession).filter(
        SupplierDiscoverySession.organization_id == membership.organization_id,
    ).order_by(SupplierDiscoverySession.created_at.desc()).limit(50).all()
    return sessions


# ---------------------------------------------------------------------------
# GET /sessions/{session_id}
# ---------------------------------------------------------------------------

@router.get("/sessions/{session_id}", response_model=DiscoverySessionResponse)
def get_discovery_session(
    session_id: uuid.UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return _get_session_for_org(session_id, membership.organization_id, db)


# ---------------------------------------------------------------------------
# GET /sessions/{session_id}/status — lightweight poll endpoint
# ---------------------------------------------------------------------------

@router.get("/sessions/{session_id}/status", response_model=DiscoverySessionStatusResponse)
def get_session_status(
    session_id: uuid.UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    obj = _get_session_for_org(session_id, membership.organization_id, db)
    return DiscoverySessionStatusResponse(
        session_id=obj.id,
        status=obj.status,
        candidates_found=obj.candidates_found,
        credits_consumed=obj.credits_consumed,
        steps_completed=obj.steps_completed or [],
        error_message=obj.error_message,
        started_at=obj.started_at,
        completed_at=obj.completed_at,
    )


# ---------------------------------------------------------------------------
# GET /candidates — list all discovered candidates for org
# ---------------------------------------------------------------------------

@router.get("/candidates", response_model=list[DiscoveredSupplierResponse])
def list_candidates(
    session_id: uuid.UUID | None = None,
    import_status: str | None = None,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    q = db.query(DiscoveredSupplier).filter(
        DiscoveredSupplier.organization_id == membership.organization_id,
    )
    if session_id:
        # Cross-tenant: validate session belongs to this org
        _get_session_for_org(session_id, membership.organization_id, db)
        q = q.filter(DiscoveredSupplier.session_id == session_id)
    if import_status:
        q = q.filter(DiscoveredSupplier.import_status == import_status)
    return q.order_by(DiscoveredSupplier.created_at.desc()).limit(200).all()


# ---------------------------------------------------------------------------
# GET /candidates/{candidate_id}
# ---------------------------------------------------------------------------

@router.get("/candidates/{candidate_id}", response_model=DiscoveredSupplierResponse)
def get_candidate(
    candidate_id: uuid.UUID,
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    return _get_candidate_for_org(candidate_id, membership.organization_id, db)


# ---------------------------------------------------------------------------
# POST /candidates/{candidate_id}/import — idempotent supplier import
# ---------------------------------------------------------------------------

@router.post("/candidates/{candidate_id}/import", response_model=ImportCandidateResponse)
def import_candidate(
    candidate_id: uuid.UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    candidate = _get_candidate_for_org(candidate_id, membership.organization_id, db)

    # Idempotency: already imported?
    if candidate.import_status == "imported" and candidate.imported_supplier_id:
        existing_sup = db.get(Supplier, candidate.imported_supplier_id)
        return ImportCandidateResponse(
            supplier_id=candidate.imported_supplier_id,
            already_existed=True,
            supplier_name=existing_sup.name if existing_sup else candidate.company_name,
            message="Supplier was already imported. Returning existing record.",
        )

    if candidate.import_status == "rejected":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This candidate has been rejected and cannot be imported.",
        )

    # Idempotency key
    key = hashlib.sha256(
        f"{membership.organization_id}:{candidate_id}".encode()
    ).hexdigest()

    # Check key in DB (handles concurrent duplicate requests)
    existing = db.query(DiscoveredSupplier).filter(
        DiscoveredSupplier.import_idempotency_key == key,
        DiscoveredSupplier.import_status == "imported",
    ).first()
    if existing and existing.imported_supplier_id:
        existing_sup = db.get(Supplier, existing.imported_supplier_id)
        return ImportCandidateResponse(
            supplier_id=existing.imported_supplier_id,
            already_existed=True,
            supplier_name=existing_sup.name if existing_sup else existing.company_name,
            message="Supplier was already imported. Returning existing record.",
        )

    # Atomic import
    try:
        sup_name = (candidate.company_name or candidate.source_title or candidate.source_domain or "Discovered Supplier")[:255]
        sup_phone = candidate.contact_phone[:50] if candidate.contact_phone else None
        new_supplier = Supplier(
            organization_id=membership.organization_id,
            name=sup_name,
            email=candidate.contact_email,
            phone=sup_phone,
            website=candidate.website or candidate.source_url,
            address=candidate.country,
            category=None,
            status="pending",  # Explicitly set to pending — never auto-approved
        )
        db.add(new_supplier)
        db.flush()   # get new_supplier.id before committing

        candidate.import_status = "imported"
        candidate.imported_supplier_id = new_supplier.id
        candidate.imported_at = _now()
        candidate.imported_by = membership.user_id
        candidate.import_idempotency_key = key
        candidate.updated_at = _now()

        # Update session counter
        session = db.get(SupplierDiscoverySession, candidate.session_id)
        if session:
            session.candidates_imported = (session.candidates_imported or 0) + 1

        db.commit()

        logger.info(
            "Imported discovered_supplier %s → suppliers %s (org %s)",
            candidate_id, new_supplier.id, membership.organization_id,
        )

        return ImportCandidateResponse(
            supplier_id=new_supplier.id,
            already_existed=False,
            supplier_name=new_supplier.name,
            message=(
                "Supplier imported as Pending. "
                "It requires review before being used in RFQs."
            ),
        )

    except Exception as exc:
        db.rollback()
        logger.exception("Failed to import candidate %s: %s", candidate_id, exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Import failed due to an internal error.",
        )


# ---------------------------------------------------------------------------
# PATCH /candidates/{candidate_id}/reject
# ---------------------------------------------------------------------------

@router.patch("/candidates/{candidate_id}/reject", response_model=DiscoveredSupplierResponse)
def reject_candidate(
    candidate_id: uuid.UUID,
    membership: OrganizationMember = Depends(
        require_roles("owner", "admin", "procurement_manager")
    ),
    db: Session = Depends(get_db),
):
    candidate = _get_candidate_for_org(candidate_id, membership.organization_id, db)

    if candidate.import_status == "imported":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot reject a candidate that has already been imported.",
        )

    candidate.import_status = "rejected"
    candidate.updated_at = _now()
    db.commit()
    db.refresh(candidate)
    return candidate


# ---------------------------------------------------------------------------
# GET /usage — current-month usage for org
# ---------------------------------------------------------------------------

@router.get("/usage", response_model=DiscoveryUsageResponse)
def get_usage(
    membership: OrganizationMember = Depends(get_current_membership),
    db: Session = Depends(get_db),
):
    month = _now().strftime("%Y-%m")
    usage_row = db.query(OrganizationDiscoveryUsage).filter(
        OrganizationDiscoveryUsage.organization_id == membership.organization_id,
        OrganizationDiscoveryUsage.month == month,
    ).first()

    sessions_count = usage_row.sessions_count if usage_row else 0
    credits_estimated = usage_row.credits_estimated if usage_row else 0

    return DiscoveryUsageResponse(
        month=month,
        sessions_count=sessions_count,
        sessions_limit=DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH,
        credits_estimated=credits_estimated,
        credits_limit=DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH,
        sessions_remaining=max(0, DISCOVERY_MAX_SESSIONS_PER_ORG_PER_MONTH - sessions_count),
        credits_remaining=max(0, DISCOVERY_MAX_CREDITS_PER_ORG_PER_MONTH - credits_estimated),
    )
