"""
Phase 6.4 Purchase Order Execution, Supplier Dispatch, Portal Acknowledgement,
Shipment Tracking, Delivery Confirmation & Cancellation Service.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core import config
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_order_execution import (
    PurchaseOrderAcknowledgement,
    PurchaseOrderDeliveryConfirmation,
    PurchaseOrderDispatch,
    PurchaseOrderDispatchAttempt,
    PurchaseOrderDocument,
    PurchaseOrderShipment,
)
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQInvitation
from app.models.supplier import Supplier
from app.services.email_service import (
    build_po_dispatch_email,
    build_po_portal_url,
    email_service,
)
from app.services.po_tokens import issue_po_portal_token, validate_po_portal_token
from app.services.procurement_audit import (
    list_audit_events,
    record_audit_event,
    record_member_audit_event,
)
from app.services.purchase_order_pdf_service import (
    get_current_approved_po_document,
    read_private_bytes,
    validate_and_store_supporting_document,
)


def _get_scoped_po(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    lock: bool = False,
) -> PurchaseOrder:
    query = db.query(PurchaseOrder).filter(
        PurchaseOrder.id == po_id,
        PurchaseOrder.organization_id == organization_id,
    )
    if lock and hasattr(query, "with_for_update"):
        query = query.with_for_update()
    po = query.first()
    if not po:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Purchase order not found.")
    return po


def _get_dispatch_for_revision(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    revision_number: int,
    lock: bool = False,
) -> PurchaseOrderDispatch | None:
    query = db.query(PurchaseOrderDispatch).filter(
        PurchaseOrderDispatch.organization_id == organization_id,
        PurchaseOrderDispatch.purchase_order_id == po_id,
        PurchaseOrderDispatch.revision_number == revision_number,
    )
    if lock and hasattr(query, "with_for_update"):
        query = query.with_for_update()
    return query.first()


def _classify_email_failure(provider_name: str, error_msg: str | None) -> str:
    msg = (error_msg or "").lower()
    if provider_name == "disabled" or "disabled" in msg:
        return "provider_disabled"
    if "timed out" in msg or "timeout" in msg:
        return "timeout"
    if "missing" in msg or "invalid" in msg or "configuration" in msg:
        return "provider_config"
    return "provider_error"


def resolve_po_recipient_email(
    db: Session,
    *,
    organization_id: UUID,
    po: PurchaseOrder,
) -> tuple[str, Supplier]:
    if not po.supplier_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Purchase Order does not have an associated supplier.",
        )

    supplier = (
        db.query(Supplier)
        .filter(
            Supplier.id == po.supplier_id,
            Supplier.organization_id == organization_id,
        )
        .first()
    )
    if not supplier:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Associated supplier was not found in this organization.",
        )

    # Prefer RFQ invitation email snapshot for RFQ-originated quotations
    if po.quotation_id:
        quotation = (
            db.query(Quotation)
            .filter(
                Quotation.id == po.quotation_id,
                Quotation.organization_id == organization_id,
            )
            .first()
        )
        if quotation and getattr(quotation, "rfq_invitation_id", None):
            inv = (
                db.query(RFQInvitation)
                .filter(
                    RFQInvitation.id == quotation.rfq_invitation_id,
                    RFQInvitation.organization_id == organization_id,
                    RFQInvitation.supplier_id == supplier.id,
                )
                .first()
            )
            inv_email = (getattr(inv, "supplier_email", None) or "").strip() if inv else ""
            if inv_email and "@" in inv_email:
                return inv_email, supplier

    sup_email = (getattr(supplier, "email", None) or "").strip()
    if not sup_email or "@" not in sup_email:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A valid supplier recipient email address is required before dispatching the Purchase Order.",
        )
    return sup_email, supplier


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _find_latest_attempt(
    db: Session,
    *,
    organization_id: UUID,
    dispatch_id: UUID,
    attempt_number: int | None = None,
) -> PurchaseOrderDispatchAttempt | None:
    query = db.query(PurchaseOrderDispatchAttempt).filter(
        PurchaseOrderDispatchAttempt.organization_id == organization_id,
        PurchaseOrderDispatchAttempt.dispatch_id == dispatch_id,
    )
    if attempt_number is not None:
        query = query.filter(PurchaseOrderDispatchAttempt.attempt_number == attempt_number)
    rows = query.all()
    if not isinstance(rows, list) or not rows:
        return None
    rows.sort(key=lambda a: int(getattr(a, "attempt_number", 0) or 0), reverse=True)
    return rows[0]


def _recover_stale_sending_dispatch(
    db: Session,
    *,
    po: PurchaseOrder,
    dispatch: PurchaseOrderDispatch,
    now: datetime | None = None,
    actor_membership: OrganizationMember | None = None,
) -> bool:
    """
    Detect an in-flight 'sending' dispatch that exceeded PO_DISPATCH_STALE_SECONDS
    (e.g. worker crash before committing provider response) and transition it to
    'reconciliation_required' WITHOUT blindly resending. Returns True if promoted.
    """
    if dispatch.dispatch_status != "sending":
        return False
    current = now or datetime.now(timezone.utc)
    started_at = dispatch.last_attempt_at or dispatch.updated_at or dispatch.created_at
    if started_at is None:
        elapsed = float(config.PO_DISPATCH_STALE_SECONDS)
    else:
        elapsed = (current - _to_utc(started_at)).total_seconds()
    if elapsed < max(1, int(config.PO_DISPATCH_STALE_SECONDS)):
        return False

    latest_attempt = _find_latest_attempt(
        db,
        organization_id=po.organization_id,
        dispatch_id=dispatch.id,
        attempt_number=int(dispatch.attempt_count or 1),
    )
    stale_msg = (
        f"Dispatch attempt #{dispatch.attempt_count} stalled in 'sending' for "
        f"{int(elapsed)}s (possible crash/timeout before outcome persistence); manual reconciliation required."
    )
    if latest_attempt is not None and latest_attempt.status == "sending":
        latest_attempt.status = "failed"
        latest_attempt.failure_category = "stale_sending_crash"
        latest_attempt.error_message = stale_msg

    # Provisionally retain token_hash under dispatch_status='reconciliation_required' so if
    # reconciliation confirms delivery succeeded, the recipient's portal link works safely.
    dispatch.dispatch_status = "reconciliation_required"
    dispatch.failure_category = "stale_sending_crash"
    dispatch.error_message = stale_msg
    dispatch.updated_at = current

    prev_po_status = po.supplier_dispatch_status
    po.supplier_dispatch_status = "reconciliation_required"

    details = {
        "po_number": po.po_number,
        "dispatch_id": str(dispatch.id),
        "revision_number": int(getattr(dispatch, "revision_number", 1) or 1),
        "attempt_number": int(dispatch.attempt_count or 1),
        "failure_category": "stale_sending_crash",
        "elapsed_seconds": int(elapsed),
    }
    if actor_membership is not None:
        record_member_audit_event(
            db,
            membership=actor_membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatch_reconciliation_required",
            previous_status=prev_po_status,
            new_status="reconciliation_required",
            details=details,
        )
    else:
        record_audit_event(
            db,
            organization_id=po.organization_id,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatch_reconciliation_required",
            actor_type="system",
            previous_status=prev_po_status,
            new_status="reconciliation_required",
            details=details,
        )
    db.commit()
    db.refresh(dispatch)
    db.refresh(po)
    return True


def _execute_dispatch_send(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    is_retry: bool,
) -> tuple[PurchaseOrderDispatch, PurchaseOrderDispatchAttempt]:
    """
    Concurrency-safe dispatch executor with crash & timeout recovery:
    Phase A (locked): validate state & promote any stale 'sending' -> commit 'sending' dispatch + attempt + idempotency key.
    Phase B: render sanitized email + attach PDF -> call existing email_service.
    Phase C (locked): finalize attempt ('sent' | 'failed') and dispatch ('sent' | 'failed' | 'reconciliation_required').
    """
    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)

    if po.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order cannot be dispatched while approval_status is '{po.approval_status}'.",
        )
    if po.status != "Issued":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only Issued Purchase Orders can be dispatched (current status: '{po.status}').",
        )

    revision = int(getattr(po, "revision_number", 1) or 1)
    doc = get_current_approved_po_document(db, organization_id=membership.organization_id, po=po)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Generate the official PO PDF for the current approved revision before dispatching.",
        )

    pdf_bytes = read_private_bytes(doc.storage_key)
    recipient_email, supplier = resolve_po_recipient_email(
        db,
        organization_id=membership.organization_id,
        po=po,
    )

    dispatch = _get_dispatch_for_revision(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        revision_number=revision,
        lock=True,
    )

    now = datetime.now(timezone.utc)
    if dispatch is not None and dispatch.dispatch_status == "sending":
        if _recover_stale_sending_dispatch(
            db,
            po=po,
            dispatch=dispatch,
            now=now,
            actor_membership=membership,
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Previous dispatch attempt timed out or crashed while sending and now requires manual reconciliation before retrying.",
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A dispatch attempt is already in progress for this Purchase Order.",
        )

    if dispatch is not None and dispatch.dispatch_status == "reconciliation_required":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Previous dispatch outcome is ambiguous and requires reconciliation via POST /dispatch/reconcile before retrying.",
        )

    if is_retry:
        if dispatch is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="No prior dispatch record exists for this PO revision to retry.",
            )
        if dispatch.dispatch_status == "sent":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Purchase Order has already been successfully dispatched for this revision.",
            )
        if dispatch.dispatch_status != "failed":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Retry is only allowed for failed dispatches (current status: '{dispatch.dispatch_status}').",
            )
    else:
        if dispatch is not None:
            if dispatch.dispatch_status == "sent":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Purchase Order has already been dispatched for the current approved revision.",
                )
            if dispatch.dispatch_status == "failed":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Previous dispatch failed. Use the dispatch retry operation.",
                )

    if dispatch is None:
        dispatch = PurchaseOrderDispatch(
            id=uuid.uuid4(),
            organization_id=membership.organization_id,
            purchase_order_id=po.id,
            document_id=doc.id,
            supplier_id=supplier.id,
            revision_number=revision,
            recipient_email=recipient_email,
            dispatch_status="sending",
            attempt_count=1,
            last_attempt_at=now,
            dispatched_by=membership.user_id,
            updated_at=now,
        )
        db.add(dispatch)
    else:
        dispatch.document_id = doc.id
        dispatch.supplier_id = supplier.id
        dispatch.recipient_email = recipient_email
        dispatch.dispatch_status = "sending"
        dispatch.attempt_count = int(dispatch.attempt_count or 0) + 1
        dispatch.last_attempt_at = now
        dispatch.dispatched_by = membership.user_id
        dispatch.failure_category = None
        dispatch.error_message = None
        dispatch.updated_at = now

    attempt_num = int(dispatch.attempt_count)
    idem_key = f"po-{po.id}-rev{revision}-att{attempt_num}"
    dispatch.idempotency_key = idem_key
    raw_token = issue_po_portal_token(dispatch, now=now)
    prev_po_dispatch_status = po.supplier_dispatch_status
    po.supplier_dispatch_status = "sending"

    provider_hint = getattr(email_service.provider, "name", "unknown")
    in_flight_attempt = PurchaseOrderDispatchAttempt(
        id=uuid.uuid4(),
        organization_id=membership.organization_id,
        dispatch_id=dispatch.id,
        purchase_order_id=po.id,
        attempt_number=attempt_num,
        revision_number=revision,
        recipient_email=recipient_email,
        provider=provider_hint,
        status="sending",
        idempotency_key=idem_key,
        attempted_by=membership.user_id,
        attempted_at=now,
    )
    db.add(in_flight_attempt)

    try:
        db.flush()
        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatch_started",
            previous_status=prev_po_dispatch_status,
            new_status="sending",
            details={
                "po_number": po.po_number,
                "revision_number": revision,
                "attempt_number": attempt_num,
                "recipient_email": recipient_email,
                "document_id": str(doc.id),
                "idempotency_key": idem_key,
                "is_retry": is_retry,
            },
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Concurrent dispatch detected for this Purchase Order revision.",
        )

    org = db.query(Organization).filter(Organization.id == membership.organization_id).first()
    pr = (
        db.query(PurchaseRequest)
        .filter(
            PurchaseRequest.id == po.purchase_request_id,
            PurchaseRequest.organization_id == membership.organization_id,
        )
        .first()
        if po.purchase_request_id
        else None
    )
    org_name = getattr(org, "name", None) or "ProcureFlow AI"
    order_summary = getattr(pr, "title", None) or f"Purchase Order {po.po_number}"
    total_dec = Decimal(str(po.total_amount or 0))
    total_display = f"{po.currency or 'INR'} {total_dec:,.2f}"
    delivery_terms = f"{po.delivery_days} days from issue" if po.delivery_days is not None else "Standard lead time"
    payment_terms = po.payment_terms or "Standard terms"
    portal_url = build_po_portal_url(raw_token)

    email_msg = build_po_dispatch_email(
        to_email=recipient_email,
        supplier_name=supplier.name,
        organization_name=org_name,
        po_number=po.po_number,
        revision_number=revision,
        order_summary=order_summary,
        total_amount_display=total_display,
        delivery_terms=delivery_terms,
        payment_terms=payment_terms,
        portal_url=portal_url,
        pdf_filename=doc.file_name,
        pdf_bytes=pdf_bytes,
        idempotency_key=idem_key,
    )

    try:
        send_res = email_service.send_email(email_msg)
    except Exception as exc:
        provider_name = getattr(email_service.provider, "name", "unknown")
        from app.services.email_service import EmailSendResult

        send_res = EmailSendResult(
            success=False,
            provider=provider_name,
            status="failed",
            error=f"Unexpected email provider exception: {type(exc).__name__}",
            ambiguous=isinstance(exc, TimeoutError),
        )

    finish_now = datetime.now(timezone.utc)
    # Re-lock PO and dispatch before recording final outcome
    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)
    dispatch = _get_dispatch_for_revision(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        revision_number=revision,
        lock=True,
    )
    attempt = _find_latest_attempt(
        db,
        organization_id=membership.organization_id,
        dispatch_id=dispatch.id,
        attempt_number=attempt_num,
    )
    if attempt is None:
        attempt = in_flight_attempt

    if send_res.success:
        attempt.provider = send_res.provider
        attempt.status = "sent"
        attempt.provider_message_id = send_res.message_id
        attempt.failure_category = None
        attempt.error_message = None
        attempt.attempted_at = finish_now

        dispatch.dispatch_status = "sent"
        dispatch.sent_at = finish_now
        dispatch.provider = send_res.provider
        dispatch.provider_message_id = send_res.message_id
        dispatch.failure_category = None
        dispatch.error_message = None
        dispatch.updated_at = finish_now

        po.supplier_dispatch_status = "sent"
        po.sent_to_supplier_at = finish_now
        if po.acknowledgement_status == "not_sent":
            po.acknowledgement_status = "pending"

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatched",
            previous_status="sending",
            new_status="sent",
            details={
                "po_number": po.po_number,
                "dispatch_id": str(dispatch.id),
                "attempt_number": attempt_num,
                "revision_number": revision,
                "provider": send_res.provider,
                "provider_message_id": send_res.message_id,
                "idempotency_key": idem_key,
                "recipient_email": recipient_email,
            },
        )
    elif getattr(send_res, "ambiguous", False):
        failure_cat = "ambiguous_timeout"
        sanitized_err = (send_res.error or "Email provider outcome unknown due to timeout.")[:400]

        attempt.provider = send_res.provider
        attempt.status = "failed"
        attempt.failure_category = failure_cat
        attempt.error_message = sanitized_err
        attempt.attempted_at = finish_now

        # Retain token_hash provisionally while blocked at dispatch_status='reconciliation_required'
        dispatch.dispatch_status = "reconciliation_required"
        dispatch.provider = send_res.provider
        dispatch.failure_category = failure_cat
        dispatch.error_message = sanitized_err
        dispatch.updated_at = finish_now

        po.supplier_dispatch_status = "reconciliation_required"

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatch_reconciliation_required",
            previous_status="sending",
            new_status="reconciliation_required",
            details={
                "po_number": po.po_number,
                "dispatch_id": str(dispatch.id),
                "attempt_number": attempt_num,
                "revision_number": revision,
                "provider": send_res.provider,
                "failure_category": failure_cat,
                "idempotency_key": idem_key,
                "error": sanitized_err,
            },
        )
    else:
        failure_cat = _classify_email_failure(send_res.provider, send_res.error)
        sanitized_err = (send_res.error or "Email provider rejected dispatch.")[:400]

        attempt.provider = send_res.provider
        attempt.status = "failed"
        attempt.failure_category = failure_cat
        attempt.error_message = sanitized_err
        attempt.attempted_at = finish_now

        # Deterministic pre-delivery failure: invalidate unsent token hash safely
        dispatch.dispatch_status = "failed"
        dispatch.provider = send_res.provider
        dispatch.failure_category = failure_cat
        dispatch.error_message = sanitized_err
        dispatch.token_hash = None
        dispatch.token_expires_at = None
        dispatch.updated_at = finish_now

        po.supplier_dispatch_status = "failed"

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_dispatch_failed",
            previous_status="sending",
            new_status="failed",
            details={
                "po_number": po.po_number,
                "dispatch_id": str(dispatch.id),
                "attempt_number": attempt_num,
                "revision_number": revision,
                "provider": send_res.provider,
                "failure_category": failure_cat,
                "idempotency_key": idem_key,
                "error": sanitized_err,
            },
        )

    db.commit()
    db.refresh(dispatch)
    db.refresh(attempt)
    return dispatch, attempt


def reconcile_purchase_order_dispatch(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    outcome: str,
    notes: str,
    provider_message_id: str | None = None,
) -> tuple[PurchaseOrderDispatch, PurchaseOrderDispatchAttempt]:
    """
    Controlled reconciliation for stalled 'sending' or 'reconciliation_required' dispatches.
    """
    if outcome not in ("confirm_sent", "confirm_failed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Reconciliation outcome must be 'confirm_sent' or 'confirm_failed'.",
        )
    clean_notes = notes.strip()
    if len(clean_notes) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Reconciliation notes are required (min 3 characters).",
        )

    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)
    if po.approval_status != "approved" or po.status != "Issued":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order must be Approved and Issued to reconcile dispatch (status='{po.status}', approval='{po.approval_status}').",
        )

    revision = int(getattr(po, "revision_number", 1) or 1)
    doc = get_current_approved_po_document(db, organization_id=membership.organization_id, po=po)
    if doc is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Official PO PDF for the current approved revision is missing; generate PDF before reconciling.",
        )

    dispatch = _get_dispatch_for_revision(
        db,
        organization_id=membership.organization_id,
        po_id=po.id,
        revision_number=revision,
        lock=True,
    )
    if dispatch is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No dispatch record found for this PO revision.")

    now = datetime.now(timezone.utc)
    if dispatch.dispatch_status == "sending":
        if not _recover_stale_sending_dispatch(
            db,
            po=po,
            dispatch=dispatch,
            now=now,
            actor_membership=membership,
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Dispatch is still actively in progress; wait for stale timeout before manual reconciliation.",
            )

    if dispatch.dispatch_status != "reconciliation_required":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only dispatches in 'reconciliation_required' state can be reconciled (current: '{dispatch.dispatch_status}').",
        )

    expected_attempt_num = int(dispatch.attempt_count or 1)
    latest_attempt = _find_latest_attempt(
        db,
        organization_id=membership.organization_id,
        dispatch_id=dispatch.id,
        attempt_number=expected_attempt_num,
    )
    if latest_attempt is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Current dispatch attempt #{expected_attempt_num} was not found for reconciliation.",
        )
    if (
        int(getattr(latest_attempt, "revision_number", 1) or 1) != revision
        or latest_attempt.reconciled_at is not None
        or latest_attempt.status != "failed"
        or latest_attempt.failure_category not in ("stale_sending_crash", "ambiguous_timeout")
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Current dispatch attempt is not in an unreconciled ambiguous/stale state.",
        )

    prev_status = dispatch.dispatch_status
    dispatch.reconciled_at = now
    dispatch.reconciled_by = membership.user_id
    dispatch.reconciliation_notes = clean_notes
    dispatch.updated_at = now

    latest_attempt.reconciled_at = now
    latest_attempt.reconciled_by = membership.user_id
    latest_attempt.reconciliation_notes = clean_notes

    if outcome == "confirm_sent":
        if not dispatch.token_hash:
            issue_po_portal_token(dispatch, now=now)
        msg_id = provider_message_id.strip() if provider_message_id and provider_message_id.strip() else dispatch.provider_message_id
        dispatch.dispatch_status = "sent"
        dispatch.sent_at = dispatch.sent_at or now
        dispatch.provider_message_id = msg_id
        dispatch.failure_category = None
        dispatch.error_message = None

        latest_attempt.status = "sent"
        latest_attempt.provider_message_id = msg_id
        latest_attempt.failure_category = None
        latest_attempt.error_message = None

        po.supplier_dispatch_status = "sent"
        po.sent_to_supplier_at = po.sent_to_supplier_at or now
        if po.acknowledgement_status == "not_sent":
            po.acknowledgement_status = "pending"
        new_status = "sent"
    else:
        dispatch.dispatch_status = "failed"
        dispatch.failure_category = "reconciled_failed"
        dispatch.token_hash = None
        dispatch.token_expires_at = None

        latest_attempt.status = "failed"
        latest_attempt.failure_category = "reconciled_failed"

        po.supplier_dispatch_status = "failed"
        new_status = "failed"

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="purchase_order",
        entity_id=po.id,
        action="po_dispatch_reconciled",
        previous_status=prev_status,
        new_status=new_status,
        details={
            "po_number": po.po_number,
            "dispatch_id": str(dispatch.id),
            "revision_number": revision,
            "outcome": outcome,
            "provider_message_id": dispatch.provider_message_id,
            "reconciliation_notes": clean_notes,
        },
    )

    db.commit()
    db.refresh(dispatch)
    db.refresh(latest_attempt)
    return dispatch, latest_attempt


def dispatch_purchase_order(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
) -> tuple[PurchaseOrderDispatch, PurchaseOrderDispatchAttempt]:
    return _execute_dispatch_send(db, membership=membership, po_id=po_id, is_retry=False)


def retry_purchase_order_dispatch(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
) -> tuple[PurchaseOrderDispatch, PurchaseOrderDispatchAttempt]:
    return _execute_dispatch_send(db, membership=membership, po_id=po_id, is_retry=True)


def get_po_dispatch_history(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> tuple[PurchaseOrder, list[PurchaseOrderDispatch], list[PurchaseOrderDispatchAttempt]]:
    po = _get_scoped_po(db, organization_id=organization_id, po_id=po_id, lock=False)
    dispatches = (
        db.query(PurchaseOrderDispatch)
        .filter(
            PurchaseOrderDispatch.organization_id == organization_id,
            PurchaseOrderDispatch.purchase_order_id == po.id,
        )
        .all()
    )
    attempts = (
        db.query(PurchaseOrderDispatchAttempt)
        .filter(
            PurchaseOrderDispatchAttempt.organization_id == organization_id,
            PurchaseOrderDispatchAttempt.purchase_order_id == po.id,
        )
        .all()
    )
    d_list = list(dispatches) if isinstance(dispatches, list) else []
    for d in d_list:
        if d.dispatch_status == "sending":
            _recover_stale_sending_dispatch(db, po=po, dispatch=d)
    a_list = list(attempts) if isinstance(attempts, list) else []
    d_list.sort(key=lambda d: int(getattr(d, "revision_number", 1) or 1), reverse=True)
    a_list.sort(key=lambda a: (int(getattr(a, "revision_number", 1) or 1), int(getattr(a, "attempt_number", 0) or 0)), reverse=True)
    return po, d_list, a_list


# ---------------------------------------------------------------------------
# Supplier Portal View, Acknowledgement, Shipment & Delivery Reporting
# ---------------------------------------------------------------------------

def _get_revision_acknowledgement(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    revision_number: int,
) -> PurchaseOrderAcknowledgement | None:
    return (
        db.query(PurchaseOrderAcknowledgement)
        .filter(
            PurchaseOrderAcknowledgement.organization_id == organization_id,
            PurchaseOrderAcknowledgement.purchase_order_id == po_id,
            PurchaseOrderAcknowledgement.revision_number == revision_number,
        )
        .first()
    )


def _list_po_shipments_internal(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> list[PurchaseOrderShipment]:
    rows = (
        db.query(PurchaseOrderShipment)
        .filter(
            PurchaseOrderShipment.organization_id == organization_id,
            PurchaseOrderShipment.purchase_order_id == po_id,
        )
        .all()
    )
    res = list(rows) if isinstance(rows, list) else []
    res.sort(key=lambda s: str(getattr(s, "created_at", "") or ""), reverse=True)
    return res


def _list_po_delivery_confirmations_internal(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> list[PurchaseOrderDeliveryConfirmation]:
    rows = (
        db.query(PurchaseOrderDeliveryConfirmation)
        .filter(
            PurchaseOrderDeliveryConfirmation.organization_id == organization_id,
            PurchaseOrderDeliveryConfirmation.purchase_order_id == po_id,
        )
        .all()
    )
    res = list(rows) if isinstance(rows, list) else []
    res.sort(key=lambda d: str(getattr(d, "confirmed_at", "") or ""), reverse=True)
    return res


def get_supplier_portal_po_view(db: Session, *, raw_token: str) -> dict[str, Any]:
    dispatch, po = validate_po_portal_token(db, raw_token)
    revision = int(getattr(po, "revision_number", 1) or 1)

    org = db.query(Organization).filter(Organization.id == po.organization_id).first()
    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == po.supplier_id, Supplier.organization_id == po.organization_id)
        .first()
    )
    pr = (
        db.query(PurchaseRequest)
        .filter(
            PurchaseRequest.id == po.purchase_request_id,
            PurchaseRequest.organization_id == po.organization_id,
        )
        .first()
        if po.purchase_request_id
        else None
    )

    doc = get_current_approved_po_document(db, organization_id=po.organization_id, po=po)
    ack = _get_revision_acknowledgement(
        db,
        organization_id=po.organization_id,
        po_id=po.id,
        revision_number=revision,
    )
    shipments = _list_po_shipments_internal(db, organization_id=po.organization_id, po_id=po.id)
    confirmations = _list_po_delivery_confirmations_internal(db, organization_id=po.organization_id, po_id=po.id)
    has_supplier_report = any(c.source == "supplier_report" and int(c.revision_number or 1) == revision for c in confirmations)

    is_active_po = po.approval_status == "approved" and po.status not in ("Cancelled", "Delivered")
    can_acknowledge = is_active_po and ack is None
    can_submit_shipment = (
        is_active_po
        and po.status in ("Issued", "In Transit")
        and po.acknowledgement_status != "issue_raised"
    )
    can_report_delivery = is_active_po and po.status == "In Transit" and not has_supplier_report

    # Strictly sanitize returned data: NEVER expose budgets, scores, other bids, or internal notes.
    return {
        "organization_name": getattr(org, "name", None) or "ProcureFlow Buyer Organization",
        "supplier_name": getattr(supplier, "name", None) or "Authorized Supplier",
        "po_number": po.po_number,
        "issue_date": po.approved_at or po.created_at,
        "revision_number": revision,
        "order_title": getattr(pr, "title", None) or f"Purchase Order {po.po_number}",
        "currency": po.currency or "INR",
        "total_amount": po.total_amount,
        "delivery_days": po.delivery_days,
        "payment_terms": po.payment_terms,
        "line_items": po.line_items if isinstance(po.line_items, list) else [],
        "lifecycle_status": po.status,
        "acknowledgement_status": po.acknowledgement_status,
        "shipment_status": po.shipment_status,
        "acknowledgement_deadline": dispatch.token_expires_at,
        "pdf_available": doc is not None,
        "pdf_filename": doc.file_name if doc else None,
        "current_acknowledgement": ack,
        "shipments": shipments,
        "delivery_confirmations": confirmations,
        "can_acknowledge": can_acknowledge,
        "can_submit_shipment": can_submit_shipment,
        "can_report_delivery": can_report_delivery,
    }


def get_supplier_portal_pdf_bytes(db: Session, *, raw_token: str) -> tuple[PurchaseOrderDocument, bytes]:
    dispatch, po = validate_po_portal_token(db, raw_token)
    doc = get_current_approved_po_document(db, organization_id=po.organization_id, po=po)
    if doc is None or (dispatch.document_id and doc.id != dispatch.document_id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Official PO document for the current dispatched revision was not found.",
        )
    return doc, read_private_bytes(doc.storage_key)


def supplier_acknowledge_po(
    db: Session,
    *,
    raw_token: str,
    decision: str,
    reason: str | None = None,
    supplier_reference: str | None = None,
    comments: str | None = None,
) -> tuple[PurchaseOrder, PurchaseOrderAcknowledgement]:
    if decision not in ("acknowledged", "issue_raised"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid supplier acknowledgement decision.")

    clean_reason = reason.strip() if reason and reason.strip() else None
    if decision == "issue_raised" and (not clean_reason or len(clean_reason) < 5):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A clear reason of at least 5 characters is required when raising an issue.",
        )

    dispatch, po = validate_po_portal_token(db, raw_token)
    revision = int(getattr(po, "revision_number", 1) or 1)

    if po.status in ("Cancelled", "Delivered"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot acknowledge a Purchase Order that is '{po.status}'.",
        )

    existing_ack = _get_revision_acknowledgement(
        db,
        organization_id=po.organization_id,
        po_id=po.id,
        revision_number=revision,
    )
    if existing_ack is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This Purchase Order revision has already been responded to.",
        )

    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == po.supplier_id, Supplier.organization_id == po.organization_id)
        .first()
    )
    supplier_label = getattr(supplier, "name", None) or "Supplier Portal"
    now = datetime.now(timezone.utc)
    prev_ack_status = po.acknowledgement_status

    ack = PurchaseOrderAcknowledgement(
        id=uuid.uuid4(),
        organization_id=po.organization_id,
        purchase_order_id=po.id,
        dispatch_id=dispatch.id,
        supplier_id=po.supplier_id,
        revision_number=revision,
        status=decision,
        reason=clean_reason,
        supplier_reference=supplier_reference.strip() if supplier_reference and supplier_reference.strip() else None,
        comments=comments.strip() if comments and comments.strip() else None,
        acknowledged_at=now,
    )

    try:
        db.add(ack)
        db.flush()
        po.acknowledgement_status = decision
        po.acknowledged_at = now

        action = "po_supplier_acknowledged" if decision == "acknowledged" else "po_supplier_issue_raised"
        record_audit_event(
            db,
            organization_id=po.organization_id,
            entity_type="purchase_order",
            entity_id=po.id,
            action=action,
            actor_type="supplier_token",
            actor_id=po.supplier_id,
            actor_label=supplier_label,
            previous_status=prev_ack_status,
            new_status=decision,
            details={
                "po_number": po.po_number,
                "acknowledgement_id": str(ack.id),
                "revision_number": revision,
                "supplier_reference": ack.supplier_reference,
                "reason": clean_reason,
            },
        )
        db.commit()
        db.refresh(po)
        db.refresh(ack)
        return po, ack
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An acknowledgement for this Purchase Order revision was already recorded.",
        )


def supplier_submit_shipment(
    db: Session,
    *,
    raw_token: str,
    shipment_reference: str,
    carrier: str,
    tracking_number: str,
    dispatched_at: datetime | None = None,
    estimated_delivery_date: datetime | None = None,
    shipment_notes: str | None = None,
    supporting_filename: str | None = None,
    supporting_bytes: bytes | None = None,
) -> tuple[PurchaseOrder, PurchaseOrderShipment]:
    dispatch, po = validate_po_portal_token(db, raw_token)
    revision = int(getattr(po, "revision_number", 1) or 1)

    if po.status in ("Cancelled", "Delivered"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Shipment details cannot be submitted when PO status is '{po.status}'.",
        )
    if po.approval_status != "approved" or po.status not in ("Issued", "In Transit"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order must be Approved and Issued/In Transit before submitting shipment (current: '{po.status}').",
        )
    if po.acknowledgement_status == "issue_raised":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot submit shipment while an unresolved issue has been raised on this Purchase Order.",
        )

    doc_name: str | None = None
    doc_key: str | None = None
    if supporting_bytes is not None:
        doc_name, doc_key = validate_and_store_supporting_document(
            organization_id=po.organization_id,
            po_id=po.id,
            category="shipments",
            filename=supporting_filename,
            content=supporting_bytes,
        )

    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == po.supplier_id, Supplier.organization_id == po.organization_id)
        .first()
    )
    supplier_label = getattr(supplier, "name", None) or "Supplier Portal"
    now = datetime.now(timezone.utc)

    shipment = PurchaseOrderShipment(
        id=uuid.uuid4(),
        organization_id=po.organization_id,
        purchase_order_id=po.id,
        supplier_id=po.supplier_id,
        revision_number=revision,
        shipment_reference=shipment_reference.strip(),
        carrier=carrier.strip(),
        tracking_number=tracking_number.strip(),
        dispatched_at=dispatched_at or now,
        estimated_delivery_date=estimated_delivery_date,
        shipment_notes=shipment_notes.strip() if shipment_notes and shipment_notes.strip() else None,
        supporting_document_name=doc_name,
        supporting_document_key=doc_key,
        status="in_transit",
        submitted_by_actor="supplier_token",
        updated_at=now,
    )

    prev_po_status = po.status
    db.add(shipment)
    db.flush()

    record_audit_event(
        db,
        organization_id=po.organization_id,
        entity_type="purchase_order",
        entity_id=po.id,
        action="po_shipment_submitted",
        actor_type="supplier_token",
        actor_id=po.supplier_id,
        actor_label=supplier_label,
        previous_status=po.shipment_status,
        new_status="in_transit",
        details={
            "po_number": po.po_number,
            "shipment_id": str(shipment.id),
            "revision_number": revision,
            "carrier": shipment.carrier,
            "tracking_number": shipment.tracking_number,
            "shipment_reference": shipment.shipment_reference,
        },
    )

    if prev_po_status == "Issued":
        po.status = "In Transit"
        record_audit_event(
            db,
            organization_id=po.organization_id,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_marked_in_transit",
            actor_type="supplier_token",
            actor_id=po.supplier_id,
            actor_label=supplier_label,
            previous_status="Issued",
            new_status="In Transit",
            details={
                "po_number": po.po_number,
                "shipment_id": str(shipment.id),
                "tracking_number": shipment.tracking_number,
            },
        )

    po.shipment_status = "in_transit"
    db.commit()
    db.refresh(po)
    db.refresh(shipment)
    return po, shipment


def supplier_report_delivery(
    db: Session,
    *,
    raw_token: str,
    delivery_date: datetime,
    received_quantity: Decimal | None = None,
    notes: str | None = None,
    proof_filename: str | None = None,
    proof_bytes: bytes | None = None,
) -> tuple[PurchaseOrder, PurchaseOrderDeliveryConfirmation]:
    dispatch, po = validate_po_portal_token(db, raw_token)
    revision = int(getattr(po, "revision_number", 1) or 1)

    if po.status != "In Transit":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Delivery can only be reported when Purchase Order is 'In Transit' (current: '{po.status}').",
        )

    existing_report = (
        db.query(PurchaseOrderDeliveryConfirmation)
        .filter(
            PurchaseOrderDeliveryConfirmation.organization_id == po.organization_id,
            PurchaseOrderDeliveryConfirmation.purchase_order_id == po.id,
            PurchaseOrderDeliveryConfirmation.revision_number == revision,
            PurchaseOrderDeliveryConfirmation.source == "supplier_report",
        )
        .first()
    )
    if existing_report is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A supplier delivery report has already been submitted for this Purchase Order revision.",
        )

    proof_name: str | None = None
    proof_key: str | None = None
    if proof_bytes is not None:
        proof_name, proof_key = validate_and_store_supporting_document(
            organization_id=po.organization_id,
            po_id=po.id,
            category="delivery_proof",
            filename=proof_filename,
            content=proof_bytes,
        )

    shipments = _list_po_shipments_internal(db, organization_id=po.organization_id, po_id=po.id)
    latest_shipment = shipments[0] if shipments else None

    supplier = (
        db.query(Supplier)
        .filter(Supplier.id == po.supplier_id, Supplier.organization_id == po.organization_id)
        .first()
    )
    supplier_label = getattr(supplier, "name", None) or "Supplier Portal"
    now = datetime.now(timezone.utc)

    report = PurchaseOrderDeliveryConfirmation(
        id=uuid.uuid4(),
        organization_id=po.organization_id,
        purchase_order_id=po.id,
        shipment_id=latest_shipment.id if latest_shipment else None,
        revision_number=revision,
        source="supplier_report",
        delivery_date=delivery_date,
        received_quantity=received_quantity,
        notes=notes.strip() if notes and notes.strip() else None,
        proof_document_name=proof_name,
        proof_document_key=proof_key,
        confirmed_at=now,
    )

    try:
        db.add(report)
        db.flush()
        if latest_shipment is not None:
            latest_shipment.status = "delivery_reported"
            latest_shipment.updated_at = now
        prev_ship_status = po.shipment_status
        po.shipment_status = "delivery_reported"
        # Intentionally keep po.status = 'In Transit' until explicit buyer confirmation!

        record_audit_event(
            db,
            organization_id=po.organization_id,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_delivery_reported",
            actor_type="supplier_token",
            actor_id=po.supplier_id,
            actor_label=supplier_label,
            previous_status=prev_ship_status,
            new_status="delivery_reported",
            details={
                "po_number": po.po_number,
                "delivery_confirmation_id": str(report.id),
                "revision_number": revision,
                "received_quantity": str(received_quantity) if received_quantity is not None else None,
            },
        )
        db.commit()
        db.refresh(po)
        db.refresh(report)
        return po, report
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A delivery report already exists for this Purchase Order revision.",
        )


# ---------------------------------------------------------------------------
# Buyer Delivery Confirmation, Controlled Cancellation & Status Transition
# ---------------------------------------------------------------------------

def buyer_confirm_delivery(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    delivery_date: datetime | None = None,
    received_quantity: Decimal | None = None,
    line_item_receipts: list[dict[str, Any]] | None = None,
    notes: str | None = None,
    proof_filename: str | None = None,
    proof_bytes: bytes | None = None,
) -> tuple[PurchaseOrder, PurchaseOrderDeliveryConfirmation]:
    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)

    if po.approval_status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot confirm delivery while approval_status is '{po.approval_status}'.",
        )
    if po.status == "Delivered":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Delivery has already been confirmed for this Purchase Order.",
        )
    if po.status == "Cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot confirm delivery for a Cancelled Purchase Order.",
        )
    if po.status != "In Transit" and not (po.status == "Issued" and po.supplier_dispatch_status == "sent"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Purchase Order must be Dispatched and In Transit/Issued before delivery confirmation (current: '{po.status}', dispatch='{po.supplier_dispatch_status}').",
        )

    existing_buyer_conf = (
        db.query(PurchaseOrderDeliveryConfirmation)
        .filter(
            PurchaseOrderDeliveryConfirmation.organization_id == membership.organization_id,
            PurchaseOrderDeliveryConfirmation.purchase_order_id == po.id,
            PurchaseOrderDeliveryConfirmation.source == "buyer_confirmation",
        )
        .first()
    )
    if existing_buyer_conf is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Buyer delivery confirmation has already been recorded for this Purchase Order.",
        )

    proof_name: str | None = None
    proof_key: str | None = None
    if proof_bytes is not None:
        proof_name, proof_key = validate_and_store_supporting_document(
            organization_id=membership.organization_id,
            po_id=po.id,
            category="buyer_delivery_proof",
            filename=proof_filename,
            content=proof_bytes,
        )

    shipments = _list_po_shipments_internal(db, organization_id=membership.organization_id, po_id=po.id)
    latest_shipment = shipments[0] if shipments else None
    now = datetime.now(timezone.utc)
    revision = int(getattr(po, "revision_number", 1) or 1)

    confirmation = PurchaseOrderDeliveryConfirmation(
        id=uuid.uuid4(),
        organization_id=membership.organization_id,
        purchase_order_id=po.id,
        shipment_id=latest_shipment.id if latest_shipment else None,
        revision_number=revision,
        source="buyer_confirmation",
        delivery_date=delivery_date or now,
        received_quantity=received_quantity,
        line_item_receipts=line_item_receipts or [],
        notes=notes.strip() if notes and notes.strip() else None,
        proof_document_name=proof_name,
        proof_document_key=proof_key,
        confirmed_by_user_id=membership.user_id,
        confirmed_at=now,
    )

    try:
        db.add(confirmation)
        db.flush()

        prev_status = po.status
        po.status = "Delivered"
        po.shipment_status = "delivered"
        po.delivered_at = now
        if latest_shipment is not None:
            latest_shipment.status = "delivered"
            latest_shipment.updated_at = now

        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_delivery_confirmed",
            previous_status=prev_status,
            new_status="Delivered",
            details={
                "po_number": po.po_number,
                "delivery_confirmation_id": str(confirmation.id),
                "revision_number": revision,
                "received_quantity": str(received_quantity) if received_quantity is not None else None,
                "notes": confirmation.notes,
            },
        )
        db.commit()
        db.refresh(po)
        db.refresh(confirmation)
        return po, confirmation
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Delivery confirmation already exists for this Purchase Order.",
        )


def cancel_purchase_order(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    reason: str,
    override_in_transit: bool = False,
) -> PurchaseOrder:
    clean_reason = reason.strip() if reason and reason.strip() else ""
    if len(clean_reason) < 3:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A cancellation reason of at least 3 characters is required.",
        )

    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)

    if po.status == "Delivered":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Delivered Purchase Orders cannot be cancelled.",
        )
    if po.status == "Cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Purchase Order is already Cancelled.",
        )
    if po.status == "In Transit":
        if not override_in_transit:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Purchase Order is currently In Transit. Controlled in-transit cancellation exception is required.",
            )
        if membership.role not in ("owner", "admin"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only organization owners or admins can cancel an In Transit Purchase Order.",
            )

    now = datetime.now(timezone.utc)
    prev_status = po.status
    po.status = "Cancelled"
    po.shipment_status = "cancelled"
    po.cancelled_at = now
    po.cancellation_reason = clean_reason

    # Revoke any active dispatch tokens so cancelled POs cannot be acted upon via portal
    dispatches = (
        db.query(PurchaseOrderDispatch)
        .filter(
            PurchaseOrderDispatch.organization_id == membership.organization_id,
            PurchaseOrderDispatch.purchase_order_id == po.id,
        )
        .all()
    )
    if isinstance(dispatches, list):
        for d in dispatches:
            if d.token_revoked_at is None:
                d.token_revoked_at = now
                d.updated_at = now

    shipments = _list_po_shipments_internal(db, organization_id=membership.organization_id, po_id=po.id)
    for s in shipments:
        if s.status in ("in_transit", "delivery_reported"):
            s.status = "cancelled"
            s.updated_at = now

    record_member_audit_event(
        db,
        membership=membership,
        entity_type="purchase_order",
        entity_id=po.id,
        action="po_cancelled",
        previous_status=prev_status,
        new_status="Cancelled",
        details={
            "po_number": po.po_number,
            "reason": clean_reason,
            "override_in_transit": override_in_transit,
        },
    )

    db.commit()
    db.refresh(po)
    return po


def transition_po_lifecycle_status(
    db: Session,
    *,
    membership: OrganizationMember,
    po_id: UUID,
    target_status: str,
) -> PurchaseOrder:
    """Service-layer transition guard replacing scattered route mutations."""
    po = _get_scoped_po(db, organization_id=membership.organization_id, po_id=po_id, lock=True)
    current = po.status or "Draft"

    if current == "Delivered":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Delivered Purchase Orders are in a terminal state and cannot move back.",
        )
    if current == "Cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cancelled Purchase Orders cannot transition to another status.",
        )

    if target_status == "Cancelled":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Use POST /cancel with a mandatory cancellation reason to cancel a Purchase Order.",
        )
    if target_status == "Delivered":
        po, _ = buyer_confirm_delivery(db, membership=membership, po_id=po.id)
        return po
    if target_status == "In Transit":
        if po.approval_status != "approved" or current != "Issued":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Only Approved and Issued Purchase Orders can move to In Transit (current status='{current}', approval='{po.approval_status}').",
            )
        po.status = "In Transit"
        po.shipment_status = "in_transit"
        record_member_audit_event(
            db,
            membership=membership,
            entity_type="purchase_order",
            entity_id=po.id,
            action="po_marked_in_transit",
            previous_status=current,
            new_status="In Transit",
            details={"po_number": po.po_number},
        )
        db.commit()
        db.refresh(po)
        return po

    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Unsupported status transition from '{current}' to '{target_status}'.",
    )


def get_po_shipment_and_lifecycle_detail(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
) -> dict[str, Any]:
    po = _get_scoped_po(db, organization_id=organization_id, po_id=po_id, lock=False)
    revision = int(getattr(po, "revision_number", 1) or 1)

    docs = (
        db.query(PurchaseOrderDocument)
        .filter(
            PurchaseOrderDocument.organization_id == organization_id,
            PurchaseOrderDocument.purchase_order_id == po.id,
        )
        .all()
    )
    doc_list = list(docs) if isinstance(docs, list) else []
    doc_list.sort(key=lambda d: int(getattr(d, "revision_number", 1) or 1), reverse=True)

    _, dispatches, attempts = get_po_dispatch_history(db, organization_id=organization_id, po_id=po.id)
    acks = (
        db.query(PurchaseOrderAcknowledgement)
        .filter(
            PurchaseOrderAcknowledgement.organization_id == organization_id,
            PurchaseOrderAcknowledgement.purchase_order_id == po.id,
        )
        .all()
    )
    ack_list = list(acks) if isinstance(acks, list) else []
    ack_list.sort(key=lambda a: int(getattr(a, "revision_number", 1) or 1), reverse=True)

    shipments = _list_po_shipments_internal(db, organization_id=organization_id, po_id=po.id)
    confirmations = _list_po_delivery_confirmations_internal(db, organization_id=organization_id, po_id=po.id)
    audit_events = list_audit_events(
        db,
        organization_id=organization_id,
        entity_type="purchase_order",
        entity_id=po.id,
    )
    audit_list = list(audit_events) if isinstance(audit_events, list) else []
    audit_list.sort(key=lambda e: str(getattr(e, "created_at", "") or ""))

    current_ack = next((a for a in ack_list if int(a.revision_number or 1) == revision), None)
    return {
        "purchase_order": po,
        "documents": doc_list,
        "dispatches": dispatches,
        "dispatch_attempts": attempts,
        "current_acknowledgement": current_ack,
        "acknowledgements": ack_list,
        "shipments": shipments,
        "delivery_confirmations": confirmations,
        "audit_events": audit_list,
    }


def get_po_shipment_supporting_doc(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    shipment_id: UUID,
) -> tuple[str, bytes]:
    shipment = (
        db.query(PurchaseOrderShipment)
        .filter(
            PurchaseOrderShipment.id == shipment_id,
            PurchaseOrderShipment.purchase_order_id == po_id,
            PurchaseOrderShipment.organization_id == organization_id,
        )
        .first()
    )
    if not shipment or not shipment.supporting_document_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Supporting shipment document not found.",
        )
    content = read_private_bytes(shipment.supporting_document_key)
    filename = shipment.supporting_document_name or "shipment_document"
    return filename, content


def get_po_delivery_proof_doc(
    db: Session,
    *,
    organization_id: UUID,
    po_id: UUID,
    confirmation_id: UUID,
) -> tuple[str, bytes]:
    conf = (
        db.query(PurchaseOrderDeliveryConfirmation)
        .filter(
            PurchaseOrderDeliveryConfirmation.id == confirmation_id,
            PurchaseOrderDeliveryConfirmation.purchase_order_id == po_id,
            PurchaseOrderDeliveryConfirmation.organization_id == organization_id,
        )
        .first()
    )
    if not conf or not conf.proof_document_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Delivery proof document not found.",
        )
    content = read_private_bytes(conf.proof_document_key)
    filename = conf.proof_document_name or "delivery_proof"
    return filename, content
