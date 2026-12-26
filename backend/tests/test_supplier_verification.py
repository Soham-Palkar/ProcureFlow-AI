import copy
import io
import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_current_user, get_current_membership
from app.database.connection import get_db
from app.models.supplier import Supplier
from app.models.organization_member import OrganizationMember
from app.models.supplier_verification import (
    SupplierReview,
    SupplierDocument,
    SupplierAuditLog,
    DEFAULT_CHECKLIST,
)
from app.routes.supplier_verification import _mask_account_number


client = TestClient(app)


# ---------------------------------------------------------------------------
# Test Data Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def org_id():
    return uuid.uuid4()


@pytest.fixture
def other_org_id():
    return uuid.uuid4()


@pytest.fixture
def user_id():
    return uuid.uuid4()


@pytest.fixture
def admin_member(org_id, user_id):
    m = MagicMock(spec=OrganizationMember)
    m.id = uuid.uuid4()
    m.organization_id = org_id
    m.user_id = user_id
    m.role = "admin"
    return m


@pytest.fixture
def viewer_member(org_id, user_id):
    m = MagicMock(spec=OrganizationMember)
    m.id = uuid.uuid4()
    m.organization_id = org_id
    m.user_id = user_id
    m.role = "viewer"
    return m


@pytest.fixture
def sample_supplier(org_id):
    sup = Supplier(
        id=uuid.uuid4(),
        organization_id=org_id,
        name="Apex Industrial Valves Ltd",
        email="compliance@apexvalves.com",
        phone="+91 98765 43210",
        website="https://apexvalves.com",
        address="Mumbai, India",
        gst_number="27AABCA1234A1Z5",
        category="Valves & Fittings",
        status="pending",
    )
    return sup


# ---------------------------------------------------------------------------
# 1. Masking Unit Test
# ---------------------------------------------------------------------------

def test_mask_account_number():
    assert _mask_account_number(None) is None
    assert _mask_account_number("") is None
    assert _mask_account_number("1234") == "****"
    assert _mask_account_number("987654321012") == "**** **** **** 1012"
    assert _mask_account_number(" 5555666677778888 ") == "**** **** **** 8888"


# ---------------------------------------------------------------------------
# 2. GET Review & Initialization
# ---------------------------------------------------------------------------

def test_get_supplier_review_initializes_review(admin_member, sample_supplier):
    mock_db = MagicMock()
    # First query returns sample_supplier
    # Second query for review returns None initially, so it creates one
    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,  # supplier lookup
        None,             # existing review lookup -> None
    ]
    mock_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = []

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        res = client.get(
            f"/api/suppliers/{sample_supplier.id}/review",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
        )
        assert res.status_code == 200
        data = res.json()
        assert data["supplier_name"] == "Apex Industrial Valves Ltd"
        assert data["supplier_status"] == "pending"
        assert len(data["checklist"]) == len(DEFAULT_CHECKLIST)
        assert data["checklist"][0]["key"] == "company_identity"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 3. PUT Review Updates & Transitions Status to under_review
# ---------------------------------------------------------------------------

def test_update_supplier_review_transitions_pending_to_under_review(admin_member, sample_supplier):
    mock_db = MagicMock()
    existing_review = SupplierReview(
        id=uuid.uuid4(),
        supplier_id=sample_supplier.id,
        organization_id=admin_member.organization_id,
        legal_name=sample_supplier.name,
        checklist=copy.deepcopy(DEFAULT_CHECKLIST),
    )

    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,  # supplier lookup
        existing_review,  # review lookup
        sample_supplier,  # get_supplier_review supplier lookup
        existing_review,  # get_supplier_review review lookup
    ]
    mock_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = []

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        payload = {
            "legal_name": "Apex Industrial Valves Private Limited",
            "business_registration_number": "U29100MH2020PTC345678",
            "checklist": [
                {"key": "company_identity", "status": "verified", "notes": "MCA portal verified"}
            ],
        }
        res = client.put(
            f"/api/suppliers/{sample_supplier.id}/review",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json=payload,
        )
        assert res.status_code == 200
        # Supplier status should transition from pending to under_review
        assert sample_supplier.status == "under_review"
        # Audit log should be added
        audit_call = [call for call in mock_db.add.call_args_list if isinstance(call[0][0], SupplierAuditLog)]
        assert len(audit_call) > 0
        assert audit_call[0][0][0].action == "review_started"
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 4. Mandatory Checklist Validation on Approval
# ---------------------------------------------------------------------------

def test_approve_supplier_blocks_incomplete_mandatory_checks(admin_member, sample_supplier):
    mock_db = MagicMock()
    # Default checklist has pending items
    review_with_pending = SupplierReview(
        id=uuid.uuid4(),
        supplier_id=sample_supplier.id,
        organization_id=admin_member.organization_id,
        legal_name=sample_supplier.name,
        checklist=copy.deepcopy(DEFAULT_CHECKLIST),
    )

    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,
        review_with_pending,
    ]

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        res = client.post(
            f"/api/suppliers/{sample_supplier.id}/approve",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json={"comments": "Premature approval attempt"},
        )
        assert res.status_code == 400
        assert "Cannot approve supplier: the following mandatory verification checks are incomplete or failed" in res.json()["detail"]
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 5. Successful Approval after All Mandatory Checks Pass
# ---------------------------------------------------------------------------

def test_approve_supplier_success_when_all_mandatory_verified(admin_member, sample_supplier):
    mock_db = MagicMock()
    verified_checklist = copy.deepcopy(DEFAULT_CHECKLIST)
    for item in verified_checklist:
        if item.get("is_mandatory", True):
            item["status"] = "verified"

    approved_review = SupplierReview(
        id=uuid.uuid4(),
        supplier_id=sample_supplier.id,
        organization_id=admin_member.organization_id,
        legal_name=sample_supplier.name,
        checklist=verified_checklist,
    )

    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,  # approve_supplier lookup
        approved_review,  # get_or_create_review lookup
        sample_supplier,  # get_supplier_review supplier lookup
        approved_review,  # get_supplier_review review lookup
    ]
    mock_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = []

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        res = client.post(
            f"/api/suppliers/{sample_supplier.id}/approve",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json={"comments": "All compliance criteria verified successfully."},
        )
        assert res.status_code == 200
        assert sample_supplier.status == "approved"
        # Audit log verification
        audit_call = [call for call in mock_db.add.call_args_list if isinstance(call[0][0], SupplierAuditLog)]
        assert any(a[0][0].action == "approved" for a in audit_call)
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 6. Request Changes Decision Workflow
# ---------------------------------------------------------------------------

def test_request_changes_workflow(admin_member, sample_supplier):
    mock_db = MagicMock()
    review = SupplierReview(
        id=uuid.uuid4(),
        supplier_id=sample_supplier.id,
        organization_id=admin_member.organization_id,
        checklist=copy.deepcopy(DEFAULT_CHECKLIST),
    )

    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,
        review,
        sample_supplier,
        review,
    ]
    mock_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = []

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        # Empty reason rejected
        res_empty = client.post(
            f"/api/suppliers/{sample_supplier.id}/request-changes",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json={"reason": "  "},
        )
        assert res_empty.status_code == 422

        # Valid reason succeeds
        res = client.post(
            f"/api/suppliers/{sample_supplier.id}/request-changes",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json={"reason": "Please provide updated GST certificate showing correct legal entity name."},
        )
        assert res.status_code == 200
        assert sample_supplier.status == "changes_requested"
        assert review.outstanding_issues == "Please provide updated GST certificate showing correct legal entity name."
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 7. Reject Supplier Workflow (Preserves Record)
# ---------------------------------------------------------------------------

def test_reject_supplier_workflow(admin_member, sample_supplier):
    mock_db = MagicMock()
    review = SupplierReview(
        id=uuid.uuid4(),
        supplier_id=sample_supplier.id,
        organization_id=admin_member.organization_id,
        checklist=copy.deepcopy(DEFAULT_CHECKLIST),
    )

    mock_db.query.return_value.filter.return_value.first.side_effect = [
        sample_supplier,
        review,
        sample_supplier,
        review,
    ]
    mock_db.query.return_value.filter.return_value.order_by.return_value.all.return_value = []

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        res = client.post(
            f"/api/suppliers/{sample_supplier.id}/reject",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            json={"reason": "Vendor failed quality and financial credit assessment."},
        )
        assert res.status_code == 200
        assert sample_supplier.status == "rejected"
        # Confirm db.delete was NOT called
        assert not mock_db.delete.called
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 8. Tenant Isolation Guard
# ---------------------------------------------------------------------------

def test_tenant_isolation_blocks_cross_organization_review(admin_member, sample_supplier, other_org_id):
    mock_db = MagicMock()
    # Supplier lookup with admin_member.organization_id returns None because supplier belongs to other org
    mock_db.query.return_value.filter.return_value.first.return_value = None

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        res = client.get(
            f"/api/suppliers/{sample_supplier.id}/review",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
        )
        assert res.status_code == 404
        assert "Supplier not found in your organization" in res.json()["detail"]
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 9. Role-Based Access Control
# ---------------------------------------------------------------------------

def test_viewer_role_cannot_perform_review_actions(viewer_member, sample_supplier):
    app.dependency_overrides[get_current_membership] = lambda: viewer_member

    try:
        # Viewer cannot approve
        res_approve = client.post(
            f"/api/suppliers/{sample_supplier.id}/approve",
            headers={"X-Organization-ID": str(viewer_member.organization_id)},
            json={"comments": "Unauthorized"},
        )
        assert res_approve.status_code == 403

        # Viewer cannot reject
        res_reject = client.post(
            f"/api/suppliers/{sample_supplier.id}/reject",
            headers={"X-Organization-ID": str(viewer_member.organization_id)},
            json={"reason": "Unauthorized"},
        )
        assert res_reject.status_code == 403

        # Viewer cannot update review
        res_put = client.put(
            f"/api/suppliers/{sample_supplier.id}/review",
            headers={"X-Organization-ID": str(viewer_member.organization_id)},
            json={"legal_name": "New Name"},
        )
        assert res_put.status_code == 403
    finally:
        app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 10. Document Upload Validation
# ---------------------------------------------------------------------------

def test_document_upload_validation(admin_member, sample_supplier):
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = sample_supplier

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        # 1. Invalid file extension rejected
        bad_file = ("malicious.exe", io.BytesIO(b"binary data"), "application/x-msdownload")
        res_bad_ext = client.post(
            f"/api/suppliers/{sample_supplier.id}/documents",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            data={"document_type": "gst_certificate", "title": "Malicious Executable"},
            files={"file": bad_file},
        )
        assert res_bad_ext.status_code == 400
        assert "Unsupported file type" in res_bad_ext.json()["detail"]

        # 2. File size exceeding 10MB rejected
        oversized = ("huge_doc.pdf", io.BytesIO(b"x" * (11 * 1024 * 1024)), "application/pdf")
        res_oversized = client.post(
            f"/api/suppliers/{sample_supplier.id}/documents",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            data={"document_type": "gst_certificate", "title": "Oversized Document"},
            files={"file": oversized},
        )
        assert res_oversized.status_code == 400
        assert "File exceeds maximum allowed size" in res_oversized.json()["detail"]

        # 3. Valid PDF succeeds
        valid_pdf = ("valid_gst.pdf", io.BytesIO(b"%PDF-1.4 sample content"), "application/pdf")
        res_valid = client.post(
            f"/api/suppliers/{sample_supplier.id}/documents",
            headers={"X-Organization-ID": str(admin_member.organization_id)},
            data={"document_type": "gst_certificate", "title": "GST Certificate"},
            files={"file": valid_pdf},
        )
        assert res_valid.status_code == 201
        assert res_valid.json()["title"] == "GST Certificate"
        assert res_valid.json()["verification_status"] == "verified"
    finally:
        app.dependency_overrides.clear()



# ---------------------------------------------------------------------------
# 11. Real SQLAlchemy Session Persistence & Regression Suite
# ---------------------------------------------------------------------------


def _make_real_sqlite_session_factory():
    from sqlalchemy import create_engine
    from sqlalchemy.dialects.postgresql import JSONB
    from sqlalchemy.ext.compiler import compiles
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    from app.models.organization import Organization

    # Compile PostgreSQL JSONB as SQLite JSON in-process for ORM dirty-tracking tests
    @compiles(JSONB, "sqlite")
    def _compile_jsonb_sqlite(type_, compiler, **kw):
        return "JSON"

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    # Strip PostgreSQL-specific server_defaults (gen_random_uuid, NOW, jsonb casts) for SQLite DDL
    tables = [
        Organization.__table__,
        Supplier.__table__,
        SupplierReview.__table__,
        SupplierDocument.__table__,
        SupplierAuditLog.__table__,
    ]
    orig_defaults = []
    for tbl in tables:
        for col in tbl.columns:
            orig_defaults.append((col, col.server_default))
            col.server_default = None

    try:
        for tbl in tables:
            tbl.create(bind=engine)
    finally:
        for col, sd in orig_defaults:
            col.server_default = sd

    return sessionmaker(bind=engine, autocommit=False, autoflush=False), engine


@pytest.fixture
def sqlite_verification_env(admin_member):
    SessionLocal, engine = _make_real_sqlite_session_factory()
    from app.models.organization import Organization

    org_id = admin_member.organization_id
    sup_id = uuid.uuid4()

    with SessionLocal() as s:
        s.add(Organization(id=org_id, name="Acme Org", slug=f"acme-{str(org_id)[:8]}"))
        s.add(
            Supplier(
                id=sup_id,
                organization_id=org_id,
                name="Precision Valves Corp",
                email="compliance@precision.example",
                gst_number="27AABCP9999K1Z2",
                status="pending",
            )
        )
        s.commit()

    def _override_db():
        # Fresh SQLAlchemy Session per HTTP request (mimics production PostgreSQL sessions!)
        db = SessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = _override_db

    yield {
        "SessionLocal": SessionLocal,
        "org_id": org_id,
        "supplier_id": sup_id,
    }

    app.dependency_overrides.clear()
    engine.dispose()


def test_real_session_save_progress_persists_checklist_and_reopen_reloads_and_approves(sqlite_verification_env):
    sup_id = sqlite_verification_env["supplier_id"]
    headers = {"X-Organization-ID": str(sqlite_verification_env["org_id"])}

    # 1. Open modal -> GET initializes pending checklist
    get1 = client.get(f"/api/suppliers/{sup_id}/review", headers=headers)
    assert get1.status_code == 200
    assert all(
        item["status"] == "pending"
        for item in get1.json()["checklist"]
        if item["is_mandatory"]
    )

    # 2. Save Progress with all 5 mandatory checks verified
    mandatory_keys = [
        "company_identity",
        "contact_info",
        "business_registration",
        "tax_info",
        "documents_reviewed",
    ]
    put_res = client.put(
        f"/api/suppliers/{sup_id}/review",
        headers=headers,
        json={
            "checklist": [
                {"key": k, "status": "verified", "notes": f"Verified {k}"}
                for k in mandatory_keys
            ]
        },
    )
    assert put_res.status_code == 200

    # 3. Reopen modal (fresh HTTP request -> new SQLAlchemy Session!) -> must load verified values
    get2 = client.get(f"/api/suppliers/{sup_id}/review", headers=headers)
    assert get2.status_code == 200
    reloaded = {item["key"]: item for item in get2.json()["checklist"]}
    for k in mandatory_keys:
        assert reloaded[k]["status"] == "verified", f"Expected persisted 'verified' for {k}, got {reloaded[k]['status']}"
        assert reloaded[k]["notes"] == f"Verified {k}"

    # 4. Approve Supplier succeeds (200)
    app_res = client.post(
        f"/api/suppliers/{sup_id}/approve",
        headers=headers,
        json={"comments": "All 5 checks verified and persisted."},
    )
    assert app_res.status_code == 200, app_res.text
    assert app_res.json()["supplier_status"] == "approved"


@pytest.mark.parametrize(
    "incomplete_key,bad_status,expected_label",
    [
        ("tax_info", "pending", "Tax information verified"),
        ("documents_reviewed", "pending", "Required documents reviewed"),
        ("company_identity", "failed", "Company identity verified"),
        ("contact_info", "failed", "Contact information verified"),
        ("business_registration", "pending", "Business registration verified"),
    ],
)
def test_real_session_blocks_approval_when_any_mandatory_check_pending_or_failed(
    sqlite_verification_env,
    incomplete_key,
    bad_status,
    expected_label,
):
    sup_id = sqlite_verification_env["supplier_id"]
    headers = {"X-Organization-ID": str(sqlite_verification_env["org_id"])}

    mandatory_keys = [
        "company_identity",
        "contact_info",
        "business_registration",
        "tax_info",
        "documents_reviewed",
    ]
    client.put(
        f"/api/suppliers/{sup_id}/review",
        headers=headers,
        json={
            "checklist": [
                {"key": k, "status": bad_status if k == incomplete_key else "verified"}
                for k in mandatory_keys
            ]
        },
    )

    res = client.post(f"/api/suppliers/{sup_id}/approve", headers=headers, json={})
    assert res.status_code == 400
    assert expected_label in res.json()["detail"]


def test_real_session_unsaved_changes_cannot_approve(sqlite_verification_env):
    sup_id = sqlite_verification_env["supplier_id"]
    headers = {"X-Organization-ID": str(sqlite_verification_env["org_id"])}

    # Simulate unsaved frontend state: GET initialized review as pending, user never called PUT /review
    client.get(f"/api/suppliers/{sup_id}/review", headers=headers)
    res = client.post(f"/api/suppliers/{sup_id}/approve", headers=headers, json={})
    assert res.status_code == 400
    assert "Tax information verified" in res.json()["detail"]
    assert "Required documents reviewed" in res.json()["detail"]


def test_real_session_na_policy_and_corrupted_partial_checklist_guard(sqlite_verification_env):
    sup_id = sqlite_verification_env["supplier_id"]
    headers = {"X-Organization-ID": str(sqlite_verification_env["org_id"])}

    # Invalid checklist status rejected by Pydantic (422)
    invalid_res = client.put(
        f"/api/suppliers/{sup_id}/review",
        headers=headers,
        json={"checklist": [{"key": "tax_info", "status": "waived"}]},
    )
    assert invalid_res.status_code == 422

    # Partial DB checklist missing tax_info / documents_reviewed still rejected on approve
    client.get(f"/api/suppliers/{sup_id}/review", headers=headers)
    with sqlite_verification_env["SessionLocal"]() as s:
        rev = s.query(SupplierReview).filter(SupplierReview.supplier_id == sup_id).first()
        rev.checklist = [{"key": "company_identity", "label": "Company identity verified", "status": "verified", "is_mandatory": True}]
        s.commit()

    partial_block = client.post(f"/api/suppliers/{sup_id}/approve", headers=headers, json={})
    assert partial_block.status_code == 400
    assert "Tax information verified" in partial_block.json()["detail"]

    # Policy: Mandatory checks accept verified + not_applicable (N/A); optional checks left pending/failed do not block
    put_na = client.put(
        f"/api/suppliers/{sup_id}/review",
        headers=headers,
        json={
            "checklist": [
                {"key": "company_identity", "status": "verified"},
                {"key": "contact_info", "status": "verified"},
                {"key": "business_registration", "status": "verified"},
                {"key": "tax_info", "status": "verified"},
                {"key": "documents_reviewed", "status": "not_applicable", "notes": "Exempt under MSME category"},
                {"key": "certifications", "status": "pending"},
                {"key": "banking_details", "status": "failed"},
            ]
        },
    )
    assert put_na.status_code == 200

    approve_na = client.post(f"/api/suppliers/{sup_id}/approve", headers=headers, json={})
    assert approve_na.status_code == 200, approve_na.text
    assert approve_na.json()["supplier_status"] == "approved"
