"""
Comprehensive Regression & Unit Tests for Task 1.3 Review Corrections:
Deterministic Weighted Commercial Scoring & Quotation Ranking Engine.

Mandatory Regression Scenarios Tested:
1. Two quotations with complete data.
2. One quotation missing warranty (common exclusion).
3. One quotation missing payment terms (common exclusion).
4. Different currencies (common price exclusion).
5. All quotations missing the same criterion.
6. A quotation missing multiple criteria.
7. Common effective weights across every quotation (identical weights summing to 100).
8. Single eligible quotation ('single_bid' status, no fabricated baseline).
9. Multiple quotations where only one remains eligible (others disqualified -> 'single_bid').
10. Exact weighted score arithmetic audit: sum(score_c * (eff_wt_c / 100)) == weighted_score.
11. Equal scores and deterministic ties (price -> delivery -> created_at).
12. Disqualified lowest-price quotation cannot win or rank.
13. Preservation of Task 1.2 technical compliance and extraction data.
14. API integration & Role authorization (POST /api/purchase-requests/{id}/evaluate-quotations).
"""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.auth import get_current_membership
from app.database.connection import get_db
from app.models.quotation import Quotation
from app.models.purchase_request import PurchaseRequest
from app.models.organization_member import OrganizationMember
from app.services.quotation_scoring import (
    validate_scoring_weights,
    parse_warranty_months,
    evaluate_payment_terms,
    evaluate_and_rank_quotations,
    DEFAULT_SCORING_WEIGHTS,
)


client = TestClient(app)


# ---------------------------------------------------------------------------
# Helpers & Fixtures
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
def requester_member(org_id, user_id):
    m = MagicMock(spec=OrganizationMember)
    m.organization_id = org_id
    m.user_id = user_id
    m.role = "requester"
    return m


def make_pr(
    title: str = "Stainless Steel Seamless Pipes",
    quantity: int = 100,
    unit: str = "meters",
    specs: dict | None = None,
    pr_id: uuid.UUID | None = None,
    org_id: uuid.UUID | None = None,
):
    pr = MagicMock(spec=PurchaseRequest)
    pr.id = pr_id or uuid.uuid4()
    pr.organization_id = org_id or uuid.uuid4()
    pr.title = title
    pr.quantity = quantity
    pr.unit = unit
    pr.specifications = specs if specs is not None else {
        "!Material": "SS 316",
        "Grade": "Schedule 40",
    }
    return pr


def make_quotation(
    total_amount: float | Decimal | None = 10000.0,
    currency: str = "INR",
    delivery_days: int | None = 15,
    warranty: str | None = "12 months",
    payment_terms: str | None = "Net 30",
    is_disqualified: bool = False,
    is_eligible: bool = True,
    overall_status: str = "compliant",
    q_id: uuid.UUID | None = None,
    pr_id: uuid.UUID | None = None,
    org_id: uuid.UUID | None = None,
    supplier_id: uuid.UUID | None = None,
    spec_details: list | None = None,
    created_at: datetime | None = None,
):
    q = MagicMock(spec=Quotation)
    q.id = q_id or uuid.uuid4()
    q.supplier_id = supplier_id or uuid.uuid4()
    q.purchase_request_id = pr_id or uuid.uuid4()
    q.organization_id = org_id or uuid.uuid4()
    q.total_amount = Decimal(str(total_amount)) if total_amount is not None else None
    q.currency = currency
    q.delivery_days = delivery_days
    q.warranty = warranty
    q.payment_terms = payment_terms
    q.analysis_status = "completed"
    q.analysis_result = {
        "extraction": {
            "total_amount": float(total_amount) if total_amount is not None else None,
            "currency": currency,
            "delivery_days": delivery_days,
            "warranty": warranty,
            "payment_terms": payment_terms,
            "items": [{"product_name": "Pipes", "specifications": []}],
        }
    }
    q.created_at = created_at or datetime.now(timezone.utc)

    # Stored Task 1.2 technical compliance result
    q.evaluation_result = {
        "overall_status": overall_status,
        "is_eligible_for_ranking": is_eligible,
        "is_disqualified": is_disqualified,
        "disqualification_reasons": ["Mandatory specification mismatch"] if is_disqualified else [],
        "match_percentage": 100.0 if not is_disqualified else 50.0,
        "spec_details": spec_details or [],
        "total_specs": 2,
        "matched": 2 if not is_disqualified else 1,
        "mismatched": 0 if not is_disqualified else 1,
        "missing": 0,
        "not_comparable": 0,
    }
    q.evaluation_status = "evaluated"
    q.evaluated_at = datetime.now(timezone.utc)
    return q


# ===========================================================================
# 1. Weights Validation & Domain Parsers
# ===========================================================================

def test_validate_scoring_weights_defaults_and_custom():
    defaults = validate_scoring_weights()
    assert defaults["price"] == Decimal("40.0")
    assert defaults["delivery"] == Decimal("25.0")
    assert defaults["warranty"] == Decimal("15.0")
    assert defaults["payment_terms"] == Decimal("10.0")

    custom = validate_scoring_weights({"price": 50, "delivery": 30})
    assert custom["price"] == Decimal("50")
    assert custom["delivery"] == Decimal("30")
    assert custom["warranty"] == Decimal("15.0")

    with pytest.raises(ValueError, match="must be non-negative"):
        validate_scoring_weights({"price": -5})

    with pytest.raises(ValueError, match="must be greater than zero"):
        validate_scoring_weights({"price": 0, "delivery": 0, "warranty": 0, "payment_terms": 0})


@pytest.mark.parametrize("raw, expected", [
    ("12 months", Decimal("12.00")),
    ("1 year", Decimal("12.00")),
    ("2 years", Decimal("24.00")),
    ("2.5 yrs", Decimal("30.00")),
    ("0 months", Decimal("0.00")),
    ("no warranty", Decimal("0.00")),
    (None, None),
    ("Unknown warranty text", None),
])
def test_parse_warranty_months(raw, expected):
    assert parse_warranty_months(raw) == expected


@pytest.mark.parametrize("terms, expected_score", [
    ("Net 90", Decimal("100.00")),
    ("Net 60", Decimal("95.00")),
    ("Net 45", Decimal("90.00")),
    ("Net 30", Decimal("80.00")),
    ("Payment on delivery", Decimal("80.00")),
    ("Net 15", Decimal("70.00")),
    ("10% advance / 90% against delivery", Decimal("65.00")),
    ("20% advance / 80% against delivery", Decimal("55.00")),
    ("30% advance, balance 70% post delivery", Decimal("50.00")),
    ("50% advance / 50% post delivery", Decimal("35.00")),
    ("100% advance payment", Decimal("10.00")),
])
def test_evaluate_payment_terms(terms, expected_score):
    score, reason = evaluate_payment_terms(terms)
    assert score == expected_score


# ===========================================================================
# 2. Review Corrections: Common Effective Weights Regression Tests
# ===========================================================================

def test_regression_1_two_quotations_with_complete_data():
    """Two quotations with complete data: all 4 criteria active, common effective weights apply."""
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, warranty="2 years", payment_terms="Net 90")
    q2 = make_quotation(total_amount=20000.0, delivery_days=20, warranty="1 year", payment_terms="Net 30")

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert res["comparison_status"] == "competitive_evaluation"
    assert res["total_quotations"] == 2
    assert res["eligible_quotations"] == 2
    assert set(res["common_active_criteria"]) == {"price", "delivery", "warranty", "payment_terms"}

    # Common weights must sum to 100.0
    common_w = res["common_effective_weights"]
    assert round(sum(common_w.values()), 2) == 100.0

    # Both quotations must receive the exact same effective_weights
    w1 = res["quotations_evaluated"][q1.id]["commercial_evaluation"]["effective_weights"]
    w2 = res["quotations_evaluated"][q2.id]["commercial_evaluation"]["effective_weights"]
    assert w1 == common_w
    assert w2 == common_w

    # Q1 is better on all counts -> Rank 1
    assert res["recommended_quotation_id"] == str(q1.id)
    assert res["rankings"][0]["quotation_id"] == str(q1.id)
    assert res["rankings"][0]["rank"] == 1
    assert res["rankings"][1]["quotation_id"] == str(q2.id)
    assert res["rankings"][1]["rank"] == 2


def test_regression_2_one_quotation_missing_warranty():
    """
    CRITICAL FAIRNESS TEST:
    When quotation 2 is missing warranty, warranty is excluded from the comparison for BOTH quotations.
    Both quotations share the exact same active criteria (price, delivery, payment_terms)
    and identical effective weights summing to 100.0%.
    """
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, warranty="1 year", payment_terms="Net 30")
    q2 = make_quotation(total_amount=15000.0, delivery_days=15, warranty=None, payment_terms="Net 30")  # missing warranty

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert res["comparison_status"] == "competitive_evaluation"
    assert "warranty" not in res["common_active_criteria"]
    assert "warranty" in res["common_excluded_criteria"]

    # Common weights for price, delivery, payment_terms (40 + 25 + 10 = 75)
    # Renormalized to 100.0:
    common_w = res["common_effective_weights"]
    assert common_w["warranty"] == 0.0
    assert round(sum(common_w.values()), 2) == 100.0

    # Verify both quotations received identical effective weights
    w1 = res["quotations_evaluated"][q1.id]["commercial_evaluation"]["effective_weights"]
    w2 = res["quotations_evaluated"][q2.id]["commercial_evaluation"]["effective_weights"]
    assert w1 == common_w
    assert w2 == common_w

    # In quotation 1, warranty is NOT included in its weighted score even though it provided a warranty!
    q1_crit = res["quotations_evaluated"][q1.id]["commercial_evaluation"]["criteria"]["warranty"]
    assert q1_crit["included"] is False
    assert q1_crit["score"] is None
    assert "Excluded from comparison" in q1_crit["reason"]


def test_regression_3_one_quotation_missing_payment_terms():
    """When one quotation lacks recognized payment terms, payment terms is excluded for BOTH."""
    pr = make_pr()
    q1 = make_quotation(payment_terms="Net 30")
    q2 = make_quotation(payment_terms="Barter trade agreement")  # unrecognized

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert "payment_terms" not in res["common_active_criteria"]
    assert "payment_terms" in res["common_excluded_criteria"]

    common_w = res["common_effective_weights"]
    assert common_w["payment_terms"] == 0.0
    assert round(sum(common_w.values()), 2) == 100.0


def test_regression_4_different_currencies():
    """When quotations use different currencies (INR vs USD), price is excluded from comparison for ALL."""
    pr = make_pr()
    q1 = make_quotation(total_amount=100000.0, currency="INR")
    q2 = make_quotation(total_amount=1200.0, currency="USD")

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert "price" not in res["common_active_criteria"]
    assert "price" in res["common_excluded_criteria"]
    assert "differing currencies" in res["common_excluded_criteria"]["price"].lower()

    common_w = res["common_effective_weights"]
    assert common_w["price"] == 0.0


def test_regression_5_all_quotations_missing_the_same_criterion():
    """When all quotations lack delivery days, delivery is excluded and remaining criteria are active."""
    pr = make_pr()
    q1 = make_quotation(delivery_days=None)
    q2 = make_quotation(delivery_days=None)

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert "delivery" not in res["common_active_criteria"]
    assert "delivery" in res["common_excluded_criteria"]
    assert set(res["common_active_criteria"]) == {"price", "warranty", "payment_terms"}
    assert round(sum(res["common_effective_weights"].values()), 2) == 100.0


def test_regression_6_a_quotation_missing_multiple_criteria():
    """When one quotation lacks both warranty and payment terms, both are excluded for all."""
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, warranty="1 year", payment_terms="Net 30")
    q2 = make_quotation(total_amount=12000.0, delivery_days=15, warranty=None, payment_terms=None)

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert set(res["common_active_criteria"]) == {"price", "delivery"}
    assert "warranty" in res["common_excluded_criteria"]
    assert "payment_terms" in res["common_excluded_criteria"]

    # Active weights: price (40) and delivery (25) -> sum = 65
    # Price: 40/65 = 61.54%, Delivery: 25/65 = 38.46% -> sum = 100.0
    common_w = res["common_effective_weights"]
    assert round(sum(common_w.values()), 2) == 100.0
    assert common_w["price"] + common_w["delivery"] == 100.0


def test_regression_7_common_effective_weights_across_every_quotation():
    """Verify strictly identical effective weights across 3 competing quotations."""
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, warranty="12m", payment_terms="Net 30")
    q2 = make_quotation(total_amount=12000.0, delivery_days=12, warranty="12m", payment_terms="Net 30")
    q3 = make_quotation(total_amount=14000.0, delivery_days=15, warranty="12m", payment_terms="Net 30")

    res = evaluate_and_rank_quotations(pr, [q1, q2, q3])

    w_common = res["common_effective_weights"]
    w1 = res["quotations_evaluated"][q1.id]["commercial_evaluation"]["effective_weights"]
    w2 = res["quotations_evaluated"][q2.id]["commercial_evaluation"]["effective_weights"]
    w3 = res["quotations_evaluated"][q3.id]["commercial_evaluation"]["effective_weights"]

    assert w1 == w_common
    assert w2 == w_common
    assert w3 == w_common
    assert round(sum(w_common.values()), 2) == 100.0


# ===========================================================================
# 3. Review Corrections: Single Bid Handling Tests
# ===========================================================================

def test_regression_8_single_eligible_quotation():
    """
    CRITICAL SINGLE-BID TEST:
    When only one eligible quotation exists:
    - Comparison status is 'single_bid'.
    - No competitive baseline is fabricated.
    - Quotation is NOT scored as a competitive winner (weighted_score is None).
    - rank is None, is_recommended is False.
    - Raw commercial values are preserved.
    """
    pr = make_pr()
    q = make_quotation(total_amount=10000.0, delivery_days=10, warranty="1 year", payment_terms="Net 30")

    res = evaluate_and_rank_quotations(pr, [q])

    assert res["comparison_status"] == "single_bid"
    assert res["recommended_quotation_id"] is None
    assert any("Single eligible quotation" in w for w in res["warnings"])

    q_eval = res["quotations_evaluated"][q.id]
    assert q_eval["ranking"]["rank"] is None
    assert q_eval["ranking"]["is_recommended"] is False
    assert q_eval["ranking"]["comparison_status"] == "single_bid"
    assert q_eval["commercial_evaluation"]["status"] == "single_bid"
    assert q_eval["commercial_evaluation"]["weighted_score"] is None

    # Raw values preserved
    assert q_eval["commercial_evaluation"]["criteria"]["price"]["raw_value"] == "10000.0 INR"
    assert q_eval["commercial_evaluation"]["criteria"]["delivery"]["raw_value"] == 10


def test_regression_9_multiple_quotations_where_only_one_remains_eligible():
    """
    When multiple quotations exist but all except one are technically disqualified,
    the sole remaining eligible quotation is treated as 'single_bid' for competitive scoring.
    """
    pr = make_pr()
    q_disq1 = make_quotation(is_disqualified=True, is_eligible=False)
    q_disq2 = make_quotation(is_disqualified=True, is_eligible=False)
    q_eligible = make_quotation(is_disqualified=False, is_eligible=True)

    res = evaluate_and_rank_quotations(pr, [q_disq1, q_disq2, q_eligible])

    assert res["total_quotations"] == 3
    assert res["eligible_quotations"] == 1
    assert res["disqualified_quotations"] == 2
    assert res["comparison_status"] == "single_bid"
    assert res["recommended_quotation_id"] is None

    # Sole eligible quote has single_bid status and no competitive rank
    q_eval = res["quotations_evaluated"][q_eligible.id]
    assert q_eval["ranking"]["rank"] is None
    assert q_eval["ranking"]["is_recommended"] is False
    assert q_eval["commercial_evaluation"]["status"] == "single_bid"


# ===========================================================================
# 4. Review Corrections: Arithmetic & Tie-Breaking Tests
# ===========================================================================

def test_regression_10_weighted_score_arithmetic_audit():
    """
    AUDIT REQUIREMENT:
    Verify exact formula: weighted_score == sum(criterion_score * (effective_weight / 100)).
    Scores remain strictly between 0 and 100.
    """
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, warranty="2 years", payment_terms="Net 90")
    q2 = make_quotation(total_amount=15000.0, delivery_days=15, warranty="1 year", payment_terms="Net 30")

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    for qid in [q1.id, q2.id]:
        c_eval = res["quotations_evaluated"][qid]["commercial_evaluation"]
        weighted_score = c_eval["weighted_score"]
        eff_weights = c_eval["effective_weights"]
        criteria = c_eval["criteria"]

        expected_weighted = Decimal("0")
        for crit_name in res["common_active_criteria"]:
            score = Decimal(str(criteria[crit_name]["score"]))
            weight = Decimal(str(eff_weights[crit_name]))
            expected_weighted += score * (weight / Decimal("100"))

        expected_rounded = float(round(expected_weighted, 2))
        assert abs(weighted_score - expected_rounded) < 0.02
        assert 0.0 <= weighted_score <= 100.0


def test_regression_11_equal_scores_and_deterministic_ties():
    """Equal weighted scores break tie by: price score -> delivery score -> created_at."""
    pr = make_pr()
    t1 = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)
    t2 = datetime(2026, 1, 1, 11, 0, tzinfo=timezone.utc)

    # Both identical price and delivery, but q1 submitted earlier
    q1 = make_quotation(total_amount=10000.0, delivery_days=10, created_at=t1)
    q2 = make_quotation(total_amount=10000.0, delivery_days=10, created_at=t2)

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    assert res["rankings"][0]["quotation_id"] == str(q1.id)
    assert res["rankings"][0]["rank"] == 1
    assert res["rankings"][1]["quotation_id"] == str(q2.id)
    assert res["rankings"][1]["rank"] == 2


def test_regression_12_disqualified_lowest_price_quotation():
    """A quotation that failed mandatory technical specs can NEVER win or rank."""
    pr = make_pr()
    q_disq = make_quotation(total_amount=1000.0, is_disqualified=True, is_eligible=False)
    q_comp1 = make_quotation(total_amount=20000.0, is_disqualified=False, is_eligible=True)
    q_comp2 = make_quotation(total_amount=30000.0, is_disqualified=False, is_eligible=True)

    res = evaluate_and_rank_quotations(pr, [q_disq, q_comp1, q_comp2])

    # Disqualified quote rank is None and is_recommended is False
    disq_eval = res["quotations_evaluated"][q_disq.id]
    assert disq_eval["ranking"]["rank"] is None
    assert disq_eval["ranking"]["is_recommended"] is False

    # Compliant quote 1 wins
    assert res["recommended_quotation_id"] == str(q_comp1.id)
    assert res["rankings"][0]["quotation_id"] == str(q_comp1.id)
    assert res["rankings"][0]["rank"] == 1


# ===========================================================================
# 5. Preservation & API Integration Tests
# ===========================================================================

def test_preserves_technical_compliance_and_extraction_data():
    """Original Task 1.2 technical compliance and extraction data are preserved."""
    pr = make_pr()
    q1 = make_quotation(total_amount=10000.0)
    q2 = make_quotation(total_amount=15000.0)

    orig_extraction = dict(q1.analysis_result)
    orig_tech = dict(q1.evaluation_result)

    res = evaluate_and_rank_quotations(pr, [q1, q2])

    # Extraction untouched
    assert q1.analysis_result == orig_extraction
    assert q1.analysis_status == "completed"

    # Technical compliance preserved at root and in nested object
    q1_combined = res["quotations_evaluated"][q1.id]
    assert q1_combined["overall_status"] == orig_tech["overall_status"]
    assert q1_combined["technical_compliance"]["overall_status"] == orig_tech["overall_status"]
    assert "commercial_evaluation" in q1_combined
    assert "ranking" in q1_combined


def test_api_evaluate_quotations_endpoint(org_id, admin_member):
    """POST /api/purchase-requests/{id}/evaluate-quotations returns common weights and rankings."""
    pr_id = uuid.uuid4()
    mock_pr = make_pr(pr_id=pr_id, org_id=org_id)
    q1 = make_quotation(pr_id=pr_id, org_id=org_id, total_amount=10000.0)
    q2 = make_quotation(pr_id=pr_id, org_id=org_id, total_amount=20000.0)

    mock_db = MagicMock()

    def query_side_effect(model):
        m = MagicMock()
        if model == PurchaseRequest:
            m.filter.return_value.first.return_value = mock_pr
        elif model == Quotation:
            m.filter.return_value.all.return_value = [q1, q2]
        return m

    mock_db.query.side_effect = query_side_effect

    app.dependency_overrides[get_current_membership] = lambda: admin_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/purchase-requests/{pr_id}/evaluate-quotations")
        assert response.status_code == 200
        data = response.json()

        assert data["comparison_status"] == "competitive_evaluation"
        assert "common_effective_weights" in data
        assert round(sum(data["common_effective_weights"].values()), 2) == 100.0
        assert len(data["rankings"]) == 2
        assert data["recommended_quotation_id"] == str(q1.id)

        # Database persisted
        assert q1.evaluation_status == "evaluated"
        mock_db.commit.assert_called()
    finally:
        app.dependency_overrides.clear()


def test_api_evaluate_quotations_requester_forbidden(org_id, requester_member):
    """Requesters (non-procurement managers/admins) cannot trigger evaluation."""
    pr_id = uuid.uuid4()
    mock_db = MagicMock()

    app.dependency_overrides[get_current_membership] = lambda: requester_member
    app.dependency_overrides[get_db] = lambda: mock_db

    try:
        response = client.post(f"/api/purchase-requests/{pr_id}/evaluate-quotations")
        assert response.status_code == 403
    finally:
        app.dependency_overrides.clear()
