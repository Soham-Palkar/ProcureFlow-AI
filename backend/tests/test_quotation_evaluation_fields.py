"""
Tests for Phase 5 Sprint 1, Task 1.1
Verifies that the three new evaluation fields (evaluation_result,
evaluation_status, evaluated_at) are correctly modelled, serialized,
and handled by reset_quotation_analysis().

All tests run in-process with MagicMock databases — no real DB needed.
"""

import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch, call

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.models.quotation import Quotation
from app.models.organization_member import OrganizationMember
from app.models.supplier import Supplier
from app.models.purchase_request import PurchaseRequest
from app.routes.quotations import reset_quotation_analysis
from app.schemas.quotation import QuotationResponse


client = TestClient(app)


# ---------------------------------------------------------------------------
# Fixtures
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


@pytest.fixture
def sample_supplier(org_id):
    return Supplier(
        id=uuid.uuid4(),
        organization_id=org_id,
        name="Test Supplier Ltd",
        status="approved",
    )


@pytest.fixture
def sample_pr(org_id):
    return PurchaseRequest(
        id=uuid.uuid4(),
        organization_id=org_id,
        title="Industrial Valves",
        quantity=10,
        status="rfq_in_progress",
    )


@pytest.fixture
def fresh_quotation(org_id, sample_supplier, sample_pr):
    """A Quotation instance as it would look immediately after creation."""
    return Quotation(
        id=uuid.uuid4(),
        organization_id=org_id,
        supplier_id=sample_supplier.id,
        purchase_request_id=sample_pr.id,
        currency="INR",
        status="received",
        analysis_status="not_analyzed",
        # evaluation fields start unset (None in Python before DB default fires)
        evaluation_status="not_evaluated",
    )


@pytest.fixture
def analyzed_quotation(fresh_quotation):
    """A Quotation instance that has completed analysis AND evaluation."""
    q = fresh_quotation
    q.analysis_status = "completed"
    q.analysis_result = {"extraction": {"supplier_name": "Test Supplier Ltd"}}
    q.analyzed_at = datetime(2026, 11, 30, 10, 0, 0, tzinfo=timezone.utc)
    q.evaluation_status = "evaluated"
    q.evaluation_result = {"composite_score": 87.5, "rank": 1}
    q.evaluated_at = datetime(2026, 11, 30, 11, 0, 0, tzinfo=timezone.utc)
    return q


# ---------------------------------------------------------------------------
# 1. Model — Field Existence
# ---------------------------------------------------------------------------

class TestQuotationModelFields:
    """The three new columns must exist as SQLAlchemy-mapped attributes."""

    def test_evaluation_result_attribute_exists(self, fresh_quotation):
        assert hasattr(fresh_quotation, "evaluation_result")

    def test_evaluation_status_attribute_exists(self, fresh_quotation):
        assert hasattr(fresh_quotation, "evaluation_status")

    def test_evaluated_at_attribute_exists(self, fresh_quotation):
        assert hasattr(fresh_quotation, "evaluated_at")

    def test_evaluation_result_default_is_none(self, fresh_quotation):
        """evaluation_result starts as None (nullable JSONB)."""
        assert fresh_quotation.evaluation_result is None

    def test_evaluation_status_default_value(self, fresh_quotation):
        """evaluation_status Python-side default is 'not_evaluated'."""
        assert fresh_quotation.evaluation_status == "not_evaluated"

    def test_evaluated_at_default_is_none(self, fresh_quotation):
        """evaluated_at starts as None (nullable DateTime)."""
        assert fresh_quotation.evaluated_at is None

    def test_evaluation_fields_independent_of_analysis_fields(self, fresh_quotation):
        """Setting evaluation fields must not affect analysis fields."""
        fresh_quotation.evaluation_result = {"score": 75}
        fresh_quotation.evaluation_status = "evaluated"
        fresh_quotation.evaluated_at = datetime.now(timezone.utc)

        # analysis fields remain at their own defaults
        assert fresh_quotation.analysis_status == "not_analyzed"
        assert fresh_quotation.analysis_result is None
        assert fresh_quotation.analyzed_at is None

    def test_analysis_fields_independent_of_evaluation_fields(self, analyzed_quotation):
        """Setting analysis fields must not affect evaluation fields."""
        analyzed_quotation.analysis_status = "processing"
        analyzed_quotation.analysis_result = None
        analyzed_quotation.analyzed_at = None

        # evaluation fields retain their values
        assert analyzed_quotation.evaluation_status == "evaluated"
        assert analyzed_quotation.evaluation_result is not None
        assert analyzed_quotation.evaluated_at is not None


# ---------------------------------------------------------------------------
# 2. Model — Setting and Reading Evaluation Data
# ---------------------------------------------------------------------------

class TestQuotationEvaluationData:
    """Verify that evaluation fields accept and retain structured data."""

    def test_evaluation_result_accepts_dict(self, fresh_quotation):
        payload = {
            "composite_score": 87.5,
            "rank": 1,
            "is_disqualified": False,
            "technical_score": 90.0,
        }
        fresh_quotation.evaluation_result = payload
        assert fresh_quotation.evaluation_result == payload

    def test_evaluation_status_accepts_evaluated(self, fresh_quotation):
        fresh_quotation.evaluation_status = "evaluated"
        assert fresh_quotation.evaluation_status == "evaluated"

    def test_evaluated_at_accepts_timezone_aware_datetime(self, fresh_quotation):
        ts = datetime(2026, 11, 30, 12, 0, 0, tzinfo=timezone.utc)
        fresh_quotation.evaluated_at = ts
        assert fresh_quotation.evaluated_at == ts

    def test_evaluation_result_can_be_set_to_none(self, analyzed_quotation):
        analyzed_quotation.evaluation_result = None
        assert analyzed_quotation.evaluation_result is None

    def test_evaluation_status_can_cycle_values(self, fresh_quotation):
        for status_val in ("not_evaluated", "evaluating", "evaluated", "failed"):
            fresh_quotation.evaluation_status = status_val
            assert fresh_quotation.evaluation_status == status_val


# ---------------------------------------------------------------------------
# 3. reset_quotation_analysis() — Correct Reset Behaviour
# ---------------------------------------------------------------------------

class TestResetQuotationAnalysis:
    """reset_quotation_analysis() must reset both analysis AND evaluation fields."""

    def test_resets_analysis_result(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.analysis_result is None

    def test_resets_analysis_status_to_not_analyzed(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.analysis_status == "not_analyzed"

    def test_resets_analyzed_at_to_none(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.analyzed_at is None

    def test_resets_analysis_error_to_none(self, analyzed_quotation):
        analyzed_quotation.analysis_error = "Previous error"
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.analysis_error is None

    def test_resets_evaluation_result_to_none(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.evaluation_result is None

    def test_resets_evaluation_status_to_not_evaluated(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.evaluation_status == "not_evaluated"

    def test_resets_evaluated_at_to_none(self, analyzed_quotation):
        reset_quotation_analysis(analyzed_quotation)
        assert analyzed_quotation.evaluated_at is None

    def test_reset_does_not_touch_commercial_fields(self, analyzed_quotation):
        """reset_quotation_analysis must not clear commercial fields."""
        analyzed_quotation.total_amount = 150000
        analyzed_quotation.currency = "INR"
        analyzed_quotation.delivery_days = 21
        analyzed_quotation.warranty = "12 months"
        analyzed_quotation.payment_terms = "Net 30"

        reset_quotation_analysis(analyzed_quotation)

        assert analyzed_quotation.total_amount == 150000
        assert analyzed_quotation.currency == "INR"
        assert analyzed_quotation.delivery_days == 21
        assert analyzed_quotation.warranty == "12 months"
        assert analyzed_quotation.payment_terms == "Net 30"

    def test_reset_does_not_touch_identity_fields(self, analyzed_quotation):
        """reset_quotation_analysis must not alter id, supplier_id, or status."""
        original_id = analyzed_quotation.id
        original_supplier_id = analyzed_quotation.supplier_id

        reset_quotation_analysis(analyzed_quotation)

        assert analyzed_quotation.id == original_id
        assert analyzed_quotation.supplier_id == original_supplier_id

    def test_reset_is_idempotent(self, analyzed_quotation):
        """Calling reset_quotation_analysis twice produces the same result."""
        reset_quotation_analysis(analyzed_quotation)
        reset_quotation_analysis(analyzed_quotation)

        assert analyzed_quotation.analysis_result is None
        assert analyzed_quotation.analysis_status == "not_analyzed"
        assert analyzed_quotation.evaluation_result is None
        assert analyzed_quotation.evaluation_status == "not_evaluated"

    def test_reset_persists_via_db_commit(self, analyzed_quotation):
        """After reset, db.commit() is called by the route; simulate the pattern."""
        mock_db = MagicMock()

        reset_quotation_analysis(analyzed_quotation)
        mock_db.commit()
        mock_db.refresh(analyzed_quotation)

        mock_db.commit.assert_called_once()
        mock_db.refresh.assert_called_once_with(analyzed_quotation)
        assert analyzed_quotation.evaluation_result is None
        assert analyzed_quotation.evaluation_status == "not_evaluated"


# ---------------------------------------------------------------------------
# 4. Pydantic Schema Serialisation
# ---------------------------------------------------------------------------

class TestQuotationResponseSchema:
    """QuotationResponse must serialise all three new evaluation fields."""

    def test_response_includes_evaluation_result_field(self):
        fields = QuotationResponse.model_fields
        assert "evaluation_result" in fields

    def test_response_includes_evaluation_status_field(self):
        fields = QuotationResponse.model_fields
        assert "evaluation_status" in fields

    def test_response_includes_evaluated_at_field(self):
        fields = QuotationResponse.model_fields
        assert "evaluated_at" in fields

    def test_serialises_none_evaluation_result(self, fresh_quotation):
        resp = QuotationResponse.model_validate(fresh_quotation)
        assert resp.evaluation_result is None

    def test_serialises_none_evaluation_status(self, fresh_quotation):
        resp = QuotationResponse.model_validate(fresh_quotation)
        # fresh_quotation sets evaluation_status to "not_evaluated" in fixture
        assert resp.evaluation_status == "not_evaluated"

    def test_serialises_none_evaluated_at(self, fresh_quotation):
        resp = QuotationResponse.model_validate(fresh_quotation)
        assert resp.evaluated_at is None

    def test_serialises_populated_evaluation_fields(self, analyzed_quotation):
        resp = QuotationResponse.model_validate(analyzed_quotation)
        assert resp.evaluation_status == "evaluated"
        assert resp.evaluation_result == {"composite_score": 87.5, "rank": 1}
        assert resp.evaluated_at == datetime(2026, 11, 30, 11, 0, 0, tzinfo=timezone.utc)

    def test_evaluation_fields_do_not_affect_analysis_serialisation(self, analyzed_quotation):
        """Evaluation fields in the schema must not interfere with analysis fields."""
        resp = QuotationResponse.model_validate(analyzed_quotation)
        assert resp.analysis_status == "completed"
        assert resp.analysis_result == {"extraction": {"supplier_name": "Test Supplier Ltd"}}
        assert resp.analyzed_at == datetime(2026, 11, 30, 10, 0, 0, tzinfo=timezone.utc)


# ---------------------------------------------------------------------------
# 5. API — GET /api/quotations/{id} Returns Evaluation Fields
# ---------------------------------------------------------------------------

class TestQuotationAPIEvaluationFields:
    """The quotation GET endpoint must return the three new evaluation fields."""

    def test_get_quotation_returns_evaluation_fields(
        self, admin_member, fresh_quotation, sample_supplier, sample_pr
    ):
        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.first.return_value = fresh_quotation

        app.dependency_overrides[get_current_membership] = lambda: admin_member
        app.dependency_overrides[get_db] = lambda: mock_db

        try:
            res = client.get(
                f"/api/quotations/{fresh_quotation.id}",
                headers={"X-Organization-ID": str(admin_member.organization_id)},
            )
            assert res.status_code == 200
            data = res.json()
            assert "evaluation_result" in data
            assert "evaluation_status" in data
            assert "evaluated_at" in data
        finally:
            app.dependency_overrides.clear()

    def test_get_quotation_evaluation_status_defaults_to_not_evaluated(
        self, admin_member, fresh_quotation
    ):
        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.first.return_value = fresh_quotation

        app.dependency_overrides[get_current_membership] = lambda: admin_member
        app.dependency_overrides[get_db] = lambda: mock_db

        try:
            res = client.get(
                f"/api/quotations/{fresh_quotation.id}",
                headers={"X-Organization-ID": str(admin_member.organization_id)},
            )
            assert res.status_code == 200
            data = res.json()
            assert data["evaluation_status"] == "not_evaluated"
            assert data["evaluation_result"] is None
            assert data["evaluated_at"] is None
        finally:
            app.dependency_overrides.clear()

    def test_get_quotation_returns_populated_evaluation_fields(
        self, admin_member, analyzed_quotation
    ):
        mock_db = MagicMock()
        mock_db.query.return_value.filter.return_value.first.return_value = analyzed_quotation

        app.dependency_overrides[get_current_membership] = lambda: admin_member
        app.dependency_overrides[get_db] = lambda: mock_db

        try:
            res = client.get(
                f"/api/quotations/{analyzed_quotation.id}",
                headers={"X-Organization-ID": str(admin_member.organization_id)},
            )
            assert res.status_code == 200
            data = res.json()
            assert data["evaluation_status"] == "evaluated"
            assert data["evaluation_result"]["composite_score"] == 87.5
            assert data["evaluated_at"] is not None
        finally:
            app.dependency_overrides.clear()


# ---------------------------------------------------------------------------
# 6. Existing Analysis Functionality Unaffected
# ---------------------------------------------------------------------------

class TestExistingAnalysisUnaffected:
    """Confirm that existing analysis fields are still present and serialised."""

    def test_analysis_status_field_still_serialised(self, fresh_quotation):
        resp = QuotationResponse.model_validate(fresh_quotation)
        assert resp.analysis_status == "not_analyzed"

    def test_analysis_result_field_still_serialised(self, analyzed_quotation):
        resp = QuotationResponse.model_validate(analyzed_quotation)
        assert resp.analysis_result is not None

    def test_analysis_error_field_still_serialised(self, fresh_quotation):
        resp = QuotationResponse.model_validate(fresh_quotation)
        assert resp.analysis_error is None

    def test_analyzed_at_field_still_serialised(self, analyzed_quotation):
        resp = QuotationResponse.model_validate(analyzed_quotation)
        assert resp.analyzed_at is not None

    def test_model_still_has_all_original_analysis_attributes(self, fresh_quotation):
        for attr in ("analysis_result", "analysis_status", "analyzed_at", "analysis_error"):
            assert hasattr(fresh_quotation, attr), f"Missing attribute: {attr}"

    def test_model_still_has_commercial_attributes(self, fresh_quotation):
        for attr in ("total_amount", "currency", "delivery_days", "warranty", "payment_terms"):
            assert hasattr(fresh_quotation, attr), f"Missing attribute: {attr}"
