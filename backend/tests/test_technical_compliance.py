"""
Tests for Phase 5 Sprint 1, Task 1.2: Deterministic Technical Compliance Evaluation.

Covers:
1. evaluate_technical_compliance service function
   - Fully compliant quotations
   - Mandatory specification mismatches (disqualification)
   - Mandatory specification missing (disqualification)
   - Optional specification mismatches (partially compliant, eligible)
   - Missing specification handling
   - Quantity mismatch & unit incompatibility
   - Empty purchase request specifications (not_comparable)
   - Missing or unanalyzed quotation data (not_evaluable)
   - Multi-item matching logic (title match vs fallback)
   - Purity / non-destructive check (analysis_result unaffected)
2. API route POST /api/quotations/{id}/evaluate-compliance
   - Success response and DB persistence
   - Disqualified quotation response
   - Unanalyzed quotation 400 error
   - 404 for missing quotation or purchase request
   - Multi-tenant organization isolation
"""

import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.models.quotation import Quotation
from app.models.purchase_request import PurchaseRequest
from app.models.organization_member import OrganizationMember
from app.services.technical_compliance import evaluate_technical_compliance


client = TestClient(app)


# ---------------------------------------------------------------------------
# Fixtures & Helpers
# ---------------------------------------------------------------------------

@pytest.fixture
def org_id():
    return uuid.uuid4()


@pytest.fixture
def user_id():
    return uuid.uuid4()


@pytest.fixture
def admin_member(org_id, user_id):
    m = MagicMock(spec=OrganizationMember)
    m.organization_id = org_id
    m.user_id = user_id
    m.role = "admin"
    return m


def make_pr(
    title: str = "Stainless Steel Seamless Pipes",
    specs: dict | None = None,
    pr_id: uuid.UUID | None = None,
    org_id: uuid.UUID | None = None,
):
    pr = MagicMock(spec=PurchaseRequest)
    pr.id = pr_id or uuid.uuid4()
    pr.organization_id = org_id or uuid.uuid4()
    pr.title = title
    pr.specifications = specs if specs is not None else {
        "!Material": "SS 316",
        "!Grade": "Schedule 40",
        "Finish": "Polished",
        "Quantity": 100,
        "Unit": "meters",
    }
    return pr


def make_quotation(
    items: list[dict] | None = None,
    analysis_status: str = "completed",
    has_analysis_result: bool = True,
    q_id: uuid.UUID | None = None,
    pr_id: uuid.UUID | None = None,
    org_id: uuid.UUID | None = None,
):
    q = MagicMock(spec=Quotation)
    q.id = q_id or uuid.uuid4()
    q.purchase_request_id = pr_id or uuid.uuid4()
    q.organization_id = org_id or uuid.uuid4()
    q.analysis_status = analysis_status
    q.evaluation_status = "not_evaluated"
    q.evaluation_result = None
    q.evaluated_at = None

    if items is None:
        items = [{
            "product_name": "Stainless Steel Seamless Pipe SS 316",
            "quantity": 100,
            "unit": "meters",
            "unit_price": 50.0,
            "line_total": 5000.0,
            "specifications": [
                {"name": "Material", "value": "SS 316"},
                {"name": "Grade", "value": "Schedule 40"},
                {"name": "Finish", "value": "Polished"},
            ],
        }]

    if has_analysis_result:
        q.analysis_result = {
            "model": "gemini-2.5-flash",
            "extraction": {
                "supplier_name": "Apex Steels Pvt Ltd",
                "total_amount": 5000.0,
                "currency": "USD",
                "items": items,
            },
        }
    else:
        q.analysis_result = None

    return q


# ---------------------------------------------------------------------------
# Unit Tests: evaluate_technical_compliance
# ---------------------------------------------------------------------------

def test_fully_compliant_quotation():
    """All mandatory and optional specs match perfectly."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "!Grade": "Schedule 40",
            "Finish": "Polished",
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "Stainless Steel Seamless Pipe SS 316",
            "quantity": 100,
            "unit": "meters",
            "specifications": [
                {"name": "Material", "value": "SS 316"},
                {"name": "Grade", "value": "Schedule 40"},
                {"name": "Finish", "value": "Polished"},
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["overall_status"] == "compliant"
    assert result["is_eligible_for_ranking"] is True
    assert result["is_disqualified"] is False
    assert len(result["disqualification_reasons"]) == 0
    assert result["matched"] == 3
    assert result["mismatched"] == 0
    assert result["missing"] == 0
    assert result["match_percentage"] == 100.0
    assert result["mandatory_match_percentage"] == 100.0
    assert result["has_mandatory_specs"] is True
    assert result["mandatory_specs_count"] == 2
    assert result["optional_specs_count"] == 1


def test_mandatory_spec_mismatch_disqualifies():
    """Mismatched mandatory spec (!Material) causes disqualification and non_compliant status."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "Finish": "Polished",
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "Mild Steel Pipe",
            "specifications": [
                {"name": "Material", "value": "Carbon Steel"},
                {"name": "Finish", "value": "Polished"},
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["overall_status"] == "non_compliant"
    assert result["is_disqualified"] is True
    assert result["is_eligible_for_ranking"] is False
    assert len(result["disqualification_reasons"]) >= 1
    assert any("Material" in r for r in result["disqualification_reasons"])


def test_mandatory_spec_missing_disqualifies():
    """Missing mandatory spec (!Grade not quoted) disqualifies the quotation."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "!Grade": "Schedule 40",
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "SS 316 Pipe",
            "specifications": [
                {"name": "Material", "value": "SS 316"},
                # Grade is omitted
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["overall_status"] == "non_compliant"
    assert result["is_disqualified"] is True
    assert result["is_eligible_for_ranking"] is False
    assert any("Grade" in r and "missing" in r.lower() for r in result["disqualification_reasons"])


def test_optional_spec_mismatch_does_not_disqualify():
    """Mismatched optional spec results in partially_compliant, NOT disqualified."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "Finish": "Mirror",       # optional spec
            "Color": "Silver",        # optional spec
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "SS 316 Pipe",
            "specifications": [
                {"name": "Material", "value": "SS 316"},
                {"name": "Finish", "value": "Matte"},  # mismatch
                {"name": "Color", "value": "Silver"},   # match
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["overall_status"] == "partially_compliant"
    assert result["is_disqualified"] is False
    assert result["is_eligible_for_ranking"] is True
    assert len(result["disqualification_reasons"]) == 0
    assert result["mismatched"] == 1
    assert result["matched"] == 2


def test_missing_specification_optional():
    """Missing optional specification increments missing count without disqualifying."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "Coating": "Anti-rust Epoxy",
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "SS 316 Pipe",
            "specifications": [
                {"name": "Material", "value": "SS 316"},
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["missing"] == 1
    assert result["is_disqualified"] is False
    assert result["is_eligible_for_ranking"] is True
    assert result["overall_status"] == "partially_compliant"


def test_quantity_mismatch():
    """Item-level quantity mismatch is detected."""
    pr = make_pr(
        specs={
            "!Material": "SS 316",
            "Quantity": 100,
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "SS 316 Pipe",
            "quantity": 50,  # quoted only 50
            "specifications": [
                {"name": "Material", "value": "SS 316"},
            ],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["mismatched"] >= 1
    # Quantity is optional in this PR, so not disqualified
    assert result["is_disqualified"] is False


def test_unit_incompatibility():
    """Item-level unit incompatibility is detected as mismatched."""
    pr = make_pr(
        specs={
            "Unit": "meters",
        }
    )
    quotation = make_quotation(
        items=[{
            "product_name": "Pipes",
            "unit": "kg",
            "specifications": [],
        }]
    )

    result = evaluate_technical_compliance(pr, quotation)

    assert result["mismatched"] == 1
    detail = result["spec_details"][0]
    assert detail["status"] == "mismatched"


def test_empty_purchase_request_specifications():
    """When PR has no specifications, status is not_comparable and warning is added."""
    pr = make_pr(specs={})
    quotation = make_quotation()

    result = evaluate_technical_compliance(pr, quotation)

    assert result["overall_status"] == "not_comparable"
    assert result["total_specs"] == 0
    assert len(result["warnings"]) > 0


def test_missing_quotation_extraction_data():
    """Unanalyzed quotation returns not_evaluable status gracefully."""
    pr = make_pr()
    q_unanalyzed = make_quotation(analysis_status="not_analyzed", has_analysis_result=False)

    result = evaluate_technical_compliance(pr, q_unanalyzed)

    assert result["overall_status"] == "not_evaluable"
    assert result["is_eligible_for_ranking"] is False
    assert "not been analyzed" in result["reason"]


def test_multiple_quotation_items_selects_correct_item():
    """When quotation has multiple line items, matches the item matching PR title."""
    pr = make_pr(
        title="Flange Blind",
        specs={
            "!Material": "Carbon Steel A105",
        }
    )
    items = [
        {
            "product_name": "Stainless Steel Pipe",
            "specifications": [{"name": "Material", "value": "SS 316"}],
        },
        {
            "product_name": "Flange Blind Class 150",
            "specifications": [{"name": "Material", "value": "Carbon Steel A105"}],
        },
    ]
    quotation = make_quotation(items=items)

    result = evaluate_technical_compliance(pr, quotation)

    assert result["item_selection_method"] == "title_match"
    assert "Flange Blind" in result["matched_item"]["product_name"]
    assert result["overall_status"] == "compliant"


def test_multiple_items_fallback_to_first():
    """When no item matches PR title, falls back to first item."""
    pr = make_pr(
        title="Completely Unrelated Title XYZ",
        specs={"!Material": "Copper"}
    )
    items = [
        {"product_name": "Item A", "specifications": [{"name": "Material", "value": "Copper"}]},
        {"product_name": "Item B", "specifications": [{"name": "Material", "value": "Iron"}]},
    ]
    quotation = make_quotation(items=items)

    result = evaluate_technical_compliance(pr, quotation)

    assert result["item_selection_method"] == "first_item"
    assert result["matched_item"]["product_name"] == "Item A"


def test_existing_quotation_analysis_unaffected():
    """Evaluating technical compliance does not mutate or overwrite analysis_result."""
    pr = make_pr()
    quotation = make_quotation()
    original_analysis = dict(quotation.analysis_result)

    result = evaluate_technical_compliance(pr, quotation)

    assert result is not None
    assert quotation.analysis_result == original_analysis
    assert quotation.analysis_status == "completed"


# ---------------------------------------------------------------------------
# API Route Tests: POST /api/quotations/{id}/evaluate-compliance
# ---------------------------------------------------------------------------

def test_api_evaluate_compliance_success(org_id, admin_member):
    """Calling POST /api/quotations/{id}/evaluate-compliance evaluates and persists result."""
    q_id = uuid.uuid4()
    pr_id = uuid.uuid4()

    mock_pr = make_pr(pr_id=pr_id, org_id=org_id)
    mock_quotation = make_quotation(q_id=q_id, pr_id=pr_id, org_id=org_id)

    mock_db = MagicMock()

    def query_filter_side_effect(model):
        query_mock = MagicMock()
        if model == Quotation:
            query_mock.filter.return_value.first.return_value = mock_quotation
        elif model == PurchaseRequest:
            query_mock.filter.return_value.first.return_value = mock_pr
        else:
            query_mock.filter.return_value.first.return_value = None
        return query_mock

    mock_db.query.side_effect = query_filter_side_effect

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/quotations/{q_id}/evaluate-compliance")

        assert response.status_code == 200
        data = response.json()
        assert data["evaluation_status"] == "evaluated"
        assert "evaluation" in data
        assert data["evaluation"]["overall_status"] in ["compliant", "partially_compliant", "non_compliant"]
        assert mock_quotation.evaluation_status == "evaluated"
        assert mock_quotation.evaluation_result is not None
        assert mock_quotation.evaluated_at is not None
        mock_db.commit.assert_called()
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_compliance_unanalyzed_returns_400(org_id, admin_member):
    """Calling evaluate-compliance on unanalyzed quotation returns 400 Bad Request."""
    q_id = uuid.uuid4()
    pr_id = uuid.uuid4()

    mock_pr = make_pr(pr_id=pr_id, org_id=org_id)
    mock_quotation = make_quotation(
        q_id=q_id, pr_id=pr_id, org_id=org_id,
        analysis_status="not_analyzed",
        has_analysis_result=False,
    )

    mock_db = MagicMock()

    def query_filter_side_effect(model):
        query_mock = MagicMock()
        if model == Quotation:
            query_mock.filter.return_value.first.return_value = mock_quotation
        elif model == PurchaseRequest:
            query_mock.filter.return_value.first.return_value = mock_pr
        return query_mock

    mock_db.query.side_effect = query_filter_side_effect

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/quotations/{q_id}/evaluate-compliance")
        assert response.status_code == 400
        assert "analyzed before" in response.json()["detail"].lower()
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_compliance_quotation_not_found_returns_404(org_id, admin_member):
    """Returns 404 if quotation does not exist in org."""
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = None

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/quotations/{uuid.uuid4()}/evaluate-compliance")
        assert response.status_code == 404
        assert "Quotation not found" in response.json()["detail"]
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_compliance_org_isolation(org_id, admin_member):
    """Cannot evaluate quotation belonging to another organization."""
    other_org_id = uuid.uuid4()
    q_id = uuid.uuid4()

    mock_db = MagicMock()
    # Filter returns None because org_id does not match
    mock_db.query.return_value.filter.return_value.first.return_value = None

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/quotations/{q_id}/evaluate-compliance")
        assert response.status_code == 404
    finally:
        app.dependency_overrides.clear()
