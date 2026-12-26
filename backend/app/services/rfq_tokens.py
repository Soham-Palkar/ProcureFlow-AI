"""
Cryptographically Secure RFQ Invitation Token Service (Phase 6.2).

Security design:
- Raw tokens are 32-byte CSPRNG URL-safe strings (~256 bits entropy).
- Only SHA-256 hex digests are stored in rfq_invitations.token_hash.
- Constant-time digest comparison via hmac.compare_digest.
- Expiration enforced against both token_expires_at and rfq.submission_deadline.
- Replacing a token overwrites token_hash, immediately invalidating older links.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core import config
from app.models.rfq import RFQ, RFQInvitation
from app.services.procurement_audit import record_audit_event


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def generate_raw_token() -> str:
    """Generate a high-entropy unpredictable URL-safe token."""
    return secrets.token_urlsafe(32)


def hash_token(raw_token: str) -> str:
    """Compute SHA-256 hex digest of a raw invitation token."""
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def verify_token_hash(raw_token: str, stored_hash: str | None) -> bool:
    """Constant-time verification of a raw token against a persisted hash."""
    if not raw_token or not stored_hash:
        return False
    computed = hash_token(raw_token)
    return hmac.compare_digest(computed, stored_hash)


def compute_token_expiration(
    submission_deadline: datetime,
    *,
    now: datetime | None = None,
) -> datetime:
    """
    Bound token validity by the RFQ submission deadline and max configured TTL.
    """
    current = now or datetime.now(timezone.utc)
    deadline_utc = _to_utc(submission_deadline)
    max_ttl = current + timedelta(hours=max(1, config.RFQ_TOKEN_MAX_TTL_HOURS))
    return min(deadline_utc, max_ttl)


def issue_invitation_token(
    invitation: RFQInvitation,
    submission_deadline: datetime,
    *,
    now: datetime | None = None,
) -> str:
    """
    Generate a fresh raw token, store ONLY its SHA-256 hash on the invitation
    (invalidating any prior active link), and return the raw token for outbound email.
    """
    raw_token = generate_raw_token()
    invitation.token_hash = hash_token(raw_token)
    invitation.token_expires_at = compute_token_expiration(submission_deadline, now=now)
    return raw_token


def validate_portal_token(
    db: Session,
    raw_token: str,
) -> tuple[RFQInvitation, RFQ]:
    """
    Validate an incoming supplier portal token and return (invitation, rfq).

    Raises HTTPException:
    - 404: unknown or malformed token
    - 410: revoked invitation, expired token, expired RFQ deadline, or closed/cancelled RFQ
    """
    clean_token = (raw_token or "").strip()
    if not clean_token or len(clean_token) < 16 or len(clean_token) > 256:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid RFQ invitation link.",
        )

    candidate_hash = hash_token(clean_token)
    invitation = (
        db.query(RFQInvitation)
        .filter(RFQInvitation.token_hash == candidate_hash)
        .first()
    )

    if not invitation or not verify_token_hash(clean_token, invitation.token_hash):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid RFQ invitation link.",
        )

    rfq = (
        db.query(RFQ)
        .filter(
            RFQ.id == invitation.rfq_id,
            RFQ.organization_id == invitation.organization_id,
        )
        .first()
    )
    if not rfq:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Associated RFQ was not found.",
        )

    if invitation.status == "revoked":
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This RFQ invitation has been revoked.",
        )

    now = datetime.now(timezone.utc)
    deadline_utc = _to_utc(rfq.submission_deadline)

    # Allow already-submitted or already-declined suppliers to still view their confirmation
    # status on GET, unless the RFQ itself was deleted. Wait: expired/closed checks apply to
    # pending/sent/viewed invitations (or action endpoints check status explicitly).
    if invitation.status not in ("submitted", "declined"):
        if rfq.status in ("closed", "cancelled", "expired"):
            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail=f"This RFQ is {rfq.status} and is no longer accepting responses.",
            )

        if rfq.status != "published":
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="RFQ is not currently open.",
            )

        if now > deadline_utc or (
            invitation.token_expires_at is not None and now > _to_utc(invitation.token_expires_at)
        ):
            # Transition expired invitation/RFQ safely
            if now > deadline_utc and rfq.status == "published":
                prev_rfq_status = rfq.status
                rfq.status = "expired"
                rfq.closed_at = now
                rfq.closure_reason = "Submission deadline passed"
                record_audit_event(
                    db,
                    organization_id=rfq.organization_id,
                    entity_type="rfq",
                    entity_id=rfq.id,
                    action="rfq_expired",
                    actor_type="system",
                    previous_status=prev_rfq_status,
                    new_status="expired",
                    details={"rfq_number": rfq.rfq_number},
                )

            if invitation.status != "expired":
                prev_inv_status = invitation.status
                invitation.status = "expired"
                record_audit_event(
                    db,
                    organization_id=invitation.organization_id,
                    entity_type="rfq_invitation",
                    entity_id=invitation.id,
                    action="rfq_invitation_expired",
                    actor_type="system",
                    previous_status=prev_inv_status,
                    new_status="expired",
                    details={"rfq_id": str(rfq.id)},
                )
            db.commit()

            raise HTTPException(
                status_code=status.HTTP_410_GONE,
                detail="This RFQ invitation has expired because the submission deadline has passed.",
            )

    return invitation, rfq
