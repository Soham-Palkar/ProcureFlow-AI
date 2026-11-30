"""
Supplier discovery orchestrator — Phase 4.

Runs as a FastAPI BackgroundTask.  Orchestrates:
  1. Deterministic query generation
  2. Olostep Search
  3. SSRF-safe Olostep Scrape (up to MAX_SCRAPES_PER_SESSION URLs)
  4. Gemini-based profile extraction
  5. Cross-session and existing-supplier duplicate detection
  6. Persistence to discovered_suppliers
  7. Session lifecycle transitions and credit accounting
  8. Monthly usage upsert
"""

import hashlib
import logging
import uuid
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import (
    DISCOVERY_MAX_SCRAPES_PER_SESSION,
)
from app.database.connection import SessionLocal
from app.models.supplier_discovery import (
    DiscoveredSupplier,
    OrganizationDiscoveryUsage,
    SupplierDiscoverySession,
)
from app.services.olostep_client import (
    normalize_domain,
    scrape_url,
    search_suppliers,
    validate_url_for_ssrf,
)
from app.services.supplier_extractor import extract_supplier_profile

logger = logging.getLogger(__name__)

# B2B directory domain patterns → source_type classification
_B2B_PATTERNS = [
    "thomasnet.com", "globalspec.com", "mfgpages.com",
    "alibaba.com", "indiamart.com", "made-in-china.com",
    "exportersindia.com", "tradeindia.com", "kompass.com",
    "europages.com", "directindustry.com",
]
_ASSOCIATION_PATTERNS = [
    "chamber", "association", "ficci", "cii", "nsic", "industryassociation",
]


def _classify_source_type(url: str) -> str:
    lower = url.lower()
    for pattern in _B2B_PATTERNS:
        if pattern in lower:
            return "b2b_directory_listing"
    for pattern in _ASSOCIATION_PATTERNS:
        if pattern in lower:
            return "industry_association"
    return "direct_company_website"


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Query generation (deterministic — Revision Point 11)
# ---------------------------------------------------------------------------

def build_search_query(
    title: str,
    category: str | None,
    specifications: dict | None,
) -> str:
    """
    Build a deterministic Olostep search query from Purchase Request fields.

    Format (with specs):
        "{title}" {category} supplier manufacturer {spec_key}:"{spec_value}" contact B2B

    Format (no specs):
        "{title}" {category} industrial supplier manufacturer B2B
    """
    parts: list[str] = [f'"{title.strip()}"']
    if category:
        parts.append(category.strip())

    if specifications:
        # Include up to 2 key-value spec pairs to keep the query focused
        for k, v in list(specifications.items())[:2]:
            parts.append(f'{k}:"{v}"')

    if specifications:
        parts.extend(["supplier", "manufacturer", "contact", "B2B"])
    else:
        parts.extend(["industrial", "supplier", "manufacturer", "B2B"])

    return " ".join(parts)


# ---------------------------------------------------------------------------
# Duplicate detection
# ---------------------------------------------------------------------------

def _check_for_duplicates(
    db: Session,
    org_id: uuid.UUID,
    source_domain: str,
    contact_email: str | None,
    current_candidate_id: uuid.UUID | None = None,
) -> dict[str, Any]:
    """
    Returns a dict with is_duplicate, duplicate_of_supplier_id,
    duplicate_of_candidate_id, duplicate_match_method.
    """
    result = {
        "is_duplicate": False,
        "duplicate_of_supplier_id": None,
        "duplicate_of_candidate_id": None,
        "duplicate_match_method": None,
    }

    # 1. Check existing suppliers table by domain
    supplier_row = db.execute(
        text(
            "SELECT id FROM suppliers "
            "WHERE organization_id = :org_id "
            "  AND website IS NOT NULL "
            "  AND lower(website) LIKE '%' || :domain || '%' "
            "LIMIT 1"
        ),
        {"org_id": str(org_id), "domain": source_domain},
    ).fetchone()
    if supplier_row:
        result["is_duplicate"] = True
        result["duplicate_of_supplier_id"] = supplier_row[0]
        result["duplicate_match_method"] = "domain_normalized"
        return result

    # 2. Check prior discovered_suppliers in same org by domain
    exclude_clause = "AND id != :exclude_id" if current_candidate_id else ""
    candidate_row = db.execute(
        text(
            f"SELECT id FROM discovered_suppliers "
            f"WHERE organization_id = :org_id "
            f"  AND source_domain = :domain "
            f"  {exclude_clause} "
            f"ORDER BY created_at DESC LIMIT 1"
        ),
        {
            "org_id": str(org_id),
            "domain": source_domain,
            **({"exclude_id": str(current_candidate_id)} if current_candidate_id else {}),
        },
    ).fetchone()
    if candidate_row:
        result["is_duplicate"] = True
        result["duplicate_of_candidate_id"] = candidate_row[0]
        result["duplicate_match_method"] = "domain_normalized"
        return result

    # 3. Email-based check against existing suppliers
    if contact_email:
        email_row = db.execute(
            text(
                "SELECT id FROM suppliers "
                "WHERE organization_id = :org_id "
                "  AND lower(email) = lower(:email) "
                "LIMIT 1"
            ),
            {"org_id": str(org_id), "email": contact_email},
        ).fetchone()
        if email_row:
            result["is_duplicate"] = True
            result["duplicate_of_supplier_id"] = email_row[0]
            result["duplicate_match_method"] = "email_exact"

    return result


# ---------------------------------------------------------------------------
# Monthly usage upsert
# ---------------------------------------------------------------------------

def _upsert_usage(db: Session, org_id: uuid.UUID, credits: int) -> None:
    month = _now().strftime("%Y-%m")
    db.execute(
        text(
            "INSERT INTO organization_discovery_usage "
            "  (organization_id, month, sessions_count, credits_estimated, last_updated) "
            "VALUES (:org_id, :month, 1, :credits, NOW()) "
            "ON CONFLICT (organization_id, month) "
            "DO UPDATE SET "
            "  sessions_count    = organization_discovery_usage.sessions_count + 1, "
            "  credits_estimated = organization_discovery_usage.credits_estimated + EXCLUDED.credits_estimated, "
            "  last_updated      = NOW()"
        ),
        {"org_id": str(org_id), "month": month, "credits": credits},
    )
    db.commit()


# ---------------------------------------------------------------------------
# Main background task
# ---------------------------------------------------------------------------

def run_discovery(session_id: uuid.UUID, db: Session | None = None) -> None:
    """
    Entry point for the FastAPI BackgroundTask.
    Runs the full discovery pipeline for one session.
    Manages its own database session if none is provided to avoid request-scope closure.
    """
    own_db = False
    if db is None:
        db = SessionLocal()
        own_db = True

    try:
        _execute_discovery(session_id, db)
    finally:
        if own_db:
            db.close()


def _execute_discovery(session_id: uuid.UUID, db: Session) -> None:
    session: SupplierDiscoverySession | None = db.get(SupplierDiscoverySession, session_id)
    if not session:
        logger.error("Discovery session %s not found in DB", session_id)
        return

    # Transition: queued → running
    session.status = "running"
    session.started_at = _now()
    session.updated_at = _now()
    db.commit()

    steps: list[dict] = []
    total_search_credits = 0
    total_scrape_credits = 0
    scrape_failures: list[dict] = []
    candidates_saved = 0

    try:
        # ------------------------------------------------------------------ #
        # Step A — Search
        # ------------------------------------------------------------------ #
        logger.info("Discovery session %s — searching: %r", session_id, session.search_query)
        try:
            search_data = search_suppliers(session.search_query)
        except RuntimeError as exc:
            logger.error("Search failed for session %s: %s", session_id, exc)
            db.rollback()
            sess = db.get(SupplierDiscoverySession, session_id)
            if sess:
                _fail_session(db, sess, str(exc))
                _upsert_usage(db, sess.organization_id, 0)
            return

        raw_result = search_data.get("result")
        if isinstance(raw_result, dict):
            results = raw_result.get("links") or raw_result.get("results") or []
        elif isinstance(raw_result, list):
            results = raw_result
        else:
            results = search_data.get("results") or []

        search_credits_used = int(
            search_data.get("credits_consumed")
            or search_data.get("credits_used")
            or (raw_result.get("credits_consumed") if isinstance(raw_result, dict) else None)
            or 5
        )
        total_search_credits = search_credits_used

        steps.append({
            "step": "search",
            "at": _now().isoformat(),
            "result_count": len(results),
            "credits_used": search_credits_used,
        })
        logger.info("Discovery session %s — search returned %d results", session_id, len(results))

        # Commit progress after search
        session.steps_completed = list(steps)
        session.search_credits = total_search_credits
        session.credits_consumed = total_search_credits
        session.updated_at = _now()
        db.commit()

        if not results:
            _fail_session(db, session, "Olostep search returned 0 results for this query.")
            _upsert_usage(db, session.organization_id, search_credits_used)
            return

        # ------------------------------------------------------------------ #
        # Step B — Scrape + Extract (up to MAX_SCRAPES_PER_SESSION)
        # ------------------------------------------------------------------ #
        to_scrape = results[:DISCOVERY_MAX_SCRAPES_PER_SESSION]

        for item in to_scrape:
            url: str = item.get("url") or ""
            title: str = item.get("title") or ""
            snippet: str = item.get("description") or item.get("snippet") or ""
            if not url:
                continue

            source_domain = normalize_domain(url)
            source_type = _classify_source_type(url)

            # SSRF validation
            try:
                validate_url_for_ssrf(url)
            except ValueError:
                logger.warning("SSRF guard blocked %r — skipping", url)
                scrape_failures.append({"url": url, "reason": "Blocked URL (SSRF guard)"})
                steps.append({"step": "scrape", "url": url, "at": _now().isoformat(), "status": "blocked"})
                _save_candidate(
                    db=db,
                    session=session,
                    url=url,
                    source_domain=source_domain,
                    source_type=source_type,
                    source_title=title,
                    source_snippet=snippet,
                    scrape_status="blocked",
                    scrape_error="Blocked URL",
                    profile={},
                    source_evidence={},
                    data_quality={},
                )
                session.steps_completed = list(steps)
                session.updated_at = _now()
                db.commit()
                continue

            # Scrape
            scrape_data = scrape_url(url)
            if scrape_data is None:
                # Target site error, timeout, or all retries exhausted
                scrape_failures.append({"url": url, "reason": "Scrape failed or target unreachable"})
                steps.append({"step": "scrape", "url": url, "at": _now().isoformat(), "status": "scrape_failed"})
                _save_candidate(
                    db=db,
                    session=session,
                    url=url,
                    source_domain=source_domain,
                    source_type=source_type,
                    source_title=title,
                    source_snippet=snippet,
                    scrape_status="scrape_failed",
                    scrape_error="Target site unreachable or scrape error",
                    profile={},
                    source_evidence={},
                    data_quality={},
                )
                session.steps_completed = list(steps)
                session.updated_at = _now()
                db.commit()
                continue

            scrape_credits_this = int(
                scrape_data.get("credits_consumed") or scrape_data.get("credits_used") or 1
            )
            total_scrape_credits += scrape_credits_this

            # Gemini extraction
            markdown = (
                (scrape_data.get("result") or {}).get("markdown_content")
                or scrape_data.get("markdown_content")
                or ""
            )
            extraction = extract_supplier_profile(markdown, url)
            profile = extraction["profile"]
            source_evidence = extraction["source_evidence"]
            data_quality = extraction["data_quality"]

            # Enrich source_evidence with Olostep snippet for company_name if Gemini missed it
            if not profile.get("company_name") and title:
                profile["company_name"] = title
                source_evidence["company_name"] = {
                    "value": title,
                    "source_url": url,
                    "extraction_method": "olostep_snippet",
                    "confidence": "medium",
                }
                data_quality["company_name"] = "extracted"

            steps.append({
                "step": "scrape",
                "url": url,
                "at": _now().isoformat(),
                "status": "ok",
                "credits_used": scrape_credits_this,
                "company_name": profile.get("company_name"),
            })

            # Save candidate
            cand = _save_candidate(
                db=db,
                session=session,
                url=url,
                source_domain=source_domain,
                source_type=source_type,
                source_title=title,
                source_snippet=snippet,
                scrape_status="ok",
                scrape_error=None,
                profile=profile,
                source_evidence=source_evidence,
                data_quality=data_quality,
            )
            if cand:
                candidates_saved += 1

            # Commit incremental progress after each candidate
            session.steps_completed = list(steps)
            session.candidates_found = candidates_saved
            session.scrape_credits = total_scrape_credits
            session.credits_consumed = total_search_credits + total_scrape_credits
            session.updated_at = _now()
            db.commit()

        # ------------------------------------------------------------------ #
        # Step C — Finalise session
        # ------------------------------------------------------------------ #
        total_credits = total_search_credits + total_scrape_credits
        session.search_credits = total_search_credits
        session.scrape_credits = total_scrape_credits
        session.credits_consumed = total_credits
        session.candidates_found = candidates_saved
        session.steps_completed = steps
        session.completed_at = _now()
        session.updated_at = _now()

        if candidates_saved == 0:
            session.status = "failed"
            session.error_message = "No supplier candidates could be extracted."
        elif scrape_failures:
            session.status = "partial_failure"
            session.partial_failure_detail = scrape_failures
        else:
            session.status = "completed"

        db.commit()
        _upsert_usage(db, session.organization_id, total_credits)

        logger.info(
            "Discovery session %s finished: status=%s candidates=%d credits=%d",
            session_id, session.status, candidates_saved, total_credits,
        )

    except Exception as exc:
        logger.exception("Unhandled exception in discovery session %s: %s", session_id, exc)
        try:
            db.rollback()
            sess = db.get(SupplierDiscoverySession, session_id)
            if sess:
                _fail_session(db, sess, f"Internal error: {exc}")
                _upsert_usage(db, sess.organization_id, total_search_credits + total_scrape_credits)
        except Exception as inner_exc:
            logger.critical("Fatal: could not update session status to failed for %s: %s", session_id, inner_exc)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _fail_session(
    db: Session,
    session: SupplierDiscoverySession,
    message: str,
) -> None:
    session.status = "failed"
    session.error_message = message
    session.completed_at = _now()
    session.updated_at = _now()
    try:
        db.commit()
    except Exception:
        db.rollback()


def _save_candidate(
    db: Session,
    session: SupplierDiscoverySession,
    url: str,
    source_domain: str,
    source_type: str,
    source_title: str,
    source_snippet: str,
    scrape_status: str,
    scrape_error: str | None,
    profile: dict,
    source_evidence: dict,
    data_quality: dict,
) -> DiscoveredSupplier | None:
    """Create a DiscoveredSupplier row with duplicate detection."""
    try:
        contact_email = profile.get("contact_email")
        dup = _check_for_duplicates(
            db=db,
            org_id=session.organization_id,
            source_domain=source_domain,
            contact_email=contact_email,
        )

        candidate = DiscoveredSupplier(
            organization_id=session.organization_id,
            session_id=session.id,
            source_url=url,
            source_domain=source_domain,
            source_title=source_title or None,
            source_snippet=source_snippet or None,
            source_type=source_type,
            # Extracted profile
            company_name=profile.get("company_name"),
            contact_email=contact_email,
            contact_phone=profile.get("contact_phone"),
            website=profile.get("website") or url,
            country=profile.get("country"),
            description=profile.get("description"),
            certifications=profile.get("certifications") or [],
            indicative_pricing=profile.get("indicative_pricing"),
            # Provenance
            source_evidence=source_evidence,
            data_quality=data_quality,
            # Scrape state
            scrape_status=scrape_status,
            scrape_error=scrape_error,
            # Duplicate state
            is_duplicate=dup["is_duplicate"],
            duplicate_of_supplier_id=dup["duplicate_of_supplier_id"],
            duplicate_of_candidate_id=dup["duplicate_of_candidate_id"],
            duplicate_match_method=dup["duplicate_match_method"],
        )
        db.add(candidate)
        db.commit()
        db.refresh(candidate)
        return candidate
    except Exception as exc:
        logger.error("Failed to save discovered_supplier for %r: %s", url, exc)
        db.rollback()
        return None
