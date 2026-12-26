"""
Comprehensive Tests for Phase 6, Sprint 1, Task 6.1.2:
RFQ CRUD, Approved Supplier Invitation Gate, RBAC, Tenant Isolation & Procurement Audit.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.core.auth import get_current_membership, get_current_user
from app.database.connection import get_db
from app.main import app
from app.models.organization_member import OrganizationMember
from app.models.procurement_audit import ProcurementAuditLog
from app.models.purchase_request import PurchaseRequest
from app.models.quotation import Quotation
from app.models.rfq import RFQ, RFQInvitation
from app.models.supplier import Supplier
from app.services import procurement_audit


client = TestClient(app)


# ---------------------------------------------------------------------------
# Lightweight In-Memory Multi-Tenant Session (Simulates SQLAlchemy queries)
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
            RFQInvitation: [],
            Quotation: [],
            ProcurementAuditLog: [],
            OrganizationMember: [],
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
        # Simulate cascade delete of RFQ invitations when deleting an RFQ
        if isinstance(obj, RFQ):
            self.stores[RFQInvitation] = [
                inv for inv in self.stores[RFQInvitation] if inv.rfq_id != obj.id
            ]


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def org_a():
    return uuid.uuid4()


@pytest.fixture
def org_b():
    return uuid.uuid4()


@pytest.fixture
def user_manager_id():
    return uuid.uuid4()


@pytest.fixture
def user_viewer_id():
    return uuid.uuid4()


@pytest.fixture
def manager_a(org_a, user_manager_id):
    m = MagicMock(spec=OrganizationMember)
    m.id = uuid.uuid4()
    m.organization_id = org_a
    m.user_id = user_manager_id
    m.role = "procurement_manager"
    return m


@pytest.fixture
def viewer_a(org_a, user_viewer_id):
    m = MagicMock(spec=OrganizationMember)
    m.id = uuid.uuid4()
    m.organization_id = org_a
    m.user_id = user_viewer_id
    m.role = "viewer"
    return m


@pytest.fixture
def manager_b(org_b):
    m = MagicMock(spec=OrganizationMember)
    m.id = uuid.uuid4()
    m.organization_id = org_b
    m.user_id = uuid.uuid4()
    m.role = "procurement_manager"
    return m


@pytest.fixture
def db_and_seed(org_a, org_b, manager_a, viewer_a, manager_b):
    db = InMemoryDB()
    db.stores[OrganizationMember].extend([manager_a, viewer_a, manager_b])

    pr_a = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="Precision Ball Bearings",
        description="High speed ceramic bearings",
        category="Hardware",
        quantity=50,
        unit="pcs",
        specifications={"grade": "ABEC-7", "material": "Si3N4"},
        status="approved",
    )
    pr_b = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_b,
        title="Org B Confidential PR",
        quantity=10,
        specifications={"secret": "internal"},
        status="approved",
    )
    db.stores[PurchaseRequest].extend([pr_a, pr_b])

    sup_approved = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Apex Bearings Ltd",
        email="rfq@apexbearings.example",
        status="approved",
    )
    sup_pending = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Pending Vendor Co",
        email="pending@vendor.example",
        status="pending",
    )
    sup_rejected = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Rejected Vendor Co",
        email="rejected@vendor.example",
        status="rejected",
    )
    sup_changes = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Changes Requested Vendor",
        email="changes@vendor.example",
        status="changes_requested",
    )
    sup_no_email = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="No Email Approved Vendor",
        email=None,
        status="approved",
    )
    sup_org_b = Supplier(
        id=uuid.uuid4(),
        organization_id=org_b,
        name="Org B Supplier",
        email="sales@orgb.example",
        status="approved",
    )
    db.stores[Supplier].extend(
        [sup_approved, sup_pending, sup_rejected, sup_changes, sup_no_email, sup_org_b]
    )

    return SimpleNamespace(
        db=db,
        pr_a=pr_a,
        pr_b=pr_b,
        sup_approved=sup_approved,
        sup_pending=sup_pending,
        sup_rejected=sup_rejected,
        sup_changes=sup_changes,
        sup_no_email=sup_no_email,
        sup_org_b=sup_org_b,
    )


def _future_iso(days: int = 7) -> str:
    return (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()


def _past_iso(days: int = 1) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


# ---------------------------------------------------------------------------
# 1. RFQ CRUD Tests
# ---------------------------------------------------------------------------

class TestRFQCrud:
    def test_create_rfq_success_and_defaults_from_pr(self, db_and_seed, manager_a):
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "delivery_requirements": "DDP Bangalore Warehouse",
                    "submission_deadline": _future_iso(10),
                },
            )
            assert res.status_code == 201, res.text
            data = res.json()
            assert data["organization_id"] == str(manager_a.organization_id)
            assert data["purchase_request_id"] == str(db_and_seed.pr_a.id)
            assert data["title"] == "Precision Ball Bearings"
            assert data["quantity"] == 50
            assert data["specifications"] == {"grade": "ABEC-7", "material": "Si3N4"}
            assert data["status"] == "draft"
            assert data["rfq_number"].startswith("RFQ-")
            assert data["created_by"] == str(manager_a.user_id)
            assert data["invitations"] == []
        finally:
            app.dependency_overrides.clear()

    def test_list_rfqs_returns_only_current_org_records(self, db_and_seed, manager_a, manager_b):
        rfq_a = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0001",
            title="Org A RFQ",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            created_by=manager_a.user_id,
        )
        rfq_b = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_b.organization_id,
            purchase_request_id=db_and_seed.pr_b.id,
            rfq_number="RFQ-2026-0001",
            title="Org B Secret RFQ",
            quantity=20,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            created_by=manager_b.user_id,
        )
        db_and_seed.db.stores[RFQ].extend([rfq_a, rfq_b])

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.get("/api/rfqs")
            assert res.status_code == 200
            data = res.json()
            assert data["total"] == 1
            assert len(data["items"]) == 1
            assert data["items"][0]["id"] == str(rfq_a.id)
            assert data["items"][0]["title"] == "Org A RFQ"
        finally:
            app.dependency_overrides.clear()

    def test_detail_cannot_access_other_org_rfq(self, db_and_seed, manager_a, manager_b):
        rfq_b = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_b.organization_id,
            purchase_request_id=db_and_seed.pr_b.id,
            rfq_number="RFQ-2026-0099",
            title="Org B Private RFQ",
            quantity=5,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            created_by=manager_b.user_id,
        )
        db_and_seed.db.stores[RFQ].append(rfq_b)

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.get(f"/api/rfqs/{rfq_b.id}")
            assert res.status_code == 404
            assert res.json()["detail"] == "RFQ not found"
        finally:
            app.dependency_overrides.clear()

    def test_update_draft_rfq_and_reject_non_draft_update(self, db_and_seed, manager_a):
        rfq = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0005",
            title="Initial Title",
            quantity=25,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        db_and_seed.db.stores[RFQ].append(rfq)

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.patch(
                f"/api/rfqs/{rfq.id}",
                json={"title": "Updated RFQ Title", "quantity": 60},
            )
            assert res.status_code == 200
            assert res.json()["title"] == "Updated RFQ Title"
            assert res.json()["quantity"] == 60

            # Published RFQ cannot be edited
            rfq.status = "published"
            res_pub = client.patch(
                f"/api/rfqs/{rfq.id}",
                json={"title": "Illegal Edit"},
            )
            assert res_pub.status_code == 409
        finally:
            app.dependency_overrides.clear()

    def test_reject_invalid_quantity_and_past_deadline(self, db_and_seed, manager_a):
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res_qty = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "quantity": 0,
                    "submission_deadline": _future_iso(5),
                },
            )
            assert res_qty.status_code == 422

            res_deadline = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "quantity": 10,
                    "submission_deadline": _past_iso(1),
                },
            )
            assert res_deadline.status_code == 422
        finally:
            app.dependency_overrides.clear()

    def test_reject_protected_fields_on_create_and_update(self, db_and_seed, manager_a, org_b):
        rfq = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0007",
            title="Protected Check",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        db_and_seed.db.stores[RFQ].append(rfq)

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            for payload in [
                {"organization_id": str(org_b)},
                {"created_by": str(uuid.uuid4())},
                {"published_at": _future_iso(1)},
                {"closed_at": _future_iso(1)},
                {"closure_reason": "tampered"},
                {"status": "published"},
            ]:
                create_body = {
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "submission_deadline": _future_iso(5),
                    **payload,
                }
                res_c = client.post("/api/rfqs", json=create_body)
                assert res_c.status_code == 422

                res_u = client.patch(f"/api/rfqs/{rfq.id}", json=payload)
                assert res_u.status_code == 422
        finally:
            app.dependency_overrides.clear()

    def test_reject_unsafe_deletion_and_allow_clean_draft_deletion(self, db_and_seed, manager_a):
        rfq_pub = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0008",
            title="Published RFQ",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="published",
            created_by=manager_a.user_id,
        )
        rfq_with_quote = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0009",
            title="Draft With Quote",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        quote = Quotation(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            supplier_id=db_and_seed.sup_approved.id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_id=rfq_with_quote.id,
        )
        rfq_with_active_inv = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0010",
            title="Draft With Sent Invitation",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        sent_inv = RFQInvitation(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            rfq_id=rfq_with_active_inv.id,
            supplier_id=db_and_seed.sup_approved.id,
            supplier_email="rfq@apexbearings.example",
            status="sent",
        )
        rfq_clean_draft = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0011",
            title="Clean Draft",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        db_and_seed.db.stores[RFQ].extend(
            [rfq_pub, rfq_with_quote, rfq_with_active_inv, rfq_clean_draft]
        )
        db_and_seed.db.stores[Quotation].append(quote)
        db_and_seed.db.stores[RFQInvitation].append(sent_inv)

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            assert client.delete(f"/api/rfqs/{rfq_pub.id}").status_code == 409
            assert client.delete(f"/api/rfqs/{rfq_with_quote.id}").status_code == 409
            assert client.delete(f"/api/rfqs/{rfq_with_active_inv.id}").status_code == 409

            res_ok = client.delete(f"/api/rfqs/{rfq_clean_draft.id}")
            assert res_ok.status_code == 200
            assert rfq_clean_draft not in db_and_seed.db.stores[RFQ]
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 2. Approved Supplier Invitation Gate Tests
# ---------------------------------------------------------------------------

class TestSupplierInvitationGate:
    def _create_draft_rfq(self, db_and_seed, manager_a) -> RFQ:
        rfq = RFQ(
            id=uuid.uuid4(),
            organization_id=manager_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number=f"RFQ-2026-{uuid.uuid4().hex[:4].upper()}",
            title="Invitation Gate Test",
            quantity=15,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=manager_a.user_id,
        )
        db_and_seed.db.stores[RFQ].append(rfq)
        return rfq

    def test_approved_same_org_supplier_can_be_invited_without_token_leak(self, db_and_seed, manager_a):
        rfq = self._create_draft_rfq(db_and_seed, manager_a)
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={"supplier_ids": [str(db_and_seed.sup_approved.id)]},
            )
            assert res.status_code == 201, res.text
            items = res.json()
            assert len(items) == 1
            assert items[0]["supplier_id"] == str(db_and_seed.sup_approved.id)
            assert items[0]["supplier_name"] == "Apex Bearings Ltd"
            assert items[0]["supplier_email"] == "rfq@apexbearings.example"
            assert items[0]["status"] == "pending"
            assert "token_hash" not in items[0]
            assert "token" not in items[0]
            assert db_and_seed.db.stores[RFQInvitation][0].token_hash is None
        finally:
            app.dependency_overrides.clear()

    def test_reject_pending_rejected_changes_requested_and_missing_email_suppliers(self, db_and_seed, manager_a):
        rfq = self._create_draft_rfq(db_and_seed, manager_a)
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            for bad_supplier in (
                db_and_seed.sup_pending,
                db_and_seed.sup_rejected,
                db_and_seed.sup_changes,
                db_and_seed.sup_no_email,
            ):
                res = client.post(
                    f"/api/rfqs/{rfq.id}/invitations",
                    json={"supplier_id": str(bad_supplier.id)},
                )
                assert res.status_code == 400, f"Expected 400 for {bad_supplier.name}, got {res.status_code}"
        finally:
            app.dependency_overrides.clear()

    def test_cross_organization_supplier_rejected_without_leak(self, db_and_seed, manager_a):
        rfq = self._create_draft_rfq(db_and_seed, manager_a)
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={"supplier_id": str(db_and_seed.sup_org_b.id)},
            )
            assert res.status_code == 404
            assert "Org B" not in res.json()["detail"]
        finally:
            app.dependency_overrides.clear()

    def test_duplicate_invitation_rejected(self, db_and_seed, manager_a):
        rfq = self._create_draft_rfq(db_and_seed, manager_a)
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            # First succeeds
            res1 = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={"supplier_id": str(db_and_seed.sup_approved.id)},
            )
            assert res1.status_code == 201

            # Second for same supplier/RFQ conflicts
            res2 = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={"supplier_id": str(db_and_seed.sup_approved.id)},
            )
            assert res2.status_code == 409

            # Duplicate in same payload fails
            res3 = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={
                    "supplier_ids": [
                        str(db_and_seed.sup_approved.id),
                        str(db_and_seed.sup_approved.id),
                    ]
                },
            )
            assert res3.status_code == 400
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 3. Procurement Audit Service & Event Emission Tests
# ---------------------------------------------------------------------------

class TestProcurementAudit:
    def test_create_update_delete_and_invitation_produce_audit_events(self, db_and_seed, manager_a):
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            # Create RFQ
            res_create = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "submission_deadline": _future_iso(7),
                },
            )
            assert res_create.status_code == 201
            rfq_id = res_create.json()["id"]

            # Update RFQ
            res_patch = client.patch(f"/api/rfqs/{rfq_id}", json={"quantity": 75})
            assert res_patch.status_code == 200

            # Invite approved supplier
            res_inv = client.post(
                f"/api/rfqs/{rfq_id}/invitations",
                json={"supplier_id": str(db_and_seed.sup_approved.id)},
            )
            assert res_inv.status_code == 201

            # Verify audit events via GET /api/rfqs/{rfq_id}/audit
            res_audit = client.get(f"/api/rfqs/{rfq_id}/audit")
            assert res_audit.status_code == 200
            rfq_actions = [e["action"] for e in res_audit.json()]
            assert "rfq_created" in rfq_actions
            assert "rfq_updated" in rfq_actions

            # Verify invitation audit event recorded in store
            inv_events = [
                e for e in db_and_seed.db.stores[ProcurementAuditLog]
                if e.entity_type == "rfq_invitation"
            ]
            assert len(inv_events) == 1
            assert inv_events[0].action == "rfq_invitation_created"
            assert inv_events[0].new_status == "pending"

            # Delete draft RFQ also logs rfq_deleted
            res_del = client.delete(f"/api/rfqs/{rfq_id}")
            assert res_del.status_code == 200
            del_events = [
                e for e in db_and_seed.db.stores[ProcurementAuditLog]
                if e.action == "rfq_deleted"
            ]
            assert len(del_events) == 1
        finally:
            app.dependency_overrides.clear()

    def test_audit_service_is_append_only_and_scrubs_secrets(self, db_and_seed, org_a, user_manager_id):
        # Verify no update or delete functions exist on procurement_audit service
        exported_names = dir(procurement_audit)
        assert not any(
            name.startswith(("update_", "delete_", "remove_")) for name in exported_names
        )

        event = procurement_audit.record_audit_event(
            db_and_seed.db,
            organization_id=org_a,
            entity_type="rfq_invitation",
            entity_id=uuid.uuid4(),
            action="test_secret_scrub",
            actor_type="user",
            actor_id=user_manager_id,
            details={
                "rfq_number": "RFQ-2026-0001",
                "raw_token": "super-secret-token-value",
                "token_hash": "sha256-secret-hash",
                "api_key": "gemini-key",
                "nested": {
                    "bank_account": "123456789",
                    "safe_field": "ok",
                },
            },
        )
        assert event.details["rfq_number"] == "RFQ-2026-0001"
        assert event.details["raw_token"] == "[REDACTED]"
        assert event.details["token_hash"] == "[REDACTED]"
        assert event.details["api_key"] == "[REDACTED]"
        assert event.details["nested"]["bank_account"] == "[REDACTED]"
        assert event.details["nested"]["safe_field"] == "ok"


# ---------------------------------------------------------------------------
# 4. Authorization & Tenant Isolation Tests
# ---------------------------------------------------------------------------

class TestRFQAuthorizationAndTenantIsolation:
    def test_unauthenticated_requests_rejected(self):
        app.dependency_overrides.clear()
        res_list = client.get("/api/rfqs")
        res_create = client.post(
            "/api/rfqs",
            json={
                "purchase_request_id": str(uuid.uuid4()),
                "submission_deadline": _future_iso(5),
            },
        )
        assert res_list.status_code in (401, 403)
        assert res_create.status_code in (401, 403)

    def test_viewer_can_read_but_cannot_mutate_rfqs(self, db_and_seed, viewer_a):
        rfq = RFQ(
            id=uuid.uuid4(),
            organization_id=viewer_a.organization_id,
            purchase_request_id=db_and_seed.pr_a.id,
            rfq_number="RFQ-2026-0020",
            title="Viewer Read Test",
            quantity=10,
            submission_deadline=datetime.now(timezone.utc) + timedelta(days=5),
            status="draft",
            created_by=uuid.uuid4(),
        )
        db_and_seed.db.stores[RFQ].append(rfq)

        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: viewer_a
        try:
            # Read operations permitted
            assert client.get("/api/rfqs").status_code == 200
            assert client.get(f"/api/rfqs/{rfq.id}").status_code == 200
            assert client.get(f"/api/rfqs/{rfq.id}/audit").status_code == 200

            # Write operations forbidden
            res_post = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_a.id),
                    "submission_deadline": _future_iso(5),
                },
            )
            assert res_post.status_code == 403

            res_patch = client.patch(f"/api/rfqs/{rfq.id}", json={"title": "Viewer Edit"})
            assert res_patch.status_code == 403

            res_del = client.delete(f"/api/rfqs/{rfq.id}")
            assert res_del.status_code == 403

            res_inv = client.post(
                f"/api/rfqs/{rfq.id}/invitations",
                json={"supplier_id": str(db_and_seed.sup_approved.id)},
            )
            assert res_inv.status_code == 403
        finally:
            app.dependency_overrides.clear()

    def test_cross_tenant_header_rejected_and_cross_org_pr_rejected(self, db_and_seed, manager_a, org_b):
        # 1. Real get_current_membership blocks Org A user claiming X-Organization-ID = Org B
        fake_user = SimpleNamespace(id=str(manager_a.user_id))
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_user] = lambda: fake_user
        try:
            res_cross_org = client.get(
                "/api/rfqs",
                headers={"X-Organization-ID": str(org_b)},
            )
            assert res_cross_org.status_code == 403
        finally:
            app.dependency_overrides.clear()

        # 2. Creating RFQ referencing Org B's PurchaseRequest returns 404 (no cross-tenant leakage)
        app.dependency_overrides[get_db] = lambda: db_and_seed.db
        app.dependency_overrides[get_current_membership] = lambda: manager_a
        try:
            res_cross_pr = client.post(
                "/api/rfqs",
                json={
                    "purchase_request_id": str(db_and_seed.pr_b.id),
                    "submission_deadline": _future_iso(5),
                },
            )
            assert res_cross_pr.status_code == 404
        finally:
            app.dependency_overrides.clear()
