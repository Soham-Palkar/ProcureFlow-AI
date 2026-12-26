"""
Append-only Procurement Audit Logging Service (Phase 6, Task 6.1.2).

Guarantees:
- Only exposes append (record) and organization-scoped read operations.
- Never updates or deletes historical audit records.
- Scrubs sensitive keys (tokens, secrets, passwords, API keys, bank details)
  from structured details before persistence.
"""

from __future__ import annotations

import uuid
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import (
    AUDIT_ALLOWED_ACTOR_TYPES,
    AUDIT_ALLOWED_ENTITY_TYPES,
    ProcurementAuditLog,
)


SENSITIVE_KEY_FRAGMENTS = (
    "token",
    "secret",
    "password",
    "passwd",
    "api_key",
    "apikey",
    "authorization",
    "auth_header",
    "bank_account",
    "account_number",
    "ifsc",
    "iban",
    "swift",
    "cvv",
    "private_key",
)


def _is_sensitive_key(key: str) -> bool:
    lowered = key.lower()
    return any(fragment in lowered for fragment in SENSITIVE_KEY_FRAGMENTS)


def _sanitize_value(value: Any) -> Any:
    if isinstance(value, dict):
        return sanitize_audit_details(value)
    if isinstance(value, (list, tuple)):
        return [_sanitize_value(item) for item in value]
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    return str(value)


def sanitize_audit_details(details: dict[str, Any] | None) -> dict[str, Any]:
    """
    Remove sensitive fields and ensure JSON-safe primitive types for audit metadata.
    """
    if not details or not isinstance(details, dict):
        return {}

    cleaned: dict[str, Any] = {}
    for key, val in details.items():
        key_str = str(key)
        if _is_sensitive_key(key_str):
            cleaned[key_str] = "[REDACTED]"
        else:
            cleaned[key_str] = _sanitize_value(val)
    return cleaned


def record_audit_event(
    db: Session,
    *,
    organization_id: UUID,
    entity_type: str,
    entity_id: UUID,
    action: str,
    actor_type: str = "user",
    actor_id: UUID | None = None,
    actor_label: str | None = None,
    previous_status: str | None = None,
    new_status: str | None = None,
    details: dict[str, Any] | None = None,
) -> ProcurementAuditLog:
    """
    Stage an immutable ProcurementAuditLog entry on the current SQLAlchemy session.

    The caller commits the transaction so the business operation and audit record
    succeed or roll back atomically.
    """
    if entity_type not in AUDIT_ALLOWED_ENTITY_TYPES:
        raise ValueError(
            f"Invalid audit entity_type '{entity_type}'. Allowed: {AUDIT_ALLOWED_ENTITY_TYPES}"
        )
    if actor_type not in AUDIT_ALLOWED_ACTOR_TYPES:
        raise ValueError(
            f"Invalid audit actor_type '{actor_type}'. Allowed: {AUDIT_ALLOWED_ACTOR_TYPES}"
        )
    if not action or not action.strip():
        raise ValueError("Audit action must be a non-empty string.")

    event = ProcurementAuditLog(
        id=uuid.uuid4(),
        organization_id=organization_id,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action.strip(),
        actor_type=actor_type,
        actor_id=actor_id,
        actor_label=actor_label,
        previous_status=previous_status,
        new_status=new_status,
        details=sanitize_audit_details(details),
    )
    db.add(event)
    return event


def record_member_audit_event(
    db: Session,
    *,
    membership: OrganizationMember,
    entity_type: str,
    entity_id: UUID,
    action: str,
    previous_status: str | None = None,
    new_status: str | None = None,
    details: dict[str, Any] | None = None,
) -> ProcurementAuditLog:
    """
    Convenience wrapper deriving organization_id and actor metadata from an
    authenticated OrganizationMember.
    """
    actor_label = f"{membership.role}:{str(membership.user_id)[:8]}"
    return record_audit_event(
        db,
        organization_id=membership.organization_id,
        entity_type=entity_type,
        entity_id=entity_id,
        action=action,
        actor_type="user",
        actor_id=membership.user_id,
        actor_label=actor_label,
        previous_status=previous_status,
        new_status=new_status,
        details=details,
    )


def list_audit_events(
    db: Session,
    *,
    organization_id: UUID,
    entity_type: str | None = None,
    entity_id: UUID | None = None,
) -> list[ProcurementAuditLog]:
    """
    Read-only organization-scoped retrieval of audit events in reverse chronological order.
    """
    query = db.query(ProcurementAuditLog).filter(
        ProcurementAuditLog.organization_id == organization_id
    )
    if entity_type is not None:
        query = query.filter(ProcurementAuditLog.entity_type == entity_type)
    if entity_id is not None:
        query = query.filter(ProcurementAuditLog.entity_id == entity_id)

    return query.order_by(ProcurementAuditLog.created_at.desc()).all()
