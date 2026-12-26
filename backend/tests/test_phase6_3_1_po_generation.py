"""
Comprehensive Tests for Phase 6.3.1:
Server-Side Purchase Order Eligibility, Generation, Duplicate/Concurrency Safety,
Approval Linkage, Audit Logging & Tenant Isolation.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.main import app
from app.models.approval import Approval
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ
from app.models.supplier import Supplier


client = TestClient(app)

BACKEND_DIR = Path(__file__).resolve().parents[1]
MIGRATION_002_PATH = BACKEND_DIR / "migrations" / "002_phase6_3_1_po_line_items_and_sequence.sql"
VERIFY_002_PATH = BACKEND_DIR / "migrations" / "verify_002_phase6_3_1.sql"


# ---------------------------------------------------------------------------
# In-Memory Multi-Tenant Session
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
            PurchaseRequest: [],
            Supplier: [],
            RFQ: [],
            Quotation: [],
            PurchaseOrder: [],
            Approval: [],
            ProcurementAuditLog: [],
            OrganizationMember: [],
        }
        self._uncommitted: list[tuple[type, object]] = []

    def query(self, model_cls):
        return InMemoryQuery(self.stores.get(model_cls, []))

    def add(self, obj):
        store = self.stores.setdefault(type(obj), [])
        if getattr(obj, "id", None) is None:
            obj.id = uuid.uuid4()
        if hasattr(obj, "created_at") and getattr(obj, "created_at", None) is None:
            obj.created_at = datetime.now(timezone.utc)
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


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def env_setup():
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    user_mgr = uuid.uuid4()

    def _member(org_id, role):
        m = MagicMock(spec=OrganizationMember)
        m.id = uuid.uuid4()
        m.organization_id = org_id
        m.user_id = user_mgr
        m.role = role
        return m

    db = InMemoryDB()

    pr = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="Precision CNC Milling Spindles",
        category="Tooling",
        quantity=10,
        unit="units",
        specifications={"!cooling": "water-cooled", "power": "15 kW"},
        budget=Decimal("25000.00"),
        status="evaluation",
    )
    db.stores[PurchaseRequest].append(pr)

    sup = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Apex Precision Ltd",
        email="bids@apex.example",
        status="approved",
    )
    db.stores[Supplier].append(sup)

    rfq = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr.id,
        rfq_number="RFQ-2026-0201",
        title="Precision CNC Milling Spindles",
        quantity=10,
        unit="units",
        submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
        status="published",
        created_by=user_mgr,
    )
    db.stores[RFQ].append(rfq)

    now = datetime.now(timezone.utc)
    quotation = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        supplier_id=sup.id,
        purchase_request_id=pr.id,
        rfq_id=rfq.id,
        submission_source="supplier_portal",
        total_amount=Decimal("19500.00"),
        currency="USD",
        delivery_days=10,
        warranty="24 months",
        payment_terms="Net 30",
        status="received",
        analysis_status="completed",
        analyzed_at=now - timedelta(minutes=5),
        analysis_result={
            "extraction": {
                "items": [
                    {
                        "product_name": "Precision CNC Milling Spindles",
                        "quantity": 10,
                        "unit": "units",
                        "unit_price": 1950.0,
                        "line_total": 19500.0,
                        "specifications": [{"name": "cooling", "value": "water-cooled"}],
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
            "commercial_evaluation": {
                "status": "scored",
                "weighted_score": 92.5,
            },
            "ranking": {
                "rank": 1,
                "is_recommended": True,
                "comparison_status": "competitive_evaluation",
                "eligible_for_ranking": True,
            },
        },
    )
    db.stores[Quotation].append(quotation)

    return SimpleNamespace(
        db=db,
        org_a=org_a,
        org_b=org_b,
        manager_a=_member(org_a, "procurement_manager"),
        viewer_a=_member(org_a, "viewer"),
        requester_a=_member(org_a, "requester"),
        approver_a=_member(org_a, "approver"),
        manager_b=_member(org_b, "procurement_manager"),
        pr=pr,
        sup=sup,
        rfq=rfq,
        quotation=quotation,
    )


# ---------------------------------------------------------------------------
# 1. Successful PO Generation & Retrieval
# ---------------------------------------------------------------------------

class TestPOGenerationSuccess:
    def test_successful_po_generation_with_pending_approval_and_audit(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            res = client.post(
                "/api/purchase-orders/generate",
                json={
                    "quotation_id": str(env.quotation.id),
                    "notes": "Awarded to Rank #1 supplier",
                },
            )
            assert res.status_code == 201, res.text
            data = res.json()

            assert data["po_number"].startswith("PO-")
            assert Decimal(str(data["total_amount"])) == Decimal("19500.00")
            assert data["currency"] == "USD"
            assert data["delivery_days"] == 10
            assert data["payment_terms"] == "Net 30"
            assert data["notes"] == "Awarded to Rank #1 supplier"
            assert data["approval_status"] == "pending_approval"
            assert data["supplier_dispatch_status"] == "not_sent"
            assert data["status"] == "Draft"
            assert data["supplier_id"] == str(env.sup.id)
            assert data["purchase_request_id"] == str(env.pr.id)
            assert data["rfq_id"] == str(env.rfq.id)
            assert data["quotation_id"] == str(env.quotation.id)
            assert data["supplier_name"] == "Apex Precision Ltd"
            assert data["purchase_request_title"] == "Precision CNC Milling Spindles"
            assert data["rfq_number"] == "RFQ-2026-0201"
            assert data["approval_id"] is not None
            assert len(data["line_items"]) == 1
            assert data["line_items"][0]["line_total"] == "19500.00"

            # Verify Approval record created properly
            assert len(env.db.stores[Approval]) == 1
            appr = env.db.stores[Approval][0]
            assert appr.approval_type == "purchase_order"
            assert appr.decision == "pending"
            assert appr.purchase_order_id == uuid.UUID(data["id"])
            assert appr.quotation_id == env.quotation.id
            assert appr.supplier_id == env.sup.id

            # Verify Audit Log created properly
            assert len(env.db.stores[ProcurementAuditLog]) == 1
            audit = env.db.stores[ProcurementAuditLog][0]
            assert audit.entity_type == "purchase_order"
            assert audit.action == "po_generated"
            assert audit.new_status == "pending_approval"
            assert audit.details["po_number"] == data["po_number"]
            assert audit.details["quotation_id"] == str(env.quotation.id)

            # Verify GET /api/purchase-orders/{po_id} returns PO
            res_get = client.get(f"/api/purchase-orders/{data['id']}")
            assert res_get.status_code == 200
            assert res_get.json()["po_number"] == data["po_number"]

            # Unapproved PO cannot transition to Issued/In Transit/Delivered yet
            res_ship = client.patch(
                f"/api/purchase-orders/{data['id']}/status",
                json={"status": "Issued"},
            )
            assert res_ship.status_code == 409
        finally:
            app.dependency_overrides.clear()

    def test_strict_schema_rejects_client_supplied_authoritative_fields(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            for bad_field in [
                {"total_amount": 1.00},
                {"supplier_id": str(uuid.uuid4())},
                {"organization_id": str(env.org_b)},
                {"purchase_request_id": str(uuid.uuid4())},
                {"rfq_id": str(uuid.uuid4())},
                {"currency": "EUR"},
                {"delivery_days": 1},
                {"payment_terms": "Net 90"},
                {"approval_status": "approved"},
                {"supplier_dispatch_status": "sent"},
            ]:
                res = client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id), **bad_field},
                )
                assert res.status_code == 422
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 2. Eligibility Rules Enforcement
# ---------------------------------------------------------------------------

class TestPOEligibilityValidation:
    def test_reject_unapproved_supplier(self, env_setup):
        env = env_setup
        env.sup.status = "pending"
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            res = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res.status_code == 400
            assert "approved" in res.json()["detail"].lower()
        finally:
            app.dependency_overrides.clear()

    def test_reject_ineligible_or_disqualified_quotation_even_with_ai_explanation(self, env_setup):
        env = env_setup
        # Even if Gemini explanation exists, deterministic disqualification must block PO
        env.quotation.evaluation_result = {
            "overall_status": "non_compliant",
            "is_eligible_for_ranking": False,
            "is_disqualified": True,
            "disqualification_reasons": ["Mandatory cooling spec failed"],
            "ai_explanation": {"executive_summary": "Best choice"},
        }
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            res = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res.status_code == 400
            assert "disqualified" in res.json()["detail"].lower()
        finally:
            app.dependency_overrides.clear()

    def test_reject_missing_failed_and_stale_evaluation(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            # Missing evaluation
            env.quotation.evaluation_status = "not_evaluated"
            assert (
                client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                ).status_code
                == 400
            )

            # Failed evaluation
            env.quotation.evaluation_status = "failed"
            assert (
                client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                ).status_code
                == 400
            )

            # Stale evaluation (analyzed_at > evaluated_at)
            env.quotation.evaluation_status = "evaluated"
            env.quotation.analyzed_at = datetime.now(timezone.utc) + timedelta(minutes=10)
            res_stale = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res_stale.status_code == 400
            assert "stale" in res_stale.json()["detail"].lower()
        finally:
            app.dependency_overrides.clear()

    def test_reject_incomplete_commercial_information(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            env.quotation.total_amount = None
            assert (
                client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                ).status_code
                == 400
            )

            env.quotation.total_amount = Decimal("19500.00")
            env.quotation.delivery_days = None
            assert (
                client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                ).status_code
                == 400
            )
        finally:
            app.dependency_overrides.clear()

    def test_reject_draft_or_cancelled_rfq_and_allow_closed_rfq(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            for bad_status in ("draft", "cancelled"):
                env.rfq.status = bad_status
                res = client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                )
                assert res.status_code == 400

            env.rfq.status = "closed"
            res_ok = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res_ok.status_code == 201
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 3. Duplicate & Concurrency Safety
# ---------------------------------------------------------------------------

class TestPODuplicateAndConcurrencySafety:
    def test_duplicate_po_generation_returns_409_without_duplicate_records(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            res1 = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res1.status_code == 201

            res2 = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res2.status_code == 409
            assert len(env.db.stores[PurchaseOrder]) == 1
            assert len(env.db.stores[Approval]) == 1
            assert len(env.db.stores[ProcurementAuditLog]) == 1

            # If prior PO is Cancelled, regeneration is allowed
            env.db.stores[PurchaseOrder][0].status = "Cancelled"
            res3 = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res3.status_code == 201
        finally:
            app.dependency_overrides.clear()

    def test_db_unique_constraint_conflict_returns_409_while_unrelated_db_error_returns_500(self, env_setup):
        env = env_setup
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        try:
            # Simulate concurrent DB unique constraint hit on uq_purchase_orders_active_quotation
            dup_orig = Exception('duplicate key value violates unique constraint "uq_purchase_orders_active_quotation"')
            with patch.object(
                env.db,
                "commit",
                side_effect=IntegrityError("INSERT", {}, dup_orig),
            ):
                res_dup = client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                )
                assert res_dup.status_code == 409

            # Unrelated IntegrityError must NOT be misclassified as duplicate 409
            other_orig = Exception('null value in column "organization_id" violates not-null constraint')
            with patch.object(
                env.db,
                "commit",
                side_effect=IntegrityError("INSERT", {}, other_orig),
            ):
                res_other = client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                )
                assert res_other.status_code == 500
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 4. Authorization, Tenant Isolation & Migration Checks
# ---------------------------------------------------------------------------

class TestPOAuthIsolationAndMigration:
    def test_unauthorized_and_forbidden_roles(self, env_setup):
        env = env_setup

        # Unauthenticated
        app.dependency_overrides.clear()
        assert (
            client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            ).status_code
            in (401, 403)
        )

        # Viewer, requester, approver cannot generate POs
        for role_member in (env.viewer_a, env.requester_a, env.approver_a):
            app.dependency_overrides[get_db] = lambda: env.db
            app.dependency_overrides[get_current_membership] = lambda m=role_member: m
            try:
                res = client.post(
                    "/api/purchase-orders/generate",
                    json={"quotation_id": str(env.quotation.id)},
                )
                assert res.status_code == 403
            finally:
                app.dependency_overrides.clear()

    def test_cross_organization_isolation_on_generate_and_get(self, env_setup):
        env = env_setup

        # Org B cannot generate PO from Org A's quotation
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_b
        try:
            res = client.post(
                "/api/purchase-orders/generate",
                json={"quotation_id": str(env.quotation.id)},
            )
            assert res.status_code == 404
        finally:
            app.dependency_overrides.clear()

        # Generate in Org A, then verify Org B cannot retrieve it
        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_a
        po_id = client.post(
            "/api/purchase-orders/generate",
            json={"quotation_id": str(env.quotation.id)},
        ).json()["id"]
        app.dependency_overrides.clear()

        app.dependency_overrides[get_db] = lambda: env.db
        app.dependency_overrides[get_current_membership] = lambda: env.manager_b
        try:
            assert client.get(f"/api/purchase-orders/{po_id}").status_code == 404
            assert client.get("/api/purchase-orders/").json() == []
        finally:
            app.dependency_overrides.clear()

    def test_migration_002_and_verification_sql_present(self):
        assert MIGRATION_002_PATH.exists()
        assert VERIFY_002_PATH.exists()
        sql = MIGRATION_002_PATH.read_text(encoding="utf-8")
        assert "ADD COLUMN IF NOT EXISTS line_items JSONB" in sql
        assert "CREATE SEQUENCE IF NOT EXISTS po_number_seq" in sql
        assert "uq_purchase_orders_org_po_number" in sql
        assert "uq_approvals_active_purchase_order" in sql
