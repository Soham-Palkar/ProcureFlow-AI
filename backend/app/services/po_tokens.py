"""
Cryptographically Secure Purchase Order Supplier Portal Token & Rate Limit Service (Phase 6.4).

Reuses SHA-256 hashing & CSPRNG generation from `rfq_tokens`, scoped exclusively to
`PurchaseOrderDispatch` records (separate from RFQ invitation tokens).
"""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core import config
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_order_execution import PurchaseOrderDispatch
from app.services.rfq_tokens import generate_raw_token, hash_token, verify_token_hash


_RATE_LIMIT_LOCK = threading.Lock()
_RATE_LIMIT_BUCKETS: dict[str, deque[float]] = defaultdict(deque)


def reset_portal_rate_limiter() -> None:
    with _RATE_LIMIT_LOCK:
        _RATE_LIMIT_BUCKETS.clear()


def check_po_portal_rate_limit(
    bucket_key: str,
    *,
    max_requests: int = 60,
    window_seconds: int = 60,
) -> None:
    """Lightweight sliding-window rate limiter for public PO supplier portal routes."""
    now_ts = time.monotonic()
    cutoff = now_ts - max(1, window_seconds)
    with _RATE_LIMIT_LOCK:
        q = _RATE_LIMIT_BUCKETS[bucket_key]
        while q and q[0] < cutoff:
            q.popleft()
        if len(q) >= max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many portal requests. Please wait a moment and try again.",
            )
        q.append(now_ts)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def issue_po_portal_token(
    dispatch: PurchaseOrderDispatch,
    *,
    now: datetime | None = None,
) -> str:
    """
    Generate a fresh raw token, persist ONLY its SHA-256 hash on the dispatch record,
    and return the raw token for outbound email delivery only.
    """
    current = now or datetime.now(timezone.utc)
    raw_token = generate_raw_token()
    dispatch.token_hash = hash_token(raw_token)
    dispatch.token_expires_at = current + timedelta(hours=max(1, config.PO_TOKEN_MAX_TTL_HOURS))
    dispatch.token_revoked_at = None
    return raw_token


def validate_po_portal_token(
    db: Session,
    raw_token: str,
) -> tuple[PurchaseOrderDispatch, PurchaseOrder]:
    """
    Validate a PO supplier portal token and verify PO + supplier scoping & revision.
    Never exposes whether unrelated PO IDs exist.
    """
    clean_token = (raw_token or "").strip()
    if not clean_token or len(clean_token) < 16 or len(clean_token) > 256:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid Purchase Order portal link.",
        )

    candidate_hash = hash_token(clean_token)
    dispatch = (
        db.query(PurchaseOrderDispatch)
        .filter(PurchaseOrderDispatch.token_hash == candidate_hash)
        .first()
    )
    if not dispatch or not verify_token_hash(clean_token, dispatch.token_hash):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid Purchase Order portal link.",
        )

    if dispatch.token_revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This Purchase Order portal link has been revoked.",
        )

    now = datetime.now(timezone.utc)
    if dispatch.token_expires_at is not None and _to_utc(dispatch.token_expires_at) < now:
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This Purchase Order portal link has expired.",
        )

    po = (
        db.query(PurchaseOrder)
        .filter(
            PurchaseOrder.id == dispatch.purchase_order_id,
            PurchaseOrder.organization_id == dispatch.organization_id,
        )
        .first()
    )
    if not po:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Invalid Purchase Order portal link.",
        )

    if dispatch.supplier_id is None or po.supplier_id != dispatch.supplier_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This portal link is not authorized for the linked supplier.",
        )

    if dispatch.dispatch_status != "sent":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Purchase Order has not been dispatched yet.",
        )

    if int(getattr(po, "revision_number", 1) or 1) != int(getattr(dispatch, "revision_number", 1) or 1):
        raise HTTPException(
            status_code=status.HTTP_410_GONE,
            detail="This Purchase Order has been revised. Please use the link sent for the latest approved revision.",
        )

    return dispatch, po
