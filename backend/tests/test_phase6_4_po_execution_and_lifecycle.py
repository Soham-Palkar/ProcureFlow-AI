"""
Comprehensive Tests for Phase 6.4:
PO PDF Generation, Email Dispatch & Retry, Secure Supplier PO Portal & Acknowledgement,
Shipment Tracking, Delivery Confirmation, Controlled Cancellation & Unified Audit Trail.
"""

from __future__ import annotations

import shutil
import tempfile
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock, patch

import fitz
import pytest
from fastapi.testclient import TestClient

from app.core import config
from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.main import app
from app.models.approval import Approval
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
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier
from app.services.email_service import DisabledEmailProvider, EmailSendResult, email_service
from app.services.po_tokens import reset_portal_rate_limiter


client = TestClient(app)

BACKEND_DIR = Path(__file__).resolve().parents[1]
MIGRATION_004_PATH = BACKEND_DIR / "migrations" / "004_phase6_4_po_execution.sql"
VERIFY_004_PATH = BACKEND_DIR / "migrations" / "verify_004_phase6_4.sql"


class InMemoryQuery:
    def __init__(self, rows: list):
        self._rows = list(rows)

    def _extract_attr_val(self, expr):
        left = getattr(expr, "left", None)
        right = getattr(expr, "right", None)
        if left is None:
            return None, None, None
        col_name = getattr(left, "key", None) or getattr(left, "name", None)
        op = getattr(expr, "operator", None)
        op_name = getattr(op, "__name__", "")
        val = getattr(right, "value", None)
        if val is None and hasattr(right, "effective_value"):
            val = right.effective_value
        return col_name, op_name, val

    def filter(self, *criteria):
        filtered = list(self._rows)
        for expr in criteria:
            col_name, op_name, val = self._extract_attr_val(expr)
            if not col_name:
                continue
            if op_name in ("eq", "is_"):
                filtered = [r for r in filtered if getattr(r, col_name, None) == val]
            elif op_name in ("ne", "is_not"):
                filtered = [r for r in filtered if getattr(r, col_name, None) != val]
            elif op_name == "in_op":
                val_set = set(val or [])
                filtered = [r for r in filtered if getattr(r, col_name, None) in val_set]
        return InMemoryQuery(filtered)

    def order_by(self, *args):
        return self

    def with_for_update(self):
        return self

    def count(self) -> int:
        return len(self._rows)

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self) -> list:
        return list(self._rows)


class InMemoryDB:
    def __init__(self):
        self.stores: dict[type, list] = {
            Organization: [],
            OrganizationMember: [],
            PurchaseRequest: [],
            Supplier: [],
            RFQ: [],
            RFQInvitation: [],
            Quotation: [],
            PurchaseOrder: [],
            Approval: [],
            ProcurementAuditLog: [],
            PurchaseOrderDocument: [],
            PurchaseOrderDispatch: [],
            PurchaseOrderDispatchAttempt: [],
            PurchaseOrderAcknowledgement: [],
            PurchaseOrderShipment: [],
            PurchaseOrderDeliveryConfirmation: [],
        }
        self._uncommitted: list[tuple[type, object]] = []

    def query(self, model_cls):
        return InMemoryQuery(self.stores.get(model_cls, []))

    def add(self, obj):
        store = self.stores.setdefault(type(obj), [])
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        now = datetime.now(timezone.utc)
        for ts_field in ("created_at", "generated_at", "updated_at", "attempted_at", "acknowledged_at", "confirmed_at"):
            if hasattr(obj, ts_field) and getattr(obj, ts_field, None) is None:
                setattr(obj, ts_field, now)
        if obj not in store:
            store.append(obj)
            self._uncommitted.append((type(obj), obj))

    def flush(self):
        pass

    def commit(self):
        self._uncommitted.clear()

    def rollback(self):
        for model_cls, obj in self._uncommitted:
            store = self.stores.get(model_cls, [])
            if obj in store:
                store.remove(obj)
        self._uncommitted.clear()

    def refresh(self, obj):
        pass


@pytest.fixture
def exec_env():
    reset_portal_rate_limiter()
    temp_dir = tempfile.mkdtemp(prefix="pf_po_exec_test_")
    orig_storage = config.PO_PRIVATE_STORAGE_DIR
    config.PO_PRIVATE_STORAGE_DIR = temp_dir

    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    uid_owner = uuid.uuid4()
    uid_mgr = uuid.uuid4()
    uid_approver = uuid.uuid4()
    uid_viewer = uuid.uuid4()
    uid_org_b = uuid.uuid4()

    def _member(org_id: uuid.UUID, user_id: uuid.UUID, role: str):
        m = MagicMock(spec=OrganizationMember)
        m.id = uuid.uuid4()
        m.organization_id = org_id
        m.user_id = user_id
        m.role = role
        return m

    members = {
        "owner": _member(org_a, uid_owner, "owner"),
        "mgr": _member(org_a, uid_mgr, "procurement_manager"),
        "approver": _member(org_a, uid_approver, "approver"),
        "viewer": _member(org_a, uid_viewer, "viewer"),
        "org_b": _member(org_b, uid_org_b, "owner"),
    }

    db = InMemoryDB()
    db.stores[Organization].append(Organization(id=org_a, name="Acme Precision Manufacturing", slug="acme-mfg"))
    db.stores[Organization].append(Organization(id=org_b, name="Other Tenant Corp", slug="other-corp"))
    for m in members.values():
        db.stores[OrganizationMember].append(m)

    pr = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="Industrial Servo Drives",
        category="Electronics",
        quantity=4,
        unit="units",
        specifications={"power": "2.5 kW"},
        budget=Decimal("50000.00"),
        status="evaluation",
    )
    db.stores[PurchaseRequest].append(pr)

    sup = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Vanguard Motion Systems",
        email="fallback-sales@vanguard.example",
        phone="+91-9876543210",
        address="Plot 14, Industrial Estate, Pune",
        gst_number="27AABCU9603R1ZM",
        status="approved",
    )
    db.stores[Supplier].append(sup)

    rfq = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr.id,
        rfq_number="RFQ-2026-0444",
        title="Industrial Servo Drives RFQ",
        quantity=4,
        unit="units",
        status="closed",
        submission_deadline=datetime.now(timezone.utc) - timedelta(days=1),
        created_by=uid_mgr,
    )
    db.stores[RFQ].append(rfq)

    rfq_inv = RFQInvitation(
        id=uuid.uuid4(),
        organization_id=org_a,
        rfq_id=rfq.id,
        supplier_id=sup.id,
        supplier_email="rfq-desk@vanguard.example",
        status="submitted",
    )
    db.stores[RFQInvitation].append(rfq_inv)

    now = datetime.now(timezone.utc)
    quotation = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr.id,
        supplier_id=sup.id,
        rfq_id=rfq.id,
        rfq_invitation_id=rfq_inv.id,
        submission_source="supplier_portal",
        total_amount=Decimal("42000.00"),
        currency="INR",
        delivery_days=10,
        payment_terms="Net 30",
        status="received",
        analysis_status="completed",
        analyzed_at=now - timedelta(minutes=10),
        analysis_result={
            "extraction": {
                "items": [
                    {
                        "product_name": "2.5kW AC Servo Drive",
                        "quantity": 4,
                        "unit": "units",
                        "unit_price": 10500.0,
                        "line_total": 42000.0,
                    }
                ]
            }
        },
        evaluation_status="evaluated",
        evaluated_at=now,
        evaluation_result={
            "overall_status": "compliant",
            "is_eligible_for_ranking": True,
            "is_disqualified": False,
            "disqualification_reasons": [],
            "technical_compliance": {
                "overall_status": "compliant",
                "is_eligible_for_ranking": True,
                "is_disqualified": False,
                "disqualification_reasons": [],
                "evaluated_purchase_request_id": str(pr.id),
            },
            "commercial_evaluation": {"status": "scored", "weighted_score": 94.2},
            "ranking": {"rank": 1, "is_recommended": True, "comparison_status": "competitive_evaluation", "eligible_for_ranking": True},
        },
    )
    db.stores[Quotation].append(quotation)

    state = {"current": members["mgr"]}
    app.dependency_overrides[get_current_membership] = lambda: state["current"]
    app.dependency_overrides[get_db] = lambda: (yield db)

    # Generate & approve PO helper
    def _create_approved_po() -> dict:
        state["current"] = members["mgr"]
        po = client.post(
            "/api/purchase-orders/generate",
            json={"quotation_id": str(quotation.id), "notes": "Deliver with calibration certificate."},
        ).json()
        state["current"] = members["approver"]
        approved = client.post(
            f"/api/purchase-orders/{po['id']}/approve",
            json={"comments": "Internal note: beats runner-up score 78.1"},
        )
        assert approved.status_code == 200, approved.text
        state["current"] = members["mgr"]
        return approved.json()

    yield {
        "db": db,
        "org_a": org_a,
        "org_b": org_b,
        "pr": pr,
        "supplier": sup,
        "rfq": rfq,
        "rfq_inv": rfq_inv,
        "quotation": quotation,
        "members": members,
        "set_actor": lambda k: state.__setitem__("current", members[k]),
        "create_approved_po": _create_approved_po,
    }

    app.dependency_overrides.clear()
    config.PO_PRIVATE_STORAGE_DIR = orig_storage
    shutil.rmtree(temp_dir, ignore_errors=True)
    reset_portal_rate_limiter()


def _extract_po_token_from_email(email_msg) -> str:
    marker = "/supplier/po/"
    assert marker in email_msg.text_body
    return email_msg.text_body.split(marker, 1)[1].splitlines()[0].strip()


def test_migration_004_and_verify_script_exist():
    assert MIGRATION_004_PATH.exists()
    assert VERIFY_004_PATH.exists()
    sql = MIGRATION_004_PATH.read_text(encoding="utf-8")
    for required in (
        "purchase_order_documents",
        "purchase_order_dispatches",
        "purchase_order_dispatch_attempts",
        "purchase_order_acknowledgements",
        "purchase_order_shipments",
        "purchase_order_delivery_confirmations",
        "acknowledgement_status",
        "shipment_status",
        "'sending'",
        "'reconciliation_required'",
    ):
        assert required in sql, f"Missing {required} in 004 migration"
    verify_sql = VERIFY_004_PATH.read_text(encoding="utf-8")
    assert "reconciliation_required" in verify_sql


def test_pdf_generation_rules_dedup_privacy_and_cross_tenant(exec_env):
    # Pending PO cannot generate official supplier PDF
    pending_po = client.post(
        "/api/purchase-orders/generate",
        json={"quotation_id": str(exec_env["quotation"].id)},
    ).json()
    blocked_gen = client.post(f"/api/purchase-orders/{pending_po['id']}/generate-pdf")
    assert blocked_gen.status_code == 409
    assert client.get(f"/api/purchase-orders/{pending_po['id']}/pdf").status_code == 409

    # Approve PO -> PDF succeeds
    exec_env["set_actor"]("approver")
    client.post(f"/api/purchase-orders/{pending_po['id']}/approve", json={})
    exec_env["set_actor"]("mgr")

    gen1 = client.post(f"/api/purchase-orders/{pending_po['id']}/generate-pdf")
    assert gen1.status_code == 200, gen1.text
    doc1 = gen1.json()
    assert doc1["revision_number"] == 1
    assert doc1["file_name"].endswith(".pdf")
    assert "storage_key" not in doc1

    # Duplicate call reuses same document record for unchanged revision
    gen2 = client.post(f"/api/purchase-orders/{pending_po['id']}/generate-pdf")
    assert gen2.status_code == 200
    assert gen2.json()["id"] == doc1["id"]
    assert len(exec_env["db"].stores[PurchaseOrderDocument]) == 1

    # Download & inspect PDF contents using PyMuPDF
    dl = client.get(f"/api/purchase-orders/{pending_po['id']}/pdf")
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("application/pdf")
    assert dl.headers["x-content-type-options"] == "nosniff"
    pdf_doc = fitz.open(stream=dl.content, filetype="pdf")
    full_text = "\n".join(page.get_text() for page in pdf_doc)
    pdf_doc.close()

    assert "Acme Precision Manufacturing" in full_text
    assert pending_po["po_number"] in full_text
    assert "Vanguard Motion Systems" in full_text
    assert "2.5kW AC Servo Drive" in full_text
    assert "42,000.00" in full_text
    assert "RFQ-2026-0444" in full_text

    # Cross-tenant org_b cannot generate, list, or download
    exec_env["set_actor"]("org_b")
    assert client.post(f"/api/purchase-orders/{pending_po['id']}/generate-pdf").status_code == 404
    assert client.get(f"/api/purchase-orders/{pending_po['id']}/pdf").status_code == 404
    assert client.get(f"/api/purchase-orders/{pending_po['id']}/documents").status_code == 404


def test_dispatch_eligibility_disabled_provider_retry_and_concurrency(exec_env):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]

    # Dispatch before PDF -> 409
    assert client.post(f"/api/purchase-orders/{po_id}/dispatch").status_code == 409

    # Generate PDF
    assert client.post(f"/api/purchase-orders/{po_id}/generate-pdf").status_code == 200

    # Attempt 1 with DisabledEmailProvider -> clear failed status + token invalidated
    with patch.object(email_service, "send_email", side_effect=DisabledEmailProvider().send):
        res1 = client.post(f"/api/purchase-orders/{po_id}/dispatch")
    assert res1.status_code == 200
    body1 = res1.json()
    assert body1["dispatch"]["dispatch_status"] == "failed"
    assert body1["dispatch"]["failure_category"] == "provider_disabled"
    assert body1["dispatch"]["attempt_count"] == 1
    assert body1["dispatch"]["recipient_email"] == "rfq-desk@vanguard.example"  # prefers RFQ invitation snapshot
    assert body1["purchase_order"]["supplier_dispatch_status"] == "failed"

    # Second normal /dispatch while failed -> 409 directing to /retry
    assert client.post(f"/api/purchase-orders/{po_id}/dispatch").status_code == 409

    # Attempt 2 via /dispatch/retry succeeds & preserves attempt #1 failure history
    sent_messages = []

    def _fake_send(msg):
        sent_messages.append(msg)
        return EmailSendResult(success=True, provider="smtp", status="sent", message_id="msg-9001")

    with patch.object(email_service, "send_email", side_effect=_fake_send):
        res2 = client.post(f"/api/purchase-orders/{po_id}/dispatch/retry")
    assert res2.status_code == 200
    body2 = res2.json()
    assert body2["dispatch"]["dispatch_status"] == "sent"
    assert body2["dispatch"]["attempt_count"] == 2
    assert body2["purchase_order"]["supplier_dispatch_status"] == "sent"
    assert len(sent_messages) == 1
    assert sent_messages[0].subject == f"Purchase Order {po['po_number']} — ProcureFlow AI"
    assert len(sent_messages[0].attachments) == 1
    assert "beats runner-up" not in sent_messages[0].text_body
    assert "94.2" not in sent_messages[0].text_body

    # History preserves BOTH failed attempt #1 and sent attempt #2
    hist = client.get(f"/api/purchase-orders/{po_id}/dispatch-history").json()
    assert len(hist["attempts"]) == 2
    assert {a["status"] for a in hist["attempts"]} == {"failed", "sent"}

    # Duplicate dispatch or retry after sent -> 409 Conflict
    assert client.post(f"/api/purchase-orders/{po_id}/dispatch").status_code == 409
    assert client.post(f"/api/purchase-orders/{po_id}/dispatch/retry").status_code == 409


def test_supplier_portal_security_tokens_acknowledgement_and_revisions(exec_env):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    assert client.post(f"/api/purchase-orders/{po_id}/generate-pdf").status_code == 200

    captured = []
    with patch.object(
        email_service,
        "send_email",
        side_effect=lambda msg: (captured.append(msg), EmailSendResult(success=True, provider="console", status="sent", message_id="c-1"))[1],
    ):
        client.post(f"/api/purchase-orders/{po_id}/dispatch")

    raw_token = _extract_po_token_from_email(captured[0])

    # Unknown token -> 404
    assert client.get("/api/supplier/po/invalid-token-does-not-exist-123456").status_code == 404

    # Valid token returns strictly sanitized payload (no scores, budgets, internal comments, or raw tokens)
    portal_get = client.get(f"/api/supplier/po/{raw_token}")
    assert portal_get.status_code == 200
    pdata = portal_get.json()
    assert pdata["po_number"] == po["po_number"]
    assert pdata["pdf_available"] is True
    assert pdata["can_acknowledge"] is True
    serialized = portal_get.text
    assert "beats runner-up" not in serialized
    assert "94.2" not in serialized
    assert raw_token not in serialized

    # Audit logs must not contain raw token
    for ev in exec_env["db"].stores[ProcurementAuditLog]:
        assert raw_token not in str(ev.details)

    # Supplier can download official PO PDF via portal
    sup_pdf = client.get(f"/api/supplier/po/{raw_token}/pdf")
    assert sup_pdf.status_code == 200
    assert sup_pdf.content.startswith(b"%PDF")

    # Supplier accepts PO -> records revision 1 acknowledgement
    ack_res = client.post(
        f"/api/supplier/po/{raw_token}/acknowledge",
        json={"supplier_reference": "SO-7721", "comments": "Confirmed delivery in 10 days."},
    )
    assert ack_res.status_code == 200
    assert ack_res.json()["status"] == "acknowledged"
    assert ack_res.json()["revision_number"] == 1

    # Duplicate / contradictory acknowledgement blocked -> 409
    assert client.post(f"/api/supplier/po/{raw_token}/acknowledge", json={}).status_code == 409
    assert (
        client.post(f"/api/supplier/po/{raw_token}/raise-issue", json={"reason": "Contradictory issue"}).status_code
        == 409
    )

    # Expired token -> 410
    dispatch_row = exec_env["db"].stores[PurchaseOrderDispatch][0]
    dispatch_row.token_expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    assert client.get(f"/api/supplier/po/{raw_token}").status_code == 410

    # Revoked token -> 410
    dispatch_row.token_expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
    dispatch_row.token_revoked_at = datetime.now(timezone.utc)
    assert client.get(f"/api/supplier/po/{raw_token}").status_code == 410

    # If PO is revised to revision 2, revision 1 token is rejected (410) even if unrevoked
    dispatch_row.token_revoked_at = None
    po_row = exec_env["db"].stores[PurchaseOrder][0]
    po_row.revision_number = 2
    assert client.get(f"/api/supplier/po/{raw_token}").status_code == 410


def test_full_shipment_delivery_and_controlled_cancellation_lifecycle(exec_env):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    assert client.post(f"/api/purchase-orders/{po_id}/generate-pdf").status_code == 200

    captured = []
    with patch.object(
        email_service,
        "send_email",
        side_effect=lambda msg: (captured.append(msg), EmailSendResult(success=True, provider="console", status="sent", message_id="c-2"))[1],
    ):
        client.post(f"/api/purchase-orders/{po_id}/dispatch")
    raw_token = _extract_po_token_from_email(captured[0])

    # Raise issue workflow on another branch? Here test Issue blocks shipment first?
    # Let's accept first, then submit shipment with supporting PNG document
    assert client.post(f"/api/supplier/po/{raw_token}/acknowledge", json={"supplier_reference": "SO-10"}).status_code == 200

    # Cannot report delivery before shipment moves PO to In Transit
    pre_del = client.post(
        f"/api/supplier/po/{raw_token}/delivery-report",
        data={"delivery_date": datetime.now(timezone.utc).isoformat()},
    )
    assert pre_del.status_code == 409

    # Submit shipment with valid PNG packing slip -> moves PO to In Transit
    png_bytes = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
    ship_res = client.post(
        f"/api/supplier/po/{raw_token}/shipment",
        data={
            "shipment_reference": "SHP-001",
            "carrier": "BlueDart Air",
            "tracking_number": "BD99887766",
            "estimated_delivery_date": (datetime.now(timezone.utc) + timedelta(days=3)).isoformat(),
            "shipment_notes": "Palletized & insured",
        },
        files={"supporting_document": ("waybill.png", png_bytes, "image/png")},
    )
    assert ship_res.status_code == 201, ship_res.text
    assert ship_res.json()["tracking_number"] == "BD99887766"

    po_after_ship = client.get(f"/api/purchase-orders/{po_id}").json()
    assert po_after_ship["status"] == "In Transit"
    assert po_after_ship["shipment_status"] == "in_transit"

    # Procurement manager CANNOT cancel an In Transit PO even with override_in_transit=True -> 403
    assert (
        client.post(
            f"/api/purchase-orders/{po_id}/cancel",
            json={"reason": "Attempted manager override", "override_in_transit": True},
        ).status_code
        == 403
    )

    # Owner cannot cancel In Transit without explicit override_in_transit=True -> 409
    exec_env["set_actor"]("owner")
    assert (
        client.post(
            f"/api/purchase-orders/{po_id}/cancel",
            json={"reason": "Missing override flag"},
        ).status_code
        == 409
    )

    # Supplier reports delivery arrival -> PO stays In Transit until buyer explicitly confirms!
    del_rep = client.post(
        f"/api/supplier/po/{raw_token}/delivery-report",
        data={
            "delivery_date": datetime.now(timezone.utc).isoformat(),
            "received_quantity": "4",
            "notes": "Signed at gate 2",
        },
    )
    assert del_rep.status_code == 201
    assert client.get(f"/api/purchase-orders/{po_id}").json()["status"] == "In Transit"

    # Buyer confirms delivery -> moves to Delivered & terminal
    exec_env["set_actor"]("mgr")
    conf = client.post(
        f"/api/purchase-orders/{po_id}/confirm-delivery",
        json={"received_quantity": "4", "notes": "Inspected 4/4 drives OK."},
    )
    assert conf.status_code == 200
    assert conf.json()["status"] == "Delivered"
    assert conf.json()["shipment_status"] == "delivered"

    # Duplicate delivery confirmation -> 409; Delivered PO cannot cancel or move backwards -> 409
    assert client.post(f"/api/purchase-orders/{po_id}/confirm-delivery", json={}).status_code == 409
    assert client.post(f"/api/purchase-orders/{po_id}/cancel", json={"reason": "Too late", "override_in_transit": True}).status_code == 409
    assert client.patch(f"/api/purchase-orders/{po_id}/status", json={"status": "Issued"}).status_code == 409

    # Unified lifecycle timeline includes Phase 6.3 + Phase 6.4 events
    overview = client.get(f"/api/purchase-orders/{po_id}/shipment").json()
    actions = [e["action"] for e in overview["audit_events"]]
    for expected in (
        "po_generated",
        "po_approved",
        "po_pdf_generated",
        "po_dispatched",
        "po_supplier_acknowledged",
        "po_shipment_submitted",
        "po_marked_in_transit",
        "po_delivery_reported",
        "po_delivery_confirmed",
    ):
        assert expected in actions


def test_raise_issue_blocks_shipment_and_cancellation_revokes_token(exec_env):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    client.post(f"/api/purchase-orders/{po_id}/generate-pdf")

    captured = []
    with patch.object(
        email_service,
        "send_email",
        side_effect=lambda msg: (captured.append(msg), EmailSendResult(success=True, provider="console", status="sent", message_id="c-3"))[1],
    ):
        client.post(f"/api/purchase-orders/{po_id}/dispatch")
    raw_token = _extract_po_token_from_email(captured[0])

    # Supplier raises issue (blank reason fails validation 422)
    assert client.post(f"/api/supplier/po/{raw_token}/raise-issue", json={"reason": "no"}).status_code == 422
    issue_res = client.post(
        f"/api/supplier/po/{raw_token}/raise-issue",
        json={"reason": "Need voltage confirmation before shipping."},
    )
    assert issue_res.status_code == 200
    assert issue_res.json()["status"] == "issue_raised"

    # Shipment blocked while issue raised (409)
    ship_blocked = client.post(
        f"/api/supplier/po/{raw_token}/shipment",
        data={"shipment_reference": "SHP-X", "carrier": "DHL", "tracking_number": "12345"},
    )
    assert ship_blocked.status_code == 409

    # Buyer cancels Issued PO with mandatory reason -> Cancelled & token revoked (410)
    cancel_res = client.post(
        f"/api/purchase-orders/{po_id}/cancel",
        json={"reason": "Supplier unable to confirm voltage specification."},
    )
    assert cancel_res.status_code == 200
    assert cancel_res.json()["status"] == "Cancelled"
    assert client.get(f"/api/supplier/po/{raw_token}").status_code == 410


# ---------------------------------------------------------------------------
# Phase 6.4 Final Hardening Tests
# ---------------------------------------------------------------------------


def test_dispatch_crash_recovery_stale_sending_and_reconcile_confirm_sent(exec_env, caplog):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    client.post(f"/api/purchase-orders/{po_id}/generate-pdf")

    db = exec_env["db"]
    po_row = [r for r in db.stores[PurchaseOrder] if str(r.id) == po_id][0]
    stale_time = datetime.now(timezone.utc) - timedelta(seconds=config.PO_DISPATCH_STALE_SECONDS + 30)

    # Simulate mid-crash state: dispatch set to 'sending' before provider outcome persisted
    po_row.supplier_dispatch_status = "sending"
    provisional_dispatch = PurchaseOrderDispatch(
        id=uuid.uuid4(),
        organization_id=exec_env["org_a"],
        purchase_order_id=po_row.id,
        revision_number=po_row.revision_number,
        recipient_email="rfq-desk@vanguard.example",
        token_hash="prov-hash-crash-test-1234",
        token_expires_at=datetime.now(timezone.utc) + timedelta(days=30),
        dispatch_status="sending",
        attempt_count=1,
        last_attempt_at=stale_time,
        dispatched_by=exec_env["members"]["mgr"].user_id,
    )
    db.stores[PurchaseOrderDispatch].append(provisional_dispatch)

    attempt = PurchaseOrderDispatchAttempt(
        id=uuid.uuid4(),
        organization_id=exec_env["org_a"],
        dispatch_id=provisional_dispatch.id,
        purchase_order_id=po_row.id,
        revision_number=po_row.revision_number,
        attempt_number=1,
        recipient_email="rfq-desk@vanguard.example",
        provider="resend",
        idempotency_key=f"po-dispatch-{po_id}-rev1-att1",
        status="sending",
        attempted_by=exec_env["members"]["mgr"].user_id,
        attempted_at=stale_time,
    )
    db.stores[PurchaseOrderDispatchAttempt].append(attempt)

    with patch.object(email_service, "send_email") as send_mock:
        res = client.post(f"/api/purchase-orders/{po_id}/dispatch")
        assert res.status_code == 409
        assert "reconciliation" in res.json()["detail"].lower()
        send_mock.assert_not_called()

    assert po_row.supplier_dispatch_status == "reconciliation_required"
    assert provisional_dispatch.dispatch_status == "reconciliation_required"
    assert attempt.status == "failed"
    assert attempt.failure_category == "stale_sending_crash"

    # Reconcile confirming supplier actually received the email -> transitions cleanly to Issued & sent
    rec = client.post(
        f"/api/purchase-orders/{po_id}/dispatch/reconcile",
        json={
            "outcome": "confirm_sent",
            "provider_message_id": "re-recovered-999",
            "notes": "Verified delivery receipt in Resend dashboard.",
        },
    )
    assert rec.status_code == 200, rec.text
    rec_body = rec.json()
    assert rec_body["dispatch"]["dispatch_status"] == "sent"
    assert rec_body["purchase_order"]["status"] == "Issued"
    assert rec_body["dispatch"]["provider_message_id"] == "re-recovered-999"
    assert attempt.status == "sent"
    assert attempt.reconciled_by == exec_env["members"]["mgr"].user_id

    # Repeated reconciliation against already-reconciled dispatch/attempt is rejected (409)
    dup_rec = client.post(
        f"/api/purchase-orders/{po_id}/dispatch/reconcile",
        json={"outcome": "confirm_failed", "notes": "Duplicate reconcile attempt"},
    )
    assert dup_rec.status_code == 409


def test_dispatch_ambiguous_timeout_reconcile_failed_allows_safe_retry(exec_env, caplog):
    caplog.set_level("INFO")
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    client.post(f"/api/purchase-orders/{po_id}/generate-pdf")

    with patch.object(
        email_service,
        "send_email",
        return_value=EmailSendResult(
            success=False,
            ambiguous=True,
            provider="resend",
            status="timeout",
            error="HTTP request timed out waiting for Resend",
        ),
    ):
        res = client.post(f"/api/purchase-orders/{po_id}/dispatch")
        assert res.status_code == 200, res.text
        assert res.json()["dispatch"]["dispatch_status"] == "reconciliation_required"

    # Blind retry blocked while reconciliation_required
    blocked_retry = client.post(f"/api/purchase-orders/{po_id}/dispatch/retry")
    assert blocked_retry.status_code == 409

    # Confirm failure -> marks failed and unlocks controlled retry
    reconcile_fail = client.post(
        f"/api/purchase-orders/{po_id}/dispatch/reconcile",
        json={"outcome": "confirm_failed", "notes": "Verified Resend did not accept message."},
    )
    assert reconcile_fail.status_code == 200
    assert reconcile_fail.json()["dispatch"]["dispatch_status"] == "failed"

    captured = []
    with patch.object(
        email_service,
        "send_email",
        side_effect=lambda msg: (
            captured.append(msg),
            EmailSendResult(success=True, provider="console", status="sent", message_id="retry-ok-2"),
        )[1],
    ):
        retry_res = client.post(f"/api/purchase-orders/{po_id}/dispatch/retry")
        assert retry_res.status_code == 200
        assert retry_res.json()["dispatch"]["dispatch_status"] == "sent"
        assert retry_res.json()["latest_attempt"]["attempt_number"] == 2

    raw_token = _extract_po_token_from_email(captured[0])
    # Verify raw token is never logged or recorded in audit trail
    for rec_log in caplog.records:
        assert raw_token not in rec_log.getMessage()
    for log_row in exec_env["db"].stores[ProcurementAuditLog]:
        assert raw_token not in str(log_row.details or {})


def test_attachment_download_auth_isolation_and_legacy_po_guard(exec_env):
    po = exec_env["create_approved_po"]()
    po_id = po["id"]
    client.post(f"/api/purchase-orders/{po_id}/generate-pdf")

    captured = []
    with patch.object(
        email_service,
        "send_email",
        side_effect=lambda msg: (
            captured.append(msg),
            EmailSendResult(success=True, provider="console", status="sent", message_id="c-attach-1"),
        )[1],
    ):
        client.post(f"/api/purchase-orders/{po_id}/dispatch")
    raw_token = _extract_po_token_from_email(captured[0])

    # Acknowledge, submit shipment with supporting PDF, submit delivery report with proof image
    assert client.post(f"/api/supplier/po/{raw_token}/acknowledge", json={"supplier_reference": "ACK-9"}).status_code == 200
    shp_res = client.post(
        f"/api/supplier/po/{raw_token}/shipment",
        data={"shipment_reference": "SHP-99", "carrier": "DHL", "tracking_number": "DHL-999"},
        files={"supporting_document": ("packing_list.pdf", b"%PDF-1.4\n%packing", "application/pdf")},
    )
    assert shp_res.status_code == 201
    assert "id" not in shp_res.json()

    del_res = client.post(
        f"/api/supplier/po/{raw_token}/delivery-report",
        data={"delivery_date": datetime.now(timezone.utc).isoformat(), "received_quantity": "4"},
        files={"proof_document": ("pod.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
    )
    assert del_res.status_code == 201

    # Tenant A downloads both attachments cleanly via buyer overview IDs
    exec_env["set_actor"]("mgr")
    overview_data = client.get(f"/api/purchase-orders/{po_id}/shipment").json()
    shipment_id = overview_data["shipments"][0]["id"]
    confirmation_id = overview_data["delivery_confirmations"][0]["id"]

    dl_shp = client.get(f"/api/purchase-orders/{po_id}/shipments/{shipment_id}/document")
    assert dl_shp.status_code == 200
    assert dl_shp.headers.get("x-content-type-options") == "nosniff"
    assert dl_shp.content.startswith(b"%PDF")

    dl_pod = client.get(f"/api/purchase-orders/{po_id}/deliveries/{confirmation_id}/proof")
    assert dl_pod.status_code == 200
    assert dl_pod.content.startswith(b"\x89PNG")

    # Tenant B is strictly blocked (404)
    exec_env["set_actor"]("org_b")
    assert client.get(f"/api/purchase-orders/{po_id}/shipments/{shipment_id}/document").status_code == 404
    assert client.get(f"/api/purchase-orders/{po_id}/deliveries/{confirmation_id}/proof").status_code == 404

    # Legacy PO endpoint cannot bypass approval or link cross-tenant suppliers
    exec_env["set_actor"]("mgr")
    bad_status = client.post(
        "/api/purchase-orders/",
        json={"po_number": "PO-BYPASS-1", "supplier_id": str(exec_env["supplier"].id), "total_amount": 500, "status": "Delivered"},
    )
    assert bad_status.status_code == 409

    foreign_sup = client.post(
        "/api/purchase-orders/",
        json={"po_number": "PO-FOREIGN-1", "supplier_id": str(uuid.uuid4()), "total_amount": 500, "status": "Draft"},
    )
    assert foreign_sup.status_code == 404
