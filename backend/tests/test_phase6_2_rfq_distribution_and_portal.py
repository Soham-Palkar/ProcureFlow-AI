"""
Comprehensive Tests for Phase 6.2 COMPLETE:
RFQ Publishing, Email Automation, Secure Tokens, Supplier Portal,
Reminders, Manual Closure & Existing AI Analysis Pipeline Integration.
"""

from __future__ import annotations

import io
import logging
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import fitz
import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook

from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.main import app
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier
from app.services.email_service import (
    DisabledEmailProvider,
    EmailMessage,
    EmailSendResult,
    EmailService,
    ResendEmailProvider,
    SMTPEmailProvider,
    build_rfq_invitation_email,
)
from app.services.quotation_analysis_pipeline import run_quotation_analysis
from app.services.quotation_extractor import extract_quotation
from app.services.rfq_tokens import (
    generate_raw_token,
    hash_token,
    issue_invitation_token,
    verify_token_hash,
)


client = TestClient(app)
UPLOADS_DIR = Path(__file__).resolve().parents[1] / "uploads" / "quotations"


# ---------------------------------------------------------------------------
# In-Memory Multi-Tenant DB Simulation
# ---------------------------------------------------------------------------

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
            ProcurementAuditLog: [],
        }

    def query(self, model_cls):
        return InMemoryQuery(self.stores.get(model_cls, []))

    def add(self, obj):
        store = self.stores.setdefault(type(obj), [])
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if hasattr(obj, "created_at") and getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(timezone.utc)
        if hasattr(obj, "updated_at") and getattr(obj, "updated_at", None) is None:
            obj.updated_at = datetime.now(timezone.utc)
        if obj not in store:
            store.append(obj)

    def flush(self):
        pass

    def commit(self):
        pass

    def rollback(self):
        pass

    def refresh(self, obj):
        pass

    def delete(self, obj):
        store = self.stores.get(type(obj), [])
        if obj in store:
            store.remove(obj)


# ---------------------------------------------------------------------------
# Sample Valid Document Builders
# ---------------------------------------------------------------------------

def make_valid_pdf_bytes(text: str = "Quotation Total: INR 15000. Power: 15 kW. Delivery: 10 days.") -> bytes:
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), text)
    data = doc.tobytes()
    doc.close()
    return data


def make_valid_xlsx_bytes() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Quote"
    ws.append(["Item", "Spec", "Price"])
    ws.append(["CNC Spindle", "15 kW water-cooled", "15000"])
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


@pytest.fixture
def cleanup_uploaded_files():
    created_paths: list[Path] = []
    yield created_paths
    for p in created_paths:
        if p.exists():
            p.unlink()


@pytest.fixture
def env_setup():
    org_a_id = uuid.uuid4()
    org_b_id = uuid.uuid4()
    user_mgr_id = uuid.uuid4()
    user_viewer_id = uuid.uuid4()

    db = InMemoryDB()
    org_a = Organization(id=org_a_id, name="Acme Aerospace Pvt Ltd", slug="acme-aero")
    org_b = Organization(id=org_b_id, name="Other Corp", slug="other-corp")
    db.stores[Organization].extend([org_a, org_b])

    manager_a = MagicMock(spec=OrganizationMember)
    manager_a.organization_id = org_a_id
    manager_a.user_id = user_mgr_id
    manager_a.role = "procurement_manager"

    viewer_a = MagicMock(spec=OrganizationMember)
    viewer_a.organization_id = org_a_id
    viewer_a.user_id = user_viewer_id
    viewer_a.role = "viewer"

    manager_b = MagicMock(spec=OrganizationMember)
    manager_b.organization_id = org_b_id
    manager_b.user_id = uuid.uuid4()
    manager_b.role = "procurement_manager"

    pr_a = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        title="High-Speed CNC Spindles",
        description="15 kW water-cooled milling spindles",
        category="Tooling",
        quantity=10,
        unit="units",
        specifications={"power": "15 kW", "cooling": "water-cooled"},
        budget=Decimal("999999.00"),  # Confidential internal budget!
        status="approved",
    )
    db.stores[PurchaseRequest].append(pr_a)

    sup_1 = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        name="Apex Precision Ltd",
        email="bids@apex.example",
        status="approved",
    )
    sup_2 = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        name="Metro Tools Co",
        email="sales@metro.example",
        status="approved",
    )
    db.stores[Supplier].extend([sup_1, sup_2])

    rfq = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        purchase_request_id=pr_a.id,
        rfq_number="RFQ-2026-0101",
        title="High-Speed CNC Spindles",
        description="Sanitized supplier scope only.",
        category="Tooling",
        quantity=10,
        unit="units",
        specifications={"power": "15 kW", "cooling": "water-cooled"},
        delivery_requirements="DDP Bengaluru",
        submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
        status="draft",
        created_by=user_mgr_id,
    )
    db.stores[RFQ].append(rfq)

    inv_1 = RFQInvitation(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        rfq_id=rfq.id,
        supplier_id=sup_1.id,
        supplier_email=sup_1.email,
        status="pending",
    )
    inv_2 = RFQInvitation(
        id=uuid.uuid4(),
        organization_id=org_a_id,
        rfq_id=rfq.id,
        supplier_id=sup_2.id,
        supplier_email=sup_2.email,
        status="pending",
    )
    db.stores[RFQInvitation].extend([inv_1, inv_2])

    return SimpleNamespace(
        db=db,
        org_a=org_a,
        org_b=org_b,
        manager_a=manager_a,
        viewer_a=viewer_a,
        manager_b=manager_b,
        pr_a=pr_a,
        sup_1=sup_1,
        sup_2=sup_2,
        rfq=rfq,
        inv_1=inv_1,
        inv_2=inv_2,
    )


def _track_uploaded_quotes(db: InMemoryDB, cleanup_list: list[Path]):
    base_dir = Path(__file__).resolve().parents[1]
    for q in db.stores[Quotation]:
        if q.document_path:
            cleanup_list.append(base_dir / q.document_path)


# ---------------------------------------------------------------------------
# 1. Token Security & Email Service Tests
# ---------------------------------------------------------------------------

class TestTokenAndEmailSecurity:
    def test_token_generation_hashing_and_constant_time_verification(self):
        raw = generate_raw_token()
        digest = hash_token(raw)

        assert len(raw) >= 32
        assert len(digest) == 64
        assert raw != digest
        assert verify_token_hash(raw, digest) is True
        assert verify_token_hash(raw + "x", digest) is False
        assert verify_token_hash("", digest) is False

    def test_email_service_providers_and_no_secret_or_budget_leak(self, caplog):
        # Disabled provider must explicitly report failure, never false success
        disabled = DisabledEmailProvider()
        res_dis = disabled.send(
            EmailMessage("a@b.com", "Test", "Body", "<p>Body</p>")
        )
        assert res_dis.success is False
        assert res_dis.status == "failed"

        # Invitation template includes org & deadline, omits budget/secrets
        secret_tok = "VERY_SECRET_RAW_TOKEN_12345"
        msg = build_rfq_invitation_email(
            to_email="bids@apex.example",
            supplier_name="Apex Precision Ltd",
            organization_name="Acme Aerospace Pvt Ltd",
            rfq_number="RFQ-2026-0101",
            rfq_title="High-Speed CNC Spindles",
            rfq_description="Supply 10 units",
            quantity=10,
            unit="units",
            submission_deadline=datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc),
            portal_url=f"https://app.example/supplier/rfq/{secret_tok}",
        )
        assert "Acme Aerospace Pvt Ltd" in msg.html_body
        assert "RFQ-2026-0101" in msg.text_body
        assert "2026-12-10 12:00 UTC" in msg.text_body
        assert "999999" not in msg.html_body

        # Console provider never logs the raw token
        with caplog.at_level(logging.INFO):
            from app.services.email_service import ConsoleEmailProvider
            console = ConsoleEmailProvider()
            res_con = console.send(msg)
            assert res_con.success is True
        assert secret_tok not in caplog.text

        # SMTP timeout failure handled cleanly
        with patch("app.services.email_service.smtplib.SMTP", side_effect=TimeoutError("timed out")):
            with patch("app.core.config.SMTP_HOST", "smtp.example.com"):
                smtp_res = SMTPEmailProvider().send(msg)
                assert smtp_res.success is False
                assert "timed out" in (smtp_res.error or "").lower()

        # Resend HTTP failure handled cleanly
        mock_resp = MagicMock(status_code=502, content=b"")
        with patch("app.services.email_service.httpx.post", return_value=mock_resp):
            with patch("app.core.config.RESEND_API_KEY", "re_test_key"):
                resend_res = ResendEmailProvider().send(msg)
                assert resend_res.success is False
                assert "502" in (resend_res.error or "")


# ---------------------------------------------------------------------------
# 2. Publishing, Partial Delivery Recovery, Reminders & Closure
# ---------------------------------------------------------------------------

class TestRFQPublishingRemindersClosure:
    def test_publish_rfq_partial_delivery_recovery_and_no_raw_token_leak(self, env_setup):
        env = env_setup
        captured_urls: list[str] = []

        def fake_send(msg: EmailMessage) -> EmailSendResult:
            captured_urls.append(msg.text_body)
            if msg.to_email == env.sup_1.email:
                return EmailSendResult(success=True, provider="mock", status="sent")
            return EmailSendResult(success=False, provider="mock", status="failed", error="Mailbox full")

        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            with patch("app.routes.rfqs.email_service.send_email", side_effect=fake_send):
                res = client.post(f"/api/rfqs/{env.rfq.id}/publish")
                assert res.status_code == 200, res.text
                body = res.json()

                assert body["total_invitations"] == 2
                assert body["emails_sent"] == 1
                assert body["emails_failed"] == 1
                assert body["rfq"]["status"] == "published"
                assert env.pr_a.status == "rfq_in_progress"

                invs = {i["supplier_email"]: i for i in body["rfq"]["invitations"]}
                assert invs[env.sup_1.email]["status"] == "sent"
                assert invs[env.sup_1.email]["last_email_status"] == "sent"
                assert invs[env.sup_2.email]["status"] == "delivery_failed"
                assert invs[env.sup_2.email]["last_email_error"] == "Mailbox full"

                # Raw token and token_hash never exposed in API response or audit logs
                for inv_json in body["rfq"]["invitations"]:
                    assert "token_hash" not in inv_json
                    assert "token" not in inv_json
                for audit in env.db.stores[ProcurementAuditLog]:
                    assert "raw_token" not in audit.details

                # Concurrent / duplicate publish rejected with 409
                res_dup = client.post(f"/api/rfqs/{env.rfq.id}/publish")
                assert res_dup.status_code == 409
        finally:
            app.dependency_overrides.clear()

    def test_publish_requires_future_deadline_and_approved_suppliers(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            # Unapprove sup_2 -> publish blocked
            env.sup_2.status = "pending"
            res_unapproved = client.post(f"/api/rfqs/{env.rfq.id}/publish")
            assert res_unapproved.status_code == 400
            env.sup_2.status = "approved"

            # Expired deadline -> publish blocked
            env.rfq.submission_deadline = datetime.now(timezone.utc) - timedelta(hours=1)
            res_past = client.post(f"/api/rfqs/{env.rfq.id}/publish")
            assert res_past.status_code == 400
        finally:
            app.dependency_overrides.clear()

    def test_reminder_cooldown_and_token_regeneration_invalidates_old_token(self, env_setup):
        env = env_setup
        issued_tokens: list[str] = []

        def capture_email(msg: EmailMessage) -> EmailSendResult:
            marker = "/supplier/rfq/"
            idx = msg.text_body.index(marker) + len(marker)
            tok = msg.text_body[idx:].splitlines()[0].strip()
            issued_tokens.append(tok)
            return EmailSendResult(success=True, provider="mock", status="sent")

        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            with patch("app.routes.rfqs.email_service.send_email", side_effect=capture_email):
                # Publish first
                assert client.post(f"/api/rfqs/{env.rfq.id}/publish").status_code == 200
                first_token_for_inv1 = issued_tokens[0]

                # Immediate reminder hits 429 cooldown if already reminded recently,
                # so simulate first reminder works (last_reminded_at is None on publish)
                res_rem = client.post(
                    f"/api/rfqs/{env.rfq.id}/invitations/{env.inv_1.id}/remind"
                )
                assert res_rem.status_code == 200, res_rem.text
                rem_data = res_rem.json()
                assert rem_data["email_sent"] is True
                assert rem_data["invitation"]["reminder_count"] == 1
                regenerated_token_for_inv1 = issued_tokens[-1]
                assert regenerated_token_for_inv1 != first_token_for_inv1

                # Immediate second reminder hits 429 cooldown
                res_cooldown = client.post(
                    f"/api/rfqs/{env.rfq.id}/invitations/{env.inv_1.id}/remind"
                )
                assert res_cooldown.status_code == 429

            # Old token is now invalidated (404), while new token works (200)
            app.dependency_overrides.clear()
            app.dependency_overrides[get_db] = lambda: env.db
            assert client.get(f"/api/rfq-portal/{first_token_for_inv1}").status_code == 404
            assert client.get(f"/api/rfq-portal/{regenerated_token_for_inv1}").status_code == 200
        finally:
            app.dependency_overrides.clear()

    def test_manual_close_rfq_prevents_submissions_and_reminders(self, env_setup, cleanup_uploaded_files):
        env = env_setup
        raw_tok = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.inv_1.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            res_close = client.post(
                f"/api/rfqs/{env.rfq.id}/close",
                json={"reason": "Budget scope changed"},
            )
            assert res_close.status_code == 200
            assert res_close.json()["status"] == "closed"
            assert env.rfq.closed_at is not None
            assert env.inv_1.status == "expired"

            # Reminder rejected after close
            res_rem = client.post(f"/api/rfqs/{env.rfq.id}/invitations/{env.inv_1.id}/remind")
            assert res_rem.status_code == 409

            # Portal GET & submit rejected with 410 Gone
            assert client.get(f"/api/rfq-portal/{raw_tok}").status_code == 410
            res_sub = client.post(
                f"/api/rfq-portal/{raw_tok}/submit",
                data={"total_amount": "15000", "currency": "INR", "delivery_days": "10"},
                files={"file": ("quote.pdf", make_valid_pdf_bytes(), "application/pdf")},
            )
            assert res_sub.status_code == 410
        finally:
            _track_uploaded_quotes(env.db, cleanup_uploaded_files)
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 3. Public Supplier Portal, Sanitization, Validation & Submission Tests
# ---------------------------------------------------------------------------

class TestPublicSupplierPortal:
    def test_portal_sanitization_and_viewed_tracking(self, env_setup):
        env = env_setup
        tok_1 = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        tok_2 = issue_invitation_token(env.inv_2, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.inv_1.status = "sent"
        env.inv_2.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            # No JWT needed!
            res = client.get(f"/api/rfq-portal/{tok_1}")
            assert res.status_code == 200, res.text
            data = res.json()

            assert data["rfq_number"] == "RFQ-2026-0101"
            assert data["organization_name"] == "Acme Aerospace Pvt Ltd"
            assert data["supplier_name"] == "Apex Precision Ltd"
            assert data["invitation_status"] == "viewed"
            assert env.inv_1.last_viewed_at is not None

            # Sanitization: zero internal IDs, zero budget, zero other suppliers
            serialized = res.text
            assert str(env.org_a.id) not in serialized
            assert str(env.pr_a.id) not in serialized
            assert str(env.sup_1.id) not in serialized
            assert str(env.sup_2.id) not in serialized
            assert "Metro Tools Co" not in serialized
            assert "999999" not in serialized
            assert "token_hash" not in serialized

            # Cross-invitation isolation: tok_2 only opens sup_2
            res2 = client.get(f"/api/rfq-portal/{tok_2}")
            assert res2.status_code == 200
            assert res2.json()["supplier_name"] == "Metro Tools Co"

            # Invalid token -> 404
            assert client.get("/api/rfq-portal/invalid-short").status_code == 404
            assert client.get(f"/api/rfq-portal/{generate_raw_token()}").status_code == 404
        finally:
            app.dependency_overrides.clear()

    def test_expired_token_returns_410_and_marks_expired(self, env_setup):
        env = env_setup
        tok = issue_invitation_token(env.inv_1, datetime.now(timezone.utc) + timedelta(days=2))
        env.rfq.status = "published"
        env.inv_1.status = "sent"
        # Move deadline to past
        env.rfq.submission_deadline = datetime.now(timezone.utc) - timedelta(minutes=5)

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            res = client.get(f"/api/rfq-portal/{tok}")
            assert res.status_code == 410
            assert env.rfq.status == "expired"
            assert env.inv_1.status == "expired"
        finally:
            app.dependency_overrides.clear()

    def test_successful_portal_submission_duplicate_block_and_ai_pipeline(
        self, env_setup, cleanup_uploaded_files
    ):
        env = env_setup
        tok = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.pr_a.status = "rfq_in_progress"
        env.inv_1.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            with patch("app.routes.rfq_portal.process_portal_quotation_analysis") as bg_mock:
                res = client.post(
                    f"/api/rfq-portal/{tok}/submit",
                    data={
                        "total_amount": "15250.50",
                        "currency": "usd",
                        "delivery_days": "12",
                        "warranty": "24 months",
                        "payment_terms": "Net 30",
                        "supplier_notes": "Valid for 30 days",
                        # Attempted spoofing should be ignored completely
                        "supplier_id": str(env.sup_2.id),
                        "organization_id": str(env.org_b.id),
                    },
                    files={"file": ("offer.pdf", make_valid_pdf_bytes(), "application/pdf")},
                )
                assert res.status_code == 201, res.text
                body = res.json()
                assert body["rfq_number"] == "RFQ-2026-0101"
                assert body["invitation_status"] == "submitted"
                assert "document_path" not in res.text
                assert str(env.org_a.id) not in res.text

                assert len(env.db.stores[Quotation]) == 1
                q = env.db.stores[Quotation][0]
                assert q.rfq_id == env.rfq.id
                assert q.rfq_invitation_id == env.inv_1.id
                assert q.supplier_id == env.sup_1.id
                assert q.organization_id == env.org_a.id
                assert q.purchase_request_id == env.pr_a.id
                assert q.submission_source == "supplier_portal"
                assert q.currency == "USD"
                assert q.total_amount == Decimal("15250.50")
                assert env.inv_1.status == "submitted"
                assert env.pr_a.status == "evaluation"
                assert bg_mock.called

                # Verify shared analysis pipeline processes the saved document without overwriting portal amount
                with patch(
                    "app.services.quotation_analysis_pipeline.analyze_quotation",
                    return_value={
                        "model": "gemini-2.5-flash",
                        "data": {
                            "supplier_name": "Apex Precision Ltd",
                            "quotation_number": "Q-1",
                            "total_amount": 99999.0,  # Must NOT overwrite explicit portal amount!
                            "currency": "INR",
                            "delivery_days": 99,
                            "warranty": None,
                            "payment_terms": None,
                            "validity_days": 30,
                            "items": [
                                {
                                    "product_name": "High-Speed CNC Spindles",
                                    "quantity": 10,
                                    "unit": "units",
                                    "unit_price": 1525.05,
                                    "line_total": 15250.50,
                                    "specifications": [
                                        {"name": "power", "value": "15 kW"},
                                        {"name": "cooling", "value": "water-cooled"},
                                    ],
                                }
                            ],
                            "exclusions": [],
                            "additional_notes": "",
                        },
                    },
                ):
                    run_quotation_analysis(
                        env.db,
                        q,
                        env.pr_a,
                        preserve_existing_commercials=True,
                    )
                    assert q.analysis_status == "completed"
                    assert q.total_amount == Decimal("15250.50")
                    assert q.currency == "USD"
                    assert q.analysis_result["summary"]["matched"] == 2

                # Duplicate submission rejected -> 409 Conflict
                res_dup = client.post(
                    f"/api/rfq-portal/{tok}/submit",
                    data={"total_amount": "14000", "currency": "USD", "delivery_days": "10"},
                    files={"file": ("offer2.pdf", make_valid_pdf_bytes(), "application/pdf")},
                )
                assert res_dup.status_code == 409
        finally:
            _track_uploaded_quotes(env.db, cleanup_uploaded_files)
            app.dependency_overrides.clear()

    def test_submission_rejects_invalid_fields_and_bad_or_oversized_files(
        self, env_setup, cleanup_uploaded_files
    ):
        env = env_setup
        tok = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.pr_a.status = "rfq_in_progress"
        env.inv_1.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            # Negative amount -> 422
            res_neg = client.post(
                f"/api/rfq-portal/{tok}/submit",
                data={"total_amount": "-100", "currency": "INR", "delivery_days": "5"},
                files={"file": ("q.pdf", make_valid_pdf_bytes(), "application/pdf")},
            )
            assert res_neg.status_code == 422

            # Bad currency -> 422
            res_curr = client.post(
                f"/api/rfq-portal/{tok}/submit",
                data={"total_amount": "1000", "currency": "INVALID$", "delivery_days": "5"},
                files={"file": ("q.pdf", make_valid_pdf_bytes(), "application/pdf")},
            )
            assert res_curr.status_code == 422

            # Spoofed PDF bytes (plain text pretending to be .pdf) -> 400
            res_spoof = client.post(
                f"/api/rfq-portal/{tok}/submit",
                data={"total_amount": "1000", "currency": "INR", "delivery_days": "5"},
                files={"file": ("fake.pdf", b"not a real pdf file", "application/pdf")},
            )
            assert res_spoof.status_code == 400

            # Unsupported extension -> 400
            res_ext = client.post(
                f"/api/rfq-portal/{tok}/submit",
                data={"total_amount": "1000", "currency": "INR", "delivery_days": "5"},
                files={"file": ("script.exe", b"MZ...", "application/octet-stream")},
            )
            assert res_ext.status_code == 400

            # Oversized file (> 10 MB) -> 400
            big_bytes = b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024 + 50))
            res_big = client.post(
                f"/api/rfq-portal/{tok}/submit",
                data={"total_amount": "1000", "currency": "INR", "delivery_days": "5"},
                files={"file": ("huge.pdf", big_bytes, "application/pdf")},
            )
            assert res_big.status_code == 400

            # Valid XLSX submission succeeds
            with patch("app.routes.rfq_portal.process_portal_quotation_analysis"):
                res_xlsx = client.post(
                    f"/api/rfq-portal/{tok}/submit",
                    data={"total_amount": "15000", "currency": "INR", "delivery_days": "7"},
                    files={
                        "file": (
                            "offer.xlsx",
                            make_valid_xlsx_bytes(),
                            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        )
                    },
                )
                assert res_xlsx.status_code == 201
        finally:
            _track_uploaded_quotes(env.db, cleanup_uploaded_files)
            app.dependency_overrides.clear()

    def test_ai_failure_preserves_submission_with_retryable_failed_state(
        self, env_setup, cleanup_uploaded_files
    ):
        env = env_setup
        tok = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.pr_a.status = "rfq_in_progress"
        env.inv_1.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            with patch("app.routes.rfq_portal.process_portal_quotation_analysis"):
                res = client.post(
                    f"/api/rfq-portal/{tok}/submit",
                    data={"total_amount": "18000", "currency": "INR", "delivery_days": "14"},
                    files={"file": ("offer.pdf", make_valid_pdf_bytes(), "application/pdf")},
                )
                assert res.status_code == 201

            q = env.db.stores[Quotation][0]
            with patch(
                "app.services.quotation_analysis_pipeline.analyze_quotation",
                side_effect=RuntimeError("Gemini 503 unavailable"),
            ):
                with pytest.raises(RuntimeError):
                    run_quotation_analysis(env.db, q, env.pr_a, preserve_existing_commercials=True)

            # Submission & document preserved; analysis_status is retryable 'failed'
            assert q.total_amount == Decimal("18000")
            assert q.document_path is not None
            assert q.analysis_status == "failed"
            assert "Gemini 503" in (q.analysis_error or "")
        finally:
            _track_uploaded_quotes(env.db, cleanup_uploaded_files)
            app.dependency_overrides.clear()

    def test_supplier_decline_workflow_and_blocks_subsequent_submit(self, env_setup):
        env = env_setup
        tok = issue_invitation_token(env.inv_1, env.rfq.submission_deadline)
        env.rfq.status = "published"
        env.pr_a.status = "rfq_in_progress"
        env.inv_1.status = "sent"

        app.dependency_overrides[get_db] = lambda: env.db
        try:
            res = client.post(
                f"/api/rfq-portal/{tok}/decline",
                json={"reason": "Factory maintenance shutdown"},
            )
            assert res.status_code == 200
            assert res.json()["invitation_status"] == "declined"
            assert env.inv_1.declined_at is not None
            assert env.inv_1.decline_reason == "Factory maintenance shutdown"

            # Second decline or submit blocked -> 409
            assert client.post(f"/api/rfq-portal/{tok}/decline", json={}).status_code == 409
            assert (
                client.post(
                    f"/api/rfq-portal/{tok}/submit",
                    data={"total_amount": "1000", "currency": "INR", "delivery_days": "5"},
                    files={"file": ("q.pdf", make_valid_pdf_bytes(), "application/pdf")},
                ).status_code
                == 409
            )
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 4. Internal Lifecycle RBAC & Tenant Isolation Tests
# ---------------------------------------------------------------------------

class TestPhase62RbacAndIsolation:
    def test_viewer_forbidden_and_cross_org_blocked_on_publish_remind_close(self, env_setup):
        env = env_setup

        # Viewer cannot publish, remind, or close
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.viewer_a
        try:
            assert client.post(f"/api/rfqs/{env.rfq.id}/publish").status_code == 403
            assert client.post(f"/api/rfqs/{env.rfq.id}/invitations/{env.inv_1.id}/remind").status_code == 403
            assert client.post(f"/api/rfqs/{env.rfq.id}/close").status_code == 403
        finally:
            app.dependency_overrides.clear()

        # Org B manager cannot publish, remind, or close Org A's RFQ
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_b
        try:
            assert client.post(f"/api/rfqs/{env.rfq.id}/publish").status_code == 404
            assert client.post(f"/api/rfqs/{env.rfq.id}/invitations/{env.inv_1.id}/remind").status_code == 404
            assert client.post(f"/api/rfqs/{env.rfq.id}/close").status_code == 404
        finally:
            app.dependency_overrides.clear()

    def test_unauthenticated_blocked_on_lifecycle_endpoints(self, env_setup):
        app.dependency_overrides.clear()
        assert client.post(f"/api/rfqs/{env_setup.rfq.id}/publish").status_code in (401, 403)
        assert client.post(f"/api/rfqs/{env_setup.rfq.id}/close").status_code in (401, 403)
