"""
Comprehensive Tests for:
- Stage A: FastAPI CORS preflight, authenticated GET, error 500 CORS headers, and disallowed origins.
- Stage B: Phase 7 Procurement Intelligence & Operational Insights analytics, multi-tenancy,
  multi-currency Decimal math, supplier scoring/exclusions, cycle times, bottlenecks, and CSV safety.
"""

from __future__ import annotations

import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.main import allowed_origins, app
from app.models.approval import Approval
from app.models.organization import Organization
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_order import PurchaseOrder
from app.models.purchase_order_execution import (
    PurchaseOrderAcknowledgement,
    PurchaseOrderDeliveryConfirmation,
    PurchaseOrderDispatch,
    PurchaseOrderShipment,
)
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier


client = TestClient(app, raise_server_exceptions=False)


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

    def count(self) -> int:
        return len(self._rows)

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self) -> list:
        return list(self._rows)


class InMemoryDB:
    def __init__(self):
        self.stores: dict[type, list] = defaultdict(list)

    def query(self, model):
        return InMemoryQuery(self.stores[model])

    def add(self, obj):
        self.stores[type(obj)].append(obj)

    def commit(self):
        pass

    def refresh(self, obj):
        pass


@pytest.fixture
def analytics_env():
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()
    uid_mgr = uuid.uuid4()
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
        "mgr": _member(org_a, uid_mgr, "procurement_manager"),
        "viewer": _member(org_a, uid_viewer, "viewer"),
        "org_b": _member(org_b, uid_org_b, "owner"),
    }

    db = InMemoryDB()
    db.stores[Organization].append(Organization(id=org_a, name="Org A Corp", slug="org-a"))
    db.stores[Organization].append(Organization(id=org_b, name="Org B Corp", slug="org-b"))

    state = {"current": members["mgr"], "db": db}
    app.dependency_overrides[get_current_membership] = lambda: state["current"]
    app.dependency_overrides[get_db] = lambda: (yield state["db"])

    yield {
        "db": db,
        "org_a": org_a,
        "org_b": org_b,
        "members": members,
        "set_actor": lambda k: state.__setitem__("current", members[k]),
        "set_db": lambda d: state.__setitem__("db", d),
    }

    app.dependency_overrides.clear()


def _seed_analytics_dataset(db: InMemoryDB, org_a: uuid.UUID, org_b: uuid.UUID):
    now = datetime.now(timezone.utc)

    # Suppliers (including formula-injection name to verify CSV sanitization)
    sup_reliable = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Alpha Robotics Ltd",
        status="approved",
    )
    sup_risky = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="=HYPERLINK(\"http://bad.example\",\"Risky Supply\")",
        status="approved",
    )
    sup_nodata = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Dormant Vendor Inc",
        status="approved",
    )
    sup_other_tenant = Supplier(
        id=uuid.uuid4(),
        organization_id=org_b,
        name="Secret Org B Supplier",
        status="approved",
    )
    db.stores[Supplier].extend([sup_reliable, sup_risky, sup_nodata, sup_other_tenant])

    # Purchase Requests
    pr1 = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="CNC Milling Heads",
        category="Manufacturing",
        quantity=2,
        unit="units",
        status="evaluation",
        created_at=now - timedelta(days=20),
    )
    pr2 = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="Cloud Firewall Hardware",
        category="IT Infrastructure",
        quantity=3,
        unit="units",
        status="draft",
        created_at=now - timedelta(days=10),
    )
    pr_other = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_b,
        title="Org B Private Request",
        category="Secret",
        quantity=1,
        unit="unit",
        status="evaluation",
        created_at=now - timedelta(days=5),
    )
    db.stores[PurchaseRequest].extend([pr1, pr2, pr_other])

    # RFQs: rfq1 competitive (2 bids), rfq2 single-bid, rfq3 past deadline 0 bids (bottleneck)
    rfq1 = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr1.id,
        rfq_number="RFQ-2026-101",
        title="CNC Milling Heads RFQ",
        quantity=2,
        unit="units",
        status="closed",
        submission_deadline=now - timedelta(days=14),
        created_at=now - timedelta(days=19),
        published_at=now - timedelta(days=18),
    )
    rfq2 = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr2.id,
        rfq_number="RFQ-2026-102",
        title="Firewall Single-Bid RFQ",
        quantity=3,
        unit="units",
        status="closed",
        submission_deadline=now - timedelta(days=7),
        created_at=now - timedelta(days=9),
        published_at=now - timedelta(days=8),
    )
    rfq3_stalled = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr2.id,
        rfq_number="RFQ-2026-103",
        title="Overdue Zero-Response RFQ",
        quantity=1,
        unit="unit",
        status="published",
        submission_deadline=now - timedelta(days=2),
        created_at=now - timedelta(days=6),
        published_at=now - timedelta(days=5),
    )
    db.stores[RFQ].extend([rfq1, rfq2, rfq3_stalled])

    # Quotations on RFQ1: 2 eligible (1000.00 vs 1500.00 => 50% spread, competitive) + 1 disq; RFQ2 single-bid
    q1 = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr1.id,
        supplier_id=sup_reliable.id,
        rfq_id=rfq1.id,
        total_amount=Decimal("1000.00"),
        currency="USD",
        evaluation_status="evaluated",
        evaluation_result={"is_eligible_for_ranking": True, "is_disqualified": False},
        created_at=now - timedelta(days=16),
    )
    q1_comp = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr1.id,
        supplier_id=sup_nodata.id,
        rfq_id=rfq1.id,
        total_amount=Decimal("1500.00"),
        currency="USD",
        evaluation_status="evaluated",
        evaluation_result={"is_eligible_for_ranking": True, "is_disqualified": False},
        created_at=now - timedelta(days=15, hours=12),
    )
    q2 = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr1.id,
        supplier_id=sup_risky.id,
        rfq_id=rfq1.id,
        total_amount=Decimal("1800.00"),
        currency="USD",
        evaluation_status="evaluated",
        evaluation_result={"is_eligible_for_ranking": False, "is_disqualified": True},
        created_at=now - timedelta(days=15),
    )
    q3_single = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr2.id,
        supplier_id=sup_risky.id,
        rfq_id=rfq2.id,
        total_amount=Decimal("85000.00"),
        currency="INR",
        evaluation_status="evaluated",
        evaluation_result={"is_eligible_for_ranking": True, "is_disqualified": False},
        created_at=now - timedelta(days=8),
    )
    db.stores[Quotation].extend([q1, q1_comp, q2, q3_single])

    # Purchase Orders:
    # 1. PO-USD-DELIV (Alpha Robotics, USD 1000.00, Delivered on time)
    po_usd = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_a,
        po_number="PO-2026-0001",
        purchase_request_id=pr1.id,
        rfq_id=rfq1.id,
        quotation_id=q1.id,
        supplier_id=sup_reliable.id,
        total_amount=Decimal("1000.00"),
        currency="USD",
        delivery_days=10,
        status="Delivered",
        approval_status="approved",
        supplier_dispatch_status="sent",
        created_at=now - timedelta(days=15),
        approved_at=now - timedelta(days=14),
        sent_to_supplier_at=now - timedelta(days=13),
        acknowledged_at=now - timedelta(days=12, hours=12),
        delivered_at=now - timedelta(days=5),
    )
    # 2. PO-INR-DELAYED (Risky Supply, INR 85000.00, In Transit, ETA missed by 3 days -> delayed!)
    po_inr_delayed = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_a,
        po_number="PO-2026-0002",
        purchase_request_id=pr2.id,
        rfq_id=rfq2.id,
        quotation_id=q3_single.id,
        supplier_id=sup_risky.id,
        total_amount=Decimal("85000.00"),
        currency="INR",
        delivery_days=4,
        status="In Transit",
        approval_status="approved",
        supplier_dispatch_status="sent",
        acknowledgement_status="issue_raised",
        created_at=now - timedelta(days=10),
        approved_at=now - timedelta(days=9),
        sent_to_supplier_at=now - timedelta(days=8),
        acknowledged_at=now - timedelta(days=7),
    )
    # 3. PO-USD-CANCELLED (excluded from committed spend!)
    po_cancelled = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_a,
        po_number="PO-2026-0003",
        purchase_request_id=pr1.id,
        supplier_id=sup_reliable.id,
        total_amount=Decimal("99999.00"),
        currency="USD",
        status="Cancelled",
        approval_status="approved",
        supplier_dispatch_status="not_sent",
        created_at=now - timedelta(days=12),
        cancelled_at=now - timedelta(days=11),
    )
    # 4. PO-PENDING-APPROVAL (stale pending approval > 3 days -> bottleneck!)
    po_pending = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_a,
        po_number="PO-2026-0004",
        purchase_request_id=pr1.id,
        supplier_id=sup_reliable.id,
        total_amount=Decimal("550.00"),
        currency="USD",
        status="Draft",
        approval_status="pending_approval",
        supplier_dispatch_status="not_sent",
        created_at=now - timedelta(days=5),
    )
    # 5. PO-NO-SHIPMENT (Issued > 5 days without shipment -> bottleneck!)
    po_no_ship = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_a,
        po_number="PO-2026-0005",
        purchase_request_id=pr1.id,
        supplier_id=sup_reliable.id,
        total_amount=Decimal("250.00"),
        currency="USD",
        status="Issued",
        approval_status="approved",
        supplier_dispatch_status="sent",
        acknowledgement_status="pending",
        created_at=now - timedelta(days=7),
        approved_at=now - timedelta(days=6),
        sent_to_supplier_at=now - timedelta(days=6),
    )
    # 6. Org B PO (must NEVER leak into Org A analytics)
    po_org_b = PurchaseOrder(
        id=uuid.uuid4(),
        organization_id=org_b,
        po_number="PO-ORGB-9999",
        purchase_request_id=pr_other.id,
        supplier_id=sup_other_tenant.id,
        total_amount=Decimal("777777.00"),
        currency="EUR",
        status="Delivered",
        approval_status="approved",
        created_at=now - timedelta(days=2),
        delivered_at=now - timedelta(days=1),
    )
    db.stores[PurchaseOrder].extend([po_usd, po_inr_delayed, po_cancelled, po_pending, po_no_ship, po_org_b])

    # Dispatches, Acks, Shipments, Delivery Confirmation
    db.stores[PurchaseOrderDispatch].append(
        PurchaseOrderDispatch(
            id=uuid.uuid4(),
            organization_id=org_a,
            purchase_order_id=po_usd.id,
            recipient_email="alpha@example.com",
            token_hash="h1",
            token_expires_at=now + timedelta(days=10),
            dispatch_status="sent",
            sent_at=now - timedelta(days=13),
        )
    )
    db.stores[PurchaseOrderDispatch].append(
        PurchaseOrderDispatch(
            id=uuid.uuid4(),
            organization_id=org_a,
            purchase_order_id=po_inr_delayed.id,
            recipient_email="risky@example.com",
            token_hash="h2",
            token_expires_at=now + timedelta(days=10),
            dispatch_status="sent",
            sent_at=now - timedelta(days=8),
        )
    )
    db.stores[PurchaseOrderAcknowledgement].extend(
        [
            PurchaseOrderAcknowledgement(
                id=uuid.uuid4(),
                organization_id=org_a,
                purchase_order_id=po_usd.id,
                supplier_id=sup_reliable.id,
                status="acknowledged",
                acknowledged_at=now - timedelta(days=12, hours=12),
            ),
            PurchaseOrderAcknowledgement(
                id=uuid.uuid4(),
                organization_id=org_a,
                purchase_order_id=po_inr_delayed.id,
                supplier_id=sup_risky.id,
                status="issue_raised",
                reason="Supply delay at port",
                acknowledged_at=now - timedelta(days=7),
            ),
        ]
    )
    db.stores[PurchaseOrderShipment].extend(
        [
            PurchaseOrderShipment(
                id=uuid.uuid4(),
                organization_id=org_a,
                purchase_order_id=po_usd.id,
                shipment_reference="SHP-1",
                carrier="DHL",
                tracking_number="T1",
                status="delivered",
                estimated_delivery_date=now - timedelta(days=3),
                dispatched_at=now - timedelta(days=10),
            ),
            PurchaseOrderShipment(
                id=uuid.uuid4(),
                organization_id=org_a,
                purchase_order_id=po_inr_delayed.id,
                shipment_reference="SHP-2",
                carrier="FedEx",
                tracking_number="T2",
                status="in_transit",
                estimated_delivery_date=now - timedelta(days=2),
                dispatched_at=now - timedelta(days=6),
            ),
        ]
    )
    db.stores[PurchaseOrderDeliveryConfirmation].append(
        PurchaseOrderDeliveryConfirmation(
            id=uuid.uuid4(),
            organization_id=org_a,
            purchase_order_id=po_usd.id,
            source="buyer_confirmation",
            delivery_date=now - timedelta(days=5),
            confirmed_at=now - timedelta(days=5),
        )
    )
    db.stores[Approval].append(
        Approval(
            id=uuid.uuid4(),
            organization_id=org_a,
            approval_type="purchase_order",
            purchase_order_id=po_pending.id,
            decision="pending",
            created_at=now - timedelta(days=5),
        )
    )


# ---------------------------------------------------------------------------
# Stage A — CORS Verification Tests
# ---------------------------------------------------------------------------


def test_cors_allows_localhost_3000_preflight_and_authenticated_requests(analytics_env):
    assert "*" not in allowed_origins

    # Preflight OPTIONS /api/quotations/
    opt_q = client.options(
        "/api/quotations/",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,content-type,x-organization-id",
        },
    )
    assert opt_q.status_code == 200
    assert opt_q.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert opt_q.headers.get("access-control-allow-credentials") == "true"

    # Preflight OPTIONS /api/purchase-orders/
    opt_po = client.options(
        "/api/purchase-orders/",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "authorization,x-organization-id",
        },
    )
    assert opt_po.status_code == 200
    assert opt_po.headers.get("access-control-allow-origin") == "http://localhost:3000"

    # Authenticated GETs
    get_q = client.get("/api/quotations/", headers={"Origin": "http://localhost:3000"})
    assert get_q.status_code == 200
    assert get_q.headers.get("access-control-allow-origin") == "http://localhost:3000"

    get_po = client.get("/api/purchase-orders/", headers={"Origin": "http://localhost:3000"})
    assert get_po.status_code == 200
    assert get_po.headers.get("access-control-allow-origin") == "http://localhost:3000"


def test_cors_blocks_disallowed_origin_and_preserves_headers_on_500(analytics_env):
    disallowed = client.get("/api/purchase-orders/", headers={"Origin": "https://evil.example"})
    assert disallowed.status_code == 200
    assert "access-control-allow-origin" not in disallowed.headers

    class BrokenDB:
        def query(self, *args, **kwargs):
            raise OperationalError("SELECT 1", {}, Exception("simulated schema mismatch"))

    analytics_env["set_db"](BrokenDB())
    err_res = client.get("/api/quotations/", headers={"Origin": "http://localhost:3000"})
    assert err_res.status_code == 500
    assert err_res.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert "detail" in err_res.json()


# ---------------------------------------------------------------------------
# Stage B — Phase 7 Procurement Intelligence Tests
# ---------------------------------------------------------------------------


def test_analytics_empty_dataset_handled_cleanly(analytics_env):
    res = client.get("/api/analytics/overview?preset=90d")
    assert res.status_code == 200
    body = res.json()
    assert body["has_data"] is False
    assert body["spend_by_currency"] == []
    assert body["total_purchase_orders"]["current_value"] == 0

    for ep in ("/api/analytics/spend", "/api/analytics/suppliers", "/api/analytics/quotations", "/api/analytics/cycle-times", "/api/analytics/bottlenecks", "/api/analytics/reports"):
        assert client.get(ep).status_code == 200


def test_overview_spend_multicurrency_and_tenant_isolation(analytics_env):
    _seed_analytics_dataset(analytics_env["db"], analytics_env["org_a"], analytics_env["org_b"])

    ov = client.get("/api/analytics/overview?preset=30d").json()
    assert ov["has_data"] is True

    # EUR from Org B must never appear; Cancelled PO-0003 (99999.00) & Draft PO-0004 excluded from spend
    currencies = {c["currency"]: Decimal(str(c["total_spend"])) for c in ov["spend_by_currency"]}
    assert set(currencies.keys()) == {"INR", "USD"}
    assert currencies["INR"] == Decimal("85000.00")
    assert currencies["USD"] == Decimal("1250.00")  # PO-0001 (1000) + PO-0005 (250)

    # Prior baseline was 0 -> percentage_change must be None (no fake 100%)
    usd_summary = [c for c in ov["spend_by_currency"] if c["currency"] == "USD"][0]
    assert usd_summary["percentage_change"] is None

    assert ov["delivered_purchase_orders"]["current_value"] == 1
    assert ov["delayed_purchase_orders"]["current_value"] == 1

    # Org B tenant only sees EUR 777777.00
    analytics_env["set_actor"]("org_b")
    ov_b = client.get("/api/analytics/overview?preset=30d").json()
    assert [c["currency"] for c in ov_b["spend_by_currency"]] == ["EUR"]
    assert Decimal(str(ov_b["spend_by_currency"][0]["total_spend"])) == Decimal("777777.00")


def test_spend_filters_and_invalid_date_windows(analytics_env):
    _seed_analytics_dataset(analytics_env["db"], analytics_env["org_a"], analytics_env["org_b"])

    bad_range = client.get(
        "/api/analytics/spend?preset=custom&start_date=2026-06-10T00:00:00Z&end_date=2026-06-01T00:00:00Z"
    )
    assert bad_range.status_code == 422

    assert client.get("/api/analytics/spend?preset=invalid").status_code == 422
    assert client.get("/api/analytics/spend?currency=BAD1").status_code == 422

    usd_only = client.get("/api/analytics/spend?preset=90d&currency=USD").json()
    assert usd_only["total_records"] == 2
    assert all(r["currency"] == "USD" for r in usd_only["records"])


def test_supplier_performance_exclusions_and_scoring(analytics_env):
    _seed_analytics_dataset(analytics_env["db"], analytics_env["org_a"], analytics_env["org_b"])

    perf = client.get("/api/analytics/suppliers?preset=90d").json()
    by_name = {s["supplier_name"]: s for s in perf["suppliers"]}

    # Org B supplier never included
    assert "Secret Org B Supplier" not in by_name

    # Alpha Robotics: 1 delivered on-time, 0 issues -> 100% on-time, composite > 90
    alpha = by_name["Alpha Robotics Ltd"]
    assert alpha["on_time_delivery_rate"] == "100.0" or float(alpha["on_time_delivery_rate"]) == 100.0
    assert float(alpha["composite_score"]) >= 90.0
    assert alpha["performance_tier"] == "Reliable"

    # Dormant Vendor: 0 delivered/dispatched -> Insufficient Data (NOT 0%)
    dormant = by_name["Dormant Vendor Inc"]
    assert dormant["on_time_delivery_rate"] is None
    assert dormant["composite_score"] is None
    assert dormant["performance_tier"] == "Insufficient Data"


def test_quotations_cycle_times_and_bottlenecks_and_csv_sanitization(analytics_env):
    _seed_analytics_dataset(analytics_env["db"], analytics_env["org_a"], analytics_env["org_b"])

    qi = client.get("/api/analytics/quotations?preset=90d").json()
    assert qi["total_quotations_received"] == 4
    assert qi["single_bid_events_count"] == 1
    assert qi["competitive_events_count"] == 1
    assert qi["disqualified_quotations_count"] == 1
    assert qi["rfqs_with_no_responses"] == 1
    assert float(qi["average_price_variance_percent"]) == pytest.approx(50.0, rel=1e-2)

    ct = client.get("/api/analytics/cycle-times?preset=90d").json()
    metrics_by_key = {m["key"]: m for m in ct["metrics"]}
    assert metrics_by_key["po_approval_days"]["sample_size"] >= 3
    assert metrics_by_key["dispatch_to_ack_days"]["sample_size"] >= 1
    assert metrics_by_key["dispatch_to_delivery_days"]["sample_size"] == 1
    assert len(ct["longest_active_processes"]) >= 1

    bn = client.get("/api/analytics/bottlenecks").json()
    cats = {item["category"] for item in bn["items"]}
    assert "po_awaiting_approval" in cats
    assert "unresolved_supplier_issue" in cats
    assert "overdue_delivery" in cats
    assert "rfq_no_responses" in cats
    assert "awaiting_acknowledgement" in cats

    # Viewer cannot export CSV (403)
    analytics_env["set_actor"]("viewer")
    assert client.get("/api/analytics/export/supplier_performance").status_code == 403

    # Manager exports CSV and formula-injection cell is prefixed with "'"
    analytics_env["set_actor"]("mgr")
    csv_res = client.get(
        "/api/analytics/export/supplier_performance?preset=90d",
        headers={"Origin": "http://localhost:3000"},
    )
    assert csv_res.status_code == 200
    assert "attachment; filename=" in csv_res.headers.get("content-disposition", "")
    text = csv_res.text
    assert "'=HYPERLINK" in text
