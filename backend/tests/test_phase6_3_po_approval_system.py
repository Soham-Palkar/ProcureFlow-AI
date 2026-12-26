"""
Comprehensive Tests for Phase 6.3:
Purchase Order Approval System, Approver Assignment, Separation of Duties,
Changes Requested & Resubmission Cycles, Audit Trail, Concurrency & Tenant Isolation.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import MagicMock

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
MIGRATION_003_PATH = BACKEND_DIR / "migrations" / "003_phase6_3_po_approval_workflow.sql"
VERIFY_003_PATH = BACKEND_DIR / "migrations" / "verify_003_phase6_3.sql"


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


@pytest.fixture
def workflow_env():
    org_a = uuid.uuid4()
    org_b = uuid.uuid4()

    uid_owner = uuid.uuid4()
    uid_admin = uuid.uuid4()
    uid_mgr = uuid.uuid4()
    uid_approver1 = uuid.uuid4()
    uid_approver2 = uuid.uuid4()
    uid_requester = uuid.uuid4()
    uid_viewer = uuid.uuid4()
    uid_org_b_admin = uuid.uuid4()

    def _make_member(org_id: uuid.UUID, user_id: uuid.UUID, role: str):
        m = MagicMock(spec=OrganizationMember)
        m.id = uuid.uuid4()
        m.organization_id = org_id
        m.user_id = user_id
        m.role = role
        return m

    members = {
        "owner": _make_member(org_a, uid_owner, "owner"),
        "admin": _make_member(org_a, uid_admin, "admin"),
        "mgr": _make_member(org_a, uid_mgr, "procurement_manager"),
        "approver1": _make_member(org_a, uid_approver1, "approver"),
        "approver2": _make_member(org_a, uid_approver2, "approver"),
        "requester": _make_member(org_a, uid_requester, "requester"),
        "viewer": _make_member(org_a, uid_viewer, "viewer"),
        "org_b_admin": _make_member(org_b, uid_org_b_admin, "admin"),
    }

    db = InMemoryDB()
    for m in members.values():
        db.stores[OrganizationMember].append(m)

    pr = PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_a,
        title="CNC Laser Optics Assembly",
        category="Optics",
        quantity=5,
        unit="units",
        specifications={"wavelength": "1064nm", "!cooling": "liquid"},
        budget=Decimal("30000.00"),
        status="evaluation",
    )
    db.stores[PurchaseRequest].append(pr)

    sup = Supplier(
        id=uuid.uuid4(),
        organization_id=org_a,
        name="Photon Precision Corp",
        email="sales@photon.example",
        status="approved",
    )
    db.stores[Supplier].append(sup)

    rfq = RFQ(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr.id,
        rfq_number="RFQ-2026-0099",
        title="CNC Laser Optics RFQ",
        quantity=5,
        unit="units",
        status="closed",
        submission_deadline=datetime.now(timezone.utc) - timedelta(days=1),
        created_by=uid_mgr,
    )
    db.stores[RFQ].append(rfq)

    now = datetime.now(timezone.utc)
    quotation = Quotation(
        id=uuid.uuid4(),
        organization_id=org_a,
        purchase_request_id=pr.id,
        supplier_id=sup.id,
        rfq_id=rfq.id,
        submission_source="supplier_portal",
        total_amount=Decimal("24500.00"),
        currency="INR",
        delivery_days=14,
        payment_terms="Net 30",
        status="received",
        analysis_status="completed",
        analyzed_at=now - timedelta(minutes=5),
        analysis_result={
            "extraction": {
                "items": [
                    {
                        "product_name": "1064nm Collimator Lens",
                        "quantity": 5,
                        "unit": "units",
                        "unit_price": 4900.0,
                        "line_total": 24500.0,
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
                "weighted_score": 91.5,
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

    state = {"current_member": members["mgr"]}

    def _override_membership():
        return state["current_member"]

    def _override_db():
        yield db

    app.dependency_overrides[get_current_membership] = _override_membership
    app.dependency_overrides[get_db] = _override_db

    yield {
        "db": db,
        "org_a": org_a,
        "org_b": org_b,
        "pr": pr,
        "supplier": sup,
        "rfq": rfq,
        "quotation": quotation,
        "members": members,
        "set_actor": lambda key: state.__setitem__("current_member", members[key]),
    }

    app.dependency_overrides.clear()


def _generate_po(quotation_id: uuid.UUID, notes: str | None = "Initial award"):
    resp = client.post(
        "/api/purchase-orders/generate",
        json={"quotation_id": str(quotation_id), "notes": notes},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_migration_003_and_verify_script_exist():
    assert MIGRATION_003_PATH.exists(), "003 migration missing"
    assert VERIFY_003_PATH.exists(), "verify_003 script missing"

    sql_text = MIGRATION_003_PATH.read_text(encoding="utf-8")
    for token in (
        "created_by",
        "assigned_approver_id",
        "revision_number",
        "resubmitted_at",
        "last_change_request_reason",
        "assigned_to_user_id",
        "cycle_number",
        "requested_by_user_id",
        "ix_purchase_orders_org_approver_status",
        "ix_approvals_po_cycle",
    ):
        assert token in sql_text, f"Missing {token} in 003 migration"


def test_po_generation_sets_creator_cycle_and_default_approver(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    assert po["created_by"] == str(workflow_env["members"]["mgr"].user_id)
    assert po["revision_number"] == 1
    assert po["approval_status"] == "pending_approval"
    assert po["status"] == "Draft"
    # Eligible approvers are approver1, approver2, admin, owner (priority selects approver role first)
    assert po["assigned_approver_id"] is not None
    assert po["assigned_approver_id"] != po["created_by"]

    approvals = workflow_env["db"].stores[Approval]
    assert len(approvals) == 1
    assert approvals[0].cycle_number == 1
    assert approvals[0].requested_by_user_id == workflow_env["members"]["mgr"].user_id
    assert approvals[0].assigned_to_user_id == uuid.UUID(po["assigned_approver_id"])

    actions = [e.action for e in workflow_env["db"].stores[ProcurementAuditLog]]
    assert "po_generated" in actions
    assert "po_assigned" in actions


def test_list_eligible_approvers_and_assignment_rbac(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    # Procurement manager can fetch eligible approvers excluding creator
    res = client.get(f"/api/purchase-orders/approvers?exclude_user_id={po['created_by']}")
    assert res.status_code == 200
    approvers = res.json()
    roles = {a["role"] for a in approvers}
    assert roles.issubset({"approver", "admin", "owner"})
    assert all(a["user_id"] != po["created_by"] for a in approvers)

    # Procurement manager CANNOT assign/reassign approvers (admin/owner only)
    approver2_id = str(workflow_env["members"]["approver2"].user_id)
    forbidden = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": approver2_id},
    )
    assert forbidden.status_code == 403

    # Approver role CANNOT reassign
    workflow_env["set_actor"]("approver1")
    forbidden_appr = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": approver2_id},
    )
    assert forbidden_appr.status_code == 403

    # Admin CAN reassign to approver2
    workflow_env["set_actor"]("admin")
    reassigned = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": approver2_id},
    )
    assert reassigned.status_code == 200
    assert reassigned.json()["assigned_approver_id"] == approver2_id

    # Admin CANNOT assign creator (SoD violation)
    sod_assign = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": po["created_by"]},
    )
    assert sod_assign.status_code == 403

    # Admin CANNOT assign requester/viewer/outside-org user
    bad_role = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["viewer"].user_id)},
    )
    assert bad_role.status_code == 400

    outsider = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["org_b_admin"].user_id)},
    )
    assert outsider.status_code == 400

    audit_actions = [e.action for e in workflow_env["db"].stores[ProcurementAuditLog]]
    assert "po_reassigned" in audit_actions


def test_separation_of_duties_blocks_creator_even_if_owner_or_admin(workflow_env):
    # Owner creates PO directly
    workflow_env["set_actor"]("owner")
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    # Assigned approver should NOT be owner
    assert po["assigned_approver_id"] != str(workflow_env["members"]["owner"].user_id)

    # Owner tries to approve/reject/request-changes on their own PO -> 403 SoD
    assert client.post(f"/api/purchase-orders/{po_id}/approve", json={}).status_code == 403
    assert client.post(f"/api/purchase-orders/{po_id}/reject", json={"reason": "Self reject test"}).status_code == 403
    assert client.post(
        f"/api/purchase-orders/{po_id}/request-changes",
        json={"reason": "Self change request"},
    ).status_code == 403

    # Even legacy /api/approvals/{id}/decision route cannot bypass SoD
    legacy = client.post(
        f"/api/approvals/{po['approval_id']}/decision",
        json={"decision": "approved", "comments": "Bypass attempt"},
    )
    assert legacy.status_code == 403


def test_wrong_approver_unassigned_and_extra_forbid_validation(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    # Assign explicitly to approver1
    workflow_env["set_actor"]("admin")
    client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["approver1"].user_id)},
    )

    # approver2 is an approver in the org, but NOT the assigned approver -> 403
    workflow_env["set_actor"]("approver2")
    wrong = client.post(f"/api/purchase-orders/{po_id}/approve", json={"comments": "Not assigned"})
    assert wrong.status_code == 403

    # Requester/Viewer/Manager -> 403
    for role_key in ("requester", "viewer", "mgr"):
        workflow_env["set_actor"](role_key)
        assert client.post(f"/api/purchase-orders/{po_id}/approve", json={}).status_code == 403

    # Extra forbidden fields rejected (422)
    workflow_env["set_actor"]("approver1")
    forged = client.post(
        f"/api/purchase-orders/{po_id}/approve",
        json={"comments": "Ok", "approved_by": str(uuid.uuid4()), "status": "Issued"},
    )
    assert forged.status_code == 422

    # Unassigned PO cannot be decided (400)
    po_row = workflow_env["db"].stores[PurchaseOrder][0]
    approval_row = workflow_env["db"].stores[Approval][0]
    po_row.assigned_approver_id = None
    approval_row.assigned_to_user_id = None
    unassigned_res = client.post(f"/api/purchase-orders/{po_id}/approve", json={})
    assert unassigned_res.status_code == 400


def test_approve_transition_duplicate_block_and_pending_queue(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    # Assign explicitly to approver1
    workflow_env["set_actor"]("admin")
    client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["approver1"].user_id)},
    )

    # Pending queue visible for approver1 with can_current_user_decide=True
    workflow_env["set_actor"]("approver1")
    queue_res = client.get("/api/approvals/pending")
    assert queue_res.status_code == 200
    items = queue_res.json()
    assert len(items) == 1
    assert items[0]["can_current_user_decide"] is True
    assert items[0]["supplier_name"] == "Photon Precision Corp"
    assert items[0]["rfq_number"] == "RFQ-2026-0099"
    assert items[0]["quotation_rank"] == 1

    # Creator sees pending item as blocked due to SoD/role
    workflow_env["set_actor"]("mgr")
    mgr_queue = client.get("/api/approvals/pending").json()
    assert mgr_queue[0]["can_current_user_decide"] is False
    assert mgr_queue[0]["blocked_reason"] is not None

    # approver1 approves
    workflow_env["set_actor"]("approver1")
    approved_res = client.post(
        f"/api/purchase-orders/{po_id}/approve",
        json={"comments": "Pricing & specs verified."},
    )
    assert approved_res.status_code == 200
    body = approved_res.json()
    assert body["approval_status"] == "approved"
    assert body["status"] == "Issued"
    assert body["approved_by"] == str(workflow_env["members"]["approver1"].user_id)
    assert body["approved_at"] is not None

    # Pending queue is now empty
    assert client.get("/api/approvals/pending").json() == []

    # Duplicate/subsequent approve, reject, request-changes, resubmit, reassign all return 409
    assert client.post(f"/api/purchase-orders/{po_id}/approve", json={}).status_code == 409
    assert client.post(f"/api/purchase-orders/{po_id}/reject", json={"reason": "Too late"}).status_code == 409
    assert client.post(
        f"/api/purchase-orders/{po_id}/request-changes",
        json={"reason": "Too late"},
    ).status_code == 409

    workflow_env["set_actor"]("admin")
    assert client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["approver2"].user_id)},
    ).status_code == 409
    assert client.post(f"/api/purchase-orders/{po_id}/resubmit", json={}).status_code == 409


def test_rejection_workflow_and_terminal_state(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    workflow_env["set_actor"]("admin")
    client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["approver1"].user_id)},
    )

    workflow_env["set_actor"]("approver1")
    # Blank reason fails validation (422)
    assert client.post(f"/api/purchase-orders/{po_id}/reject", json={"reason": "  "}).status_code == 422

    rejected = client.post(
        f"/api/purchase-orders/{po_id}/reject",
        json={"reason": "Budget freeze for Q4 optics procurement."},
    )
    assert rejected.status_code == 200
    data = rejected.json()
    assert data["approval_status"] == "rejected"
    assert data["status"] == "Draft"
    assert data["approved_by"] is None
    assert data["approved_at"] is None

    # Cannot transition to Issued/In Transit after rejection
    workflow_env["set_actor"]("mgr")
    assert client.patch(f"/api/purchase-orders/{po_id}/status", json={"status": "In Transit"}).status_code == 409
    assert client.post(f"/api/purchase-orders/{po_id}/resubmit", json={}).status_code == 409


def test_full_changes_requested_resubmit_and_approval_acceptance_flow(workflow_env):
    """
    Covers the full Phase 6.3 end-to-end multi-cycle scenario:
    1. Procurement manager generates PO -> pending_approval, cycle 1, Draft
    2. Owner reassigns PO to approver1
    3. Approver1 requests changes with mandatory reason -> changes_requested, Draft
    4. Procurement manager revises PO delivery_days, payment_terms, line_items, notes & resubmits
       -> revision_number=2, same PO number, new pending Approval (cycle 2), quotation untouched
    5. Approver1 approves cycle 2 -> approved, Issued
    6. History endpoint verifies both cycles + complete chronological audit events
    7. Cross-tenant org_b admin gets 404 on every endpoint
    """
    orig_quotation = workflow_env["quotation"]
    orig_total = orig_quotation.total_amount
    orig_eval = dict(orig_quotation.evaluation_result)
    orig_eval_status = orig_quotation.evaluation_status

    # Step 1: Generate PO
    po = _generate_po(orig_quotation.id, notes="Award cycle 1")
    po_id = po["id"]
    po_number = po["po_number"]

    # Step 2: Owner reassigns to approver1
    workflow_env["set_actor"]("owner")
    approver1_id = str(workflow_env["members"]["approver1"].user_id)
    reassign = client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": approver1_id},
    )
    assert reassign.status_code == 200

    # Step 3: Approver1 requests changes (blank reason rejected first)
    workflow_env["set_actor"]("approver1")
    assert client.post(f"/api/purchase-orders/{po_id}/request-changes", json={"reason": "  "}).status_code == 422

    req_changes = client.post(
        f"/api/purchase-orders/{po_id}/request-changes",
        json={"reason": "Update payment terms to Net 45 and clarify unit pricing."},
    )
    assert req_changes.status_code == 200
    assert req_changes.json()["approval_status"] == "changes_requested"
    assert req_changes.json()["status"] == "Draft"
    assert req_changes.json()["last_change_request_reason"] == "Update payment terms to Net 45 and clarify unit pricing."

    # Approver role cannot resubmit (403)
    assert client.post(f"/api/purchase-orders/{po_id}/resubmit", json={}).status_code == 403

    # Step 4: Procurement manager revises PO & resubmits
    workflow_env["set_actor"]("mgr")
    resub = client.post(
        f"/api/purchase-orders/{po_id}/resubmit",
        json={
            "delivery_days": 12,
            "payment_terms": "Net 45",
            "notes": "Confirmed Net 45 and 12-day lead time with vendor.",
            "line_items": [
                {
                    "product_name": "1064nm Collimator Lens",
                    "quantity": 5,
                    "unit": "units",
                    "unit_price": "4800.00",
                }
            ],
            "resubmission_notes": "Adjusted pricing & payment terms per approver feedback.",
        },
    )
    assert resub.status_code == 200
    resub_data = resub.json()
    assert resub_data["po_number"] == po_number
    assert resub_data["revision_number"] == 2
    assert resub_data["approval_status"] == "pending_approval"
    assert resub_data["status"] == "Draft"
    assert Decimal(str(resub_data["total_amount"])) == Decimal("24000.00")
    assert resub_data["payment_terms"] == "Net 45"
    assert resub_data["delivery_days"] == 12
    assert resub_data["resubmitted_at"] is not None

    # Original quotation must NOT be mutated
    assert orig_quotation.total_amount == orig_total
    assert orig_quotation.evaluation_result == orig_eval
    assert orig_quotation.evaluation_status == orig_eval_status

    # Step 5: Approver1 approves cycle 2
    workflow_env["set_actor"]("approver1")
    final_approve = client.post(
        f"/api/purchase-orders/{po_id}/approve",
        json={"comments": "Revision 2 meets all terms. Approved."},
    )
    assert final_approve.status_code == 200
    assert final_approve.json()["approval_status"] == "approved"
    assert final_approve.json()["status"] == "Issued"

    # Step 6: Inspect full approval & audit history
    hist_res = client.get(f"/api/purchase-orders/{po_id}/approval-history")
    assert hist_res.status_code == 200
    hist = hist_res.json()
    cycles = hist["approval_cycles"]
    assert len(cycles) == 2
    assert [c["cycle_number"] for c in cycles] == [1, 2]
    assert cycles[0]["decision"] == "changes_requested"
    assert cycles[1]["decision"] == "approved"

    actions = [e["action"] for e in hist["audit_events"]]
    assert "po_generated" in actions
    assert "po_changes_requested" in actions
    assert "po_resubmitted" in actions
    assert "po_approved" in actions

    # Step 7: Cross-tenant isolation -> 404
    workflow_env["set_actor"]("org_b_admin")
    assert client.get(f"/api/purchase-orders/{po_id}").status_code == 404
    assert client.get(f"/api/purchase-orders/{po_id}/approval-history").status_code == 404
    assert client.post(f"/api/purchase-orders/{po_id}/approve", json={}).status_code == 404
    assert client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["org_b_admin"].user_id)},
    ).status_code == 404
    assert client.get("/api/approvals/pending").json() == []


def test_resubmit_fails_when_no_eligible_approver_and_handles_integrity_error(workflow_env):
    po = _generate_po(workflow_env["quotation"].id)
    po_id = po["id"]

    # Approver1 requests changes
    workflow_env["set_actor"]("admin")
    client.post(
        f"/api/purchase-orders/{po_id}/assign-approver",
        json={"approver_user_id": str(workflow_env["members"]["approver1"].user_id)},
    )
    workflow_env["set_actor"]("approver1")
    client.post(
        f"/api/purchase-orders/{po_id}/request-changes",
        json={"reason": "Verify lead time"},
    )

    # Remove all eligible approvers from org_a (leave only mgr/requester/viewer)
    db = workflow_env["db"]
    org_a = workflow_env["org_a"]
    db.stores[OrganizationMember] = [
        m for m in db.stores[OrganizationMember]
        if not (m.organization_id == org_a and m.role in ("approver", "admin", "owner"))
    ]

    workflow_env["set_actor"]("mgr")
    no_appr = client.post(
        f"/api/purchase-orders/{po_id}/resubmit",
        json={"resubmission_notes": "Retrying"},
    )
    assert no_appr.status_code == 400
    assert "no eligible approver" in no_appr.json()["detail"].lower()

    # Restore approver1 and verify IntegrityError on flush yields 409 Conflict cleanly
    db.stores[OrganizationMember].append(workflow_env["members"]["approver1"])
    orig_flush = db.flush

    def _boom_flush():
        raise IntegrityError("stmt", "params", Exception("uq_approvals_active_purchase_order"))

    db.flush = _boom_flush
    try:
        conflict = client.post(
            f"/api/purchase-orders/{po_id}/resubmit",
            json={"resubmission_notes": "Concurrent resubmit"},
        )
        assert conflict.status_code == 409
    finally:
        db.flush = orig_flush
