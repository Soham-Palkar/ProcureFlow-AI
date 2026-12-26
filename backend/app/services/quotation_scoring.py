"""
Deterministic Weighted Commercial Scoring and Quotation Ranking Engine.
ProcureFlow AI — Phase 5, Sprint 1, Task 1.3 (Review Corrections)

Key Guarantees:
- Common Effective Weights: For each purchase request comparison, criteria that are
  missing or incomparable for any eligible quotation are excluded from the entire comparison.
  Exactly the same effective weight distribution is applied across every quotation.
- Single Bid Handling: When only one eligible quotation exists, comparison status is
  marked 'single_bid', competitive ranking is unavailable, and no competitor baseline is fabricated.
- Exact Score Arithmetic: Weighted score strictly equals sum(criterion_score * (effective_weight / 100)).
- Technical Eligibility Gate: Disqualified quotations can never rank as winners.
- Full Backward Compatibility: Task 1.2 root-level technical compliance fields are preserved.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Dict, List, Optional, Tuple

from app.services.technical_compliance import evaluate_technical_compliance


# ---------------------------------------------------------------------------
# Default Scoring Weights & Constants
# ---------------------------------------------------------------------------

DEFAULT_SCORING_WEIGHTS: Dict[str, Decimal] = {
    "price": Decimal("40.0"),
    "delivery": Decimal("25.0"),
    "warranty": Decimal("15.0"),
    "payment_terms": Decimal("10.0"),
}

SUPPORTED_CRITERIA = ("price", "delivery", "warranty", "payment_terms")


# ---------------------------------------------------------------------------
# Attribute Extraction & Serialization Helpers
# ---------------------------------------------------------------------------

def _get_attr(obj: Any, key: str, default: Any = None) -> Any:
    """Read attribute from an ORM model instance or a dictionary."""
    if isinstance(obj, dict):
        return obj.get(key, default)
    return getattr(obj, key, default)


def _to_decimal(val: Any) -> Optional[Decimal]:
    """Convert int, float, str, or Decimal to Decimal safely."""
    if val is None:
        return None
    try:
        return Decimal(str(val))
    except Exception:
        return None


def _to_json_safe(data: Any) -> Any:
    """Recursively convert Decimals to float or int for JSON serialization."""
    if isinstance(data, Decimal):
        if data == data.to_integral_value():
            return int(data)
        return float(data)
    elif isinstance(data, dict):
        return {k: _to_json_safe(v) for k, v in data.items()}
    elif isinstance(data, list):
        return [_to_json_safe(x) for x in data]
    return data


# ---------------------------------------------------------------------------
# Configuration Validation
# ---------------------------------------------------------------------------

def validate_scoring_weights(custom_weights: Optional[Dict[str, Any]] = None) -> Dict[str, Decimal]:
    """
    Validate scoring weights.
    Requirements:
    - Weights must be non-negative (>= 0).
    - Total sum must be strictly positive (> 0).
    - If None or empty, returns DEFAULT_SCORING_WEIGHTS.
    """
    if not custom_weights:
        return dict(DEFAULT_SCORING_WEIGHTS)

    validated: Dict[str, Decimal] = {}
    for crit in SUPPORTED_CRITERIA:
        if crit in custom_weights:
            val = _to_decimal(custom_weights[crit])
            if val is None:
                raise ValueError(f"Weight for '{crit}' must be a valid number.")
            if val < Decimal("0"):
                raise ValueError(f"Weight for '{crit}' must be non-negative (received {val}).")
            validated[crit] = val
        else:
            validated[crit] = DEFAULT_SCORING_WEIGHTS[crit]

    total_weight = sum(validated.values())
    if total_weight <= Decimal("0"):
        raise ValueError(f"Total scoring weight must be greater than zero (sum was {total_weight}).")

    return validated


# ---------------------------------------------------------------------------
# Domain Parsers (Warranty & Payment Terms)
# ---------------------------------------------------------------------------

def parse_warranty_months(warranty_val: Any) -> Optional[Decimal]:
    """
    Parse a warranty string into duration in months as a Decimal.
    Examples:
    - "12 months", "12m", "12 mos" -> Decimal("12.00")
    - "1 year", "1 yr", "2 years", "2.5 yrs" -> Decimal("12.00"), Decimal("24.00"), Decimal("30.00")
    - "0", "0 months", "none", "nil", "no warranty" -> Decimal("0.00")
    Returns None if missing or unparseable.
    """
    if warranty_val is None:
        return None

    text = str(warranty_val).strip().lower()
    if not text:
        return None

    if text in ("none", "no warranty", "nil", "0", "0 months", "0 month", "0 years", "0 yr"):
        return Decimal("0.00")

    # Match years e.g. "1 year", "2.5 years", "3 yrs", "1 yr"
    match_year = re.search(r"(\d+(?:\.\d+)?)\s*(?:year|yr|y)s?", text)
    if match_year:
        try:
            years = Decimal(match_year.group(1))
            return (years * Decimal("12")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        except Exception:
            pass

    # Match months e.g. "12 months", "6 month", "24 mos", "18 m"
    match_month = re.search(r"(\d+(?:\.\d+)?)\s*(?:month|mo|m)s?", text)
    if match_month:
        try:
            return Decimal(match_month.group(1)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        except Exception:
            pass

    # Standalone number assuming months if reasonable
    if re.match(r"^\d+(?:\.\d+)?$", text):
        try:
            return Decimal(text).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        except Exception:
            pass

    return None


def evaluate_payment_terms(terms_val: Any) -> Tuple[Optional[Decimal], str]:
    """
    Deterministic payment terms evaluation policy.
    Scores payment terms on a 0-100 scale from buyer's perspective
    (credit / deferred payment > advance payment).

    Returns:
        (score, reason)
    """
    if terms_val is None:
        return None, "Missing payment terms"

    text = str(terms_val).strip().lower()
    if not text:
        return None, "Missing payment terms"

    # 1. Full Advance (100% advance / Advance payment)
    if re.search(r"\b(?:100\s*%\s*advance|full\s*advance|advance\s*payment|payment\s*in\s*advance)\b", text):
        return Decimal("10.00"), "100% Advance payment required (least buyer-favorable)"

    # 2. Milestone / Split Advance terms (e.g. 10/90, 20/80, 30/70, 50/50)
    split_match = re.search(r"(\d+)\s*%\s*(?:advance|upfront)", text)
    if split_match:
        advance_pct = int(split_match.group(1))
        if advance_pct >= 100:
            return Decimal("10.00"), "100% Advance payment required (least buyer-favorable)"
        elif advance_pct <= 10:
            return Decimal("65.00"), f"Low advance payment requirement ({advance_pct}% advance)"
        elif advance_pct <= 20:
            return Decimal("55.00"), f"Moderate advance payment requirement ({advance_pct}% advance)"
        elif advance_pct <= 30:
            return Decimal("50.00"), f"Standard milestone advance ({advance_pct}% advance)"
        elif advance_pct <= 50:
            return Decimal("35.00"), f"Substantial advance payment requirement ({advance_pct}% advance)"
        else:
            return Decimal("20.00"), f"High advance payment requirement ({advance_pct}% advance)"

    # 3. Long credit (Net 60 - Net 90)
    if re.search(r"\b(?:net\s*90|90\s*days)\b", text):
        return Decimal("100.00"), "Excellent buyer credit terms (Net 90 / 90 days)"
    if re.search(r"\b(?:net\s*60|60\s*days)\b", text):
        return Decimal("95.00"), "Strong buyer credit terms (Net 60 / 60 days)"

    # 4. Medium credit (Net 45)
    if re.search(r"\b(?:net\s*45|45\s*days)\b", text):
        return Decimal("90.00"), "Favorable buyer credit terms (Net 45 / 45 days)"

    # 5. Standard commercial credit (Net 30 / Payment on delivery)
    if re.search(r"\b(?:net\s*30|30\s*days)\b", text):
        return Decimal("80.00"), "Standard commercial credit terms (Net 30 / 30 days)"
    if re.search(r"\b(?:on\s*delivery|after\s*delivery|against\s*delivery|cod|upon\s*delivery)\b", text):
        return Decimal("80.00"), "Payment upon/after delivery (no advance required)"

    # 6. Short credit (Net 15)
    if re.search(r"\b(?:net\s*15|15\s*days)\b", text):
        return Decimal("70.00"), "Short credit terms (Net 15 / 15 days)"

    # 7. Unrecognized format
    return None, f"Payment term format '{terms_val}' not recognized by evaluation policy"


# ---------------------------------------------------------------------------
# Core Multi-Quotation Evaluation & Ranking Engine
# ---------------------------------------------------------------------------

def evaluate_and_rank_quotations(
    purchase_request: Any,
    quotations: List[Any],
    custom_weights: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Evaluate multiple quotations against a purchase request deterministically.

    Fairness Guarantees:
    1. Identifies technically eligible quotations.
    2. Identifies common active criteria: if any eligible quotation lacks data for a
       criterion, that criterion is excluded from the comparison for ALL quotations.
    3. Calculates ONE common effective weight distribution across the eligible set.
    4. Applies the exact same effective weights to every quotation.
    5. Single eligible quotation results in 'single_bid' comparison status with no
       fabricated competitive score or ranking.
    6. Exact score arithmetic: weighted_score = sum(criterion_score * (eff_wt / 100)).
    """
    weights = validate_scoring_weights(custom_weights)
    pr_id = _get_attr(purchase_request, "id")

    if not quotations:
        return {
            "purchase_request_id": str(pr_id) if pr_id else None,
            "total_quotations": 0,
            "eligible_quotations": 0,
            "disqualified_quotations": 0,
            "comparison_status": "no_quotations",
            "recommended_quotation_id": None,
            "common_effective_weights": {c: 0.0 for c in SUPPORTED_CRITERIA},
            "common_active_criteria": [],
            "common_excluded_criteria": {},
            "rankings": [],
            "quotations_evaluated": {},
            "warnings": ["No quotations provided for evaluation."],
        }

    # -----------------------------------------------------------------------
    # Step 1: Technical Compliance Resolution & Eligibility Gate
    # -----------------------------------------------------------------------
    tech_results: Dict[Any, Dict[str, Any]] = {}

    for q in quotations:
        q_id = _get_attr(q, "id")
        existing_eval = _get_attr(q, "evaluation_result")

        # Check if Task 1.2 technical compliance is already present
        if isinstance(existing_eval, dict) and "overall_status" in existing_eval:
            if "technical_compliance" in existing_eval and isinstance(existing_eval["technical_compliance"], dict):
                tech_results[q_id] = existing_eval["technical_compliance"]
            else:
                tech_results[q_id] = existing_eval
        else:
            # Run deterministic technical evaluation if quotation is analyzed
            analysis_status = _get_attr(q, "analysis_status")
            analysis_result = _get_attr(q, "analysis_result")
            if analysis_status == "completed" and analysis_result:
                tech_results[q_id] = evaluate_technical_compliance(purchase_request, q)
            else:
                # Quotation is unanalyzed
                tech_results[q_id] = {
                    "overall_status": "not_evaluable",
                    "is_eligible_for_ranking": False,
                    "is_disqualified": False,
                    "disqualification_reasons": ["Quotation document has not been analyzed yet."],
                    "total_specs": 0,
                    "matched": 0,
                    "mismatched": 0,
                    "missing": 0,
                    "not_comparable": 0,
                    "match_percentage": 0.0,
                }

    # Determine eligibility for each quotation
    eligibility_map: Dict[Any, Tuple[bool, List[str]]] = {}
    for q in quotations:
        q_id = _get_attr(q, "id")
        t_res = tech_results.get(q_id, {})

        is_disqualified = t_res.get("is_disqualified", False)
        is_tech_eligible = t_res.get("is_eligible_for_ranking", False)
        status = t_res.get("overall_status", "not_evaluable")

        reasons = list(t_res.get("disqualification_reasons", []))

        if is_disqualified:
            eligibility_map[q_id] = (False, reasons)
        elif not is_tech_eligible:
            if status == "not_comparable":
                reasons.append("Technical specifications are not comparable; cannot rank.")
            elif status == "not_evaluable":
                reasons.append("Technical compliance was not evaluable.")
            else:
                reasons.append("Quotation failed technical eligibility gate.")
            eligibility_map[q_id] = (False, reasons)
        else:
            eligibility_map[q_id] = (True, [])

    # -----------------------------------------------------------------------
    # Step 2: Extract Commercial Values
    # -----------------------------------------------------------------------
    extracted_commercials: Dict[Any, Dict[str, Any]] = {}

    for q in quotations:
        q_id = _get_attr(q, "id")

        # Amount
        raw_amt = _get_attr(q, "total_amount")
        if raw_amt is None and isinstance(_get_attr(q, "analysis_result"), dict):
            raw_amt = _get_attr(q, "analysis_result", {}).get("extraction", {}).get("total_amount")
        total_amount = _to_decimal(raw_amt)
        if total_amount is not None and total_amount <= Decimal("0"):
            total_amount = None

        # Currency
        currency = _get_attr(q, "currency")
        if not currency and isinstance(_get_attr(q, "analysis_result"), dict):
            currency = _get_attr(q, "analysis_result", {}).get("extraction", {}).get("currency")
        currency = (currency or "INR").strip().upper()

        # Delivery Days
        raw_days = _get_attr(q, "delivery_days")
        if raw_days is None and isinstance(_get_attr(q, "analysis_result"), dict):
            raw_days = _get_attr(q, "analysis_result", {}).get("extraction", {}).get("delivery_days")
        delivery_days = None
        if raw_days is not None:
            try:
                delivery_days = int(raw_days)
                if delivery_days <= 0:
                    delivery_days = None
            except Exception:
                delivery_days = None

        # Warranty
        raw_warranty = _get_attr(q, "warranty")
        if not raw_warranty and isinstance(_get_attr(q, "analysis_result"), dict):
            raw_warranty = _get_attr(q, "analysis_result", {}).get("extraction", {}).get("warranty")
        warranty_months = parse_warranty_months(raw_warranty)

        # Payment Terms
        raw_terms = _get_attr(q, "payment_terms")
        if not raw_terms and isinstance(_get_attr(q, "analysis_result"), dict):
            raw_terms = _get_attr(q, "analysis_result", {}).get("extraction", {}).get("payment_terms")
        pay_score, pay_reason = evaluate_payment_terms(raw_terms)

        # Unit / Qty mismatch check from technical details
        t_res = tech_results.get(q_id, {})
        tech_spec_details = t_res.get("spec_details", [])
        has_unit_mismatch = any(
            d.get("specification", "").lower() in ("unit", "uom") and d.get("status") == "mismatched"
            for d in tech_spec_details
        )
        has_qty_mismatch = any(
            d.get("specification", "").lower() in ("quantity", "qty") and d.get("status") == "mismatched"
            for d in tech_spec_details
        )

        extracted_commercials[q_id] = {
            "total_amount": total_amount,
            "currency": currency,
            "delivery_days": delivery_days,
            "raw_warranty": raw_warranty,
            "warranty_months": warranty_months,
            "raw_payment_terms": raw_terms,
            "payment_score": pay_score,
            "payment_reason": pay_reason,
            "has_unit_or_qty_mismatch": has_unit_mismatch or has_qty_mismatch,
        }

    # -----------------------------------------------------------------------
    # Step 3: Identify Eligible Quotations & Comparison Status
    # -----------------------------------------------------------------------
    eligible_q_ids = [
        _get_attr(q, "id") for q in quotations
        if eligibility_map[_get_attr(q, "id")][0]
    ]

    total_quotes = len(quotations)
    total_eligible = len(eligible_q_ids)
    total_disqualified = len([
        q for q in quotations
        if tech_results[_get_attr(q, "id")].get("is_disqualified", False)
    ])

    overall_warnings: List[str] = []

    # -----------------------------------------------------------------------
    # Step 4: Handle Single-Bid or No-Eligible-Bid Cases
    # -----------------------------------------------------------------------
    if total_eligible == 0:
        comparison_status = "no_eligible_quotations"
        overall_warnings.append("No quotations passed the technical compliance eligibility gate.")
        common_effective_weights = {c: Decimal("0") for c in SUPPORTED_CRITERIA}
        common_active_criteria: List[str] = []
        common_excluded_criteria = {c: "No eligible quotations to evaluate" for c in SUPPORTED_CRITERIA}

    elif total_eligible == 1:
        # SINGLE BID HANDLING
        # Explicit status 'single_bid'. Competitive ranking and comparative scoring unavailable.
        # Do not fabricate baselines or declare competitive winner.
        comparison_status = "single_bid"
        overall_warnings.append(
            "Single eligible quotation evaluated; comparative ranking and scoring are unavailable "
            "due to absence of competing bids."
        )
        common_effective_weights = {c: Decimal("0") for c in SUPPORTED_CRITERIA}
        common_active_criteria = []
        common_excluded_criteria = {
            c: "Comparative scoring unavailable for single eligible bid."
            for c in SUPPORTED_CRITERIA
        }

    else:
        # -------------------------------------------------------------------
        # Step 5: Multi-Quotation Common Active Criteria Determination
        # -------------------------------------------------------------------
        comparison_status = "competitive_evaluation"

        # Baseline currency: most common currency among eligible quotes with price
        currencies_with_price = [
            extracted_commercials[qid]["currency"]
            for qid in eligible_q_ids
            if extracted_commercials[qid]["total_amount"] is not None
        ]
        baseline_currency = currencies_with_price[0] if currencies_with_price else "INR"

        # Check Price comparability across ALL eligible quotations
        price_valid_all = True
        price_exclusion_reason = ""
        for qid in eligible_q_ids:
            comm = extracted_commercials[qid]
            if comm["total_amount"] is None:
                price_valid_all = False
                price_exclusion_reason = "Excluded from comparison: one or more eligible quotations lack total price."
                break
            if comm["currency"] != baseline_currency:
                price_valid_all = False
                price_exclusion_reason = (
                    f"Excluded from comparison: differing currencies detected among eligible quotations "
                    f"(found '{comm['currency']}' vs baseline '{baseline_currency}')."
                )
                break
            if comm["has_unit_or_qty_mismatch"]:
                price_valid_all = False
                price_exclusion_reason = "Excluded from comparison: unit of measure or quantity incompatibility detected."
                break

        # Check Delivery comparability across ALL eligible quotations
        delivery_valid_all = True
        delivery_exclusion_reason = ""
        for qid in eligible_q_ids:
            comm = extracted_commercials[qid]
            if comm["delivery_days"] is None or comm["delivery_days"] <= 0:
                delivery_valid_all = False
                delivery_exclusion_reason = "Excluded from comparison: one or more eligible quotations lack delivery duration."
                break

        # Check Warranty comparability across ALL eligible quotations
        warranty_valid_all = True
        warranty_exclusion_reason = ""
        for qid in eligible_q_ids:
            comm = extracted_commercials[qid]
            if comm["warranty_months"] is None:
                warranty_valid_all = False
                warranty_exclusion_reason = "Excluded from comparison: one or more eligible quotations lack valid warranty information."
                break

        # Check Payment Terms comparability across ALL eligible quotations
        payment_valid_all = True
        payment_exclusion_reason = ""
        for qid in eligible_q_ids:
            comm = extracted_commercials[qid]
            if comm["payment_score"] is None:
                payment_valid_all = False
                payment_exclusion_reason = "Excluded from comparison: one or more eligible quotations lack recognized payment terms."
                break

        criteria_validity = {
            "price": (price_valid_all, price_exclusion_reason),
            "delivery": (delivery_valid_all, delivery_exclusion_reason),
            "warranty": (warranty_valid_all, warranty_exclusion_reason),
            "payment_terms": (payment_valid_all, payment_exclusion_reason),
        }

        common_active_criteria = [c for c in SUPPORTED_CRITERIA if criteria_validity[c][0]]
        common_excluded_criteria = {
            c: criteria_validity[c][1]
            for c in SUPPORTED_CRITERIA
            if not criteria_validity[c][0]
        }

        # Calculate ONE common effective weight distribution across all quotations
        sum_active_weights = sum(weights[c] for c in common_active_criteria)
        common_effective_weights = {}

        if sum_active_weights <= Decimal("0"):
            common_effective_weights = {c: Decimal("0") for c in SUPPORTED_CRITERIA}
            overall_warnings.append("No commercial criteria were comparable across all eligible quotations.")
        else:
            running_sum = Decimal("0")
            for c in SUPPORTED_CRITERIA:
                if c in common_active_criteria:
                    eff = ((weights[c] / sum_active_weights) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                    common_effective_weights[c] = eff
                    running_sum += eff
                else:
                    common_effective_weights[c] = Decimal("0")

            # Guarantee exact sum of 100.00
            if running_sum != Decimal("100.00") and common_active_criteria:
                diff = Decimal("100.00") - running_sum
                # Adjust highest-weighted active criterion
                max_crit = max(common_active_criteria, key=lambda c: common_effective_weights[c])
                common_effective_weights[max_crit] += diff

            if common_excluded_criteria:
                overall_warnings.append(
                    f"Criteria {list(common_excluded_criteria.keys())} were excluded from the comparison "
                    f"due to missing data across eligible quotations. Common effective weights applied: "
                    f"{ {c: float(w) for c, w in common_effective_weights.items() if w > 0} }."
                )

    # Baselines for scoring when criteria are active
    lowest_price = None
    fastest_delivery = None
    longest_warranty = None

    if "price" in common_active_criteria:
        lowest_price = min(extracted_commercials[qid]["total_amount"] for qid in eligible_q_ids)
    if "delivery" in common_active_criteria:
        fastest_delivery = min(extracted_commercials[qid]["delivery_days"] for qid in eligible_q_ids)
    if "warranty" in common_active_criteria:
        longest_warranty = max(extracted_commercials[qid]["warranty_months"] for qid in eligible_q_ids)

    # -----------------------------------------------------------------------
    # Step 6: Score Every Quotation using Common Effective Weights
    # -----------------------------------------------------------------------
    commercial_evaluations: Dict[Any, Dict[str, Any]] = {}

    for q in quotations:
        q_id = _get_attr(q, "id")
        is_eligible, elig_reasons = eligibility_map[q_id]
        comm = extracted_commercials[q_id]
        q_warnings: List[str] = []

        criteria_results: Dict[str, Any] = {}

        # 6A. Price
        price_val = comm["total_amount"]
        price_curr = comm["currency"]
        if "price" in common_active_criteria and is_eligible:
            if price_val == lowest_price:
                p_score = Decimal("100.00")
            else:
                p_score = ((lowest_price / price_val) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            criteria_results["price"] = {
                "raw_value": f"{price_val} {price_curr}",
                "normalized_value": str(price_val),
                "score": p_score,
                "included": True,
                "configured_weight": weights["price"],
                "effective_weight": common_effective_weights["price"],
                "reason": f"Compared against lowest eligible price of {lowest_price} {price_curr}.",
            }
        else:
            # Excluded or single bid or ineligible
            reason = (
                common_excluded_criteria.get("price")
                if "price" in common_excluded_criteria
                else "Competitive price scoring unavailable for single eligible bid."
                if comparison_status == "single_bid"
                else "Quotation is ineligible for commercial comparison."
            )
            criteria_results["price"] = {
                "raw_value": f"{price_val} {price_curr}" if price_val is not None else None,
                "normalized_value": str(price_val) if price_val is not None else None,
                "score": None,
                "included": False,
                "configured_weight": weights["price"],
                "effective_weight": Decimal("0"),
                "reason": reason,
            }

        # 6B. Delivery
        deliv_val = comm["delivery_days"]
        if "delivery" in common_active_criteria and is_eligible:
            if deliv_val == fastest_delivery:
                d_score = Decimal("100.00")
            else:
                d_score = ((Decimal(fastest_delivery) / Decimal(deliv_val)) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            criteria_results["delivery"] = {
                "raw_value": deliv_val,
                "normalized_value": deliv_val,
                "score": d_score,
                "included": True,
                "configured_weight": weights["delivery"],
                "effective_weight": common_effective_weights["delivery"],
                "reason": f"Compared against fastest eligible delivery of {fastest_delivery} days.",
            }
        else:
            reason = (
                common_excluded_criteria.get("delivery")
                if "delivery" in common_excluded_criteria
                else "Competitive delivery scoring unavailable for single eligible bid."
                if comparison_status == "single_bid"
                else "Quotation is ineligible for commercial comparison."
            )
            criteria_results["delivery"] = {
                "raw_value": deliv_val,
                "normalized_value": deliv_val,
                "score": None,
                "included": False,
                "configured_weight": weights["delivery"],
                "effective_weight": Decimal("0"),
                "reason": reason,
            }

        # 6C. Warranty
        raw_warr = comm["raw_warranty"]
        warr_months = comm["warranty_months"]
        if "warranty" in common_active_criteria and is_eligible:
            if longest_warranty is None or longest_warranty <= Decimal("0"):
                w_score = Decimal("100.00") if warr_months > Decimal("0") else Decimal("0.00")
            elif warr_months == longest_warranty:
                w_score = Decimal("100.00")
            else:
                w_score = ((warr_months / longest_warranty) * Decimal("100")).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

            criteria_results["warranty"] = {
                "raw_value": raw_warr,
                "normalized_value": f"{warr_months} months",
                "score": w_score,
                "included": True,
                "configured_weight": weights["warranty"],
                "effective_weight": common_effective_weights["warranty"],
                "reason": f"Compared against longest eligible warranty of {longest_warranty} months.",
            }
        else:
            reason = (
                common_excluded_criteria.get("warranty")
                if "warranty" in common_excluded_criteria
                else "Competitive warranty scoring unavailable for single eligible bid."
                if comparison_status == "single_bid"
                else "Quotation is ineligible for commercial comparison."
            )
            criteria_results["warranty"] = {
                "raw_value": raw_warr,
                "normalized_value": f"{warr_months} months" if warr_months is not None else None,
                "score": None,
                "included": False,
                "configured_weight": weights["warranty"],
                "effective_weight": Decimal("0"),
                "reason": reason,
            }

        # 6D. Payment Terms
        raw_terms = comm["raw_payment_terms"]
        pay_score = comm["payment_score"]
        pay_reason = comm["payment_reason"]
        if "payment_terms" in common_active_criteria and is_eligible:
            criteria_results["payment_terms"] = {
                "raw_value": raw_terms,
                "normalized_value": str(pay_score),
                "score": pay_score,
                "included": True,
                "configured_weight": weights["payment_terms"],
                "effective_weight": common_effective_weights["payment_terms"],
                "reason": pay_reason,
            }
        else:
            reason = (
                common_excluded_criteria.get("payment_terms")
                if "payment_terms" in common_excluded_criteria
                else "Competitive payment terms scoring unavailable for single eligible bid."
                if comparison_status == "single_bid"
                else "Quotation is ineligible for commercial comparison."
            )
            criteria_results["payment_terms"] = {
                "raw_value": raw_terms,
                "normalized_value": str(pay_score) if pay_score is not None else None,
                "score": None,
                "included": False,
                "configured_weight": weights["payment_terms"],
                "effective_weight": Decimal("0"),
                "reason": reason,
            }

        # -------------------------------------------------------------------
        # 6E. Weighted Score Calculation (Audit-Verified Arithmetic)
        # -------------------------------------------------------------------
        if comparison_status == "single_bid":
            eval_status = "single_bid"
            weighted_score = None
            q_warnings.append("Single eligible quotation; comparative scoring is not applicable.")
        elif not is_eligible:
            eval_status = "ineligible"
            weighted_score = None
            q_warnings.append("Quotation failed technical eligibility gate.")
        elif not common_active_criteria:
            eval_status = "not_scored"
            weighted_score = None
            q_warnings.append("No commercial criteria were comparable across all eligible quotations.")
        else:
            # Exact formula: sum(score_c * (eff_wt_c / 100))
            total_weighted = Decimal("0")
            for c in common_active_criteria:
                c_score = criteria_results[c]["score"]
                c_eff = common_effective_weights[c]
                contribution = (c_score * (c_eff / Decimal("100"))).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
                total_weighted += contribution

            weighted_score = total_weighted.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            eval_status = "scored"

        commercial_evaluations[q_id] = {
            "scoring_version": "1.0",
            "status": eval_status,
            "currency": comm["currency"],
            "configured_weights": weights,
            "criteria": criteria_results,
            "weighted_score": weighted_score,
            "effective_weights": common_effective_weights,
            "common_active_criteria": common_active_criteria,
            "common_excluded_criteria": common_excluded_criteria,
            "warnings": q_warnings,
        }

    # -----------------------------------------------------------------------
    # Step 7: Deterministic Comparative Ranking
    # -----------------------------------------------------------------------
    rank_assignments: Dict[Any, Optional[int]] = {}
    recommended_q_id: Optional[Any] = None

    if comparison_status == "competitive_evaluation" and common_active_criteria:
        eligible_candidates = []
        for q in quotations:
            q_id = _get_attr(q, "id")
            is_eligible, elig_reasons = eligibility_map[q_id]
            comm_eval = commercial_evaluations[q_id]
            score = comm_eval["weighted_score"]

            if is_eligible and score is not None:
                p_score = comm_eval["criteria"]["price"]["score"] or Decimal("0")
                d_score = comm_eval["criteria"]["delivery"]["score"] or Decimal("0")
                created_at = _get_attr(q, "created_at") or datetime.now(timezone.utc)
                eligible_candidates.append({
                    "id": q_id,
                    "score": score,
                    "price_score": p_score,
                    "delivery_score": d_score,
                    "created_at": created_at,
                })

        # Deterministic Tie-breaking:
        # 1. weighted_score descending
        # 2. price_score descending
        # 3. delivery_score descending
        # 4. created_at ascending
        eligible_candidates.sort(
            key=lambda x: (
                -x["score"],
                -x["price_score"],
                -x["delivery_score"],
                x["created_at"],
            )
        )

        for idx, cand in enumerate(eligible_candidates, start=1):
            rank_assignments[cand["id"]] = idx

        if eligible_candidates:
            recommended_q_id = eligible_candidates[0]["id"]

    # -----------------------------------------------------------------------
    # Step 8: Assemble Backward-Compatible Combined Results
    # -----------------------------------------------------------------------
    combined_quotations_result: Dict[Any, Dict[str, Any]] = {}
    summary_rankings: List[Dict[str, Any]] = []

    for q in quotations:
        q_id = _get_attr(q, "id")
        t_res = dict(tech_results.get(q_id, {}))
        c_eval = commercial_evaluations[q_id]
        is_eligible, elig_reasons = eligibility_map[q_id]
        rank = rank_assignments.get(q_id, None)

        is_recommended = (q_id == recommended_q_id) if recommended_q_id else False

        ranking_info = {
            "rank": rank,
            "is_recommended": is_recommended,
            "comparison_status": comparison_status,
            "eligible_for_ranking": is_eligible,
            "eligibility_reasons": elig_reasons,
            "total_quotations_evaluated": total_quotes,
            "total_eligible_quotations": total_eligible,
            "total_disqualified_quotations": total_disqualified,
        }

        # Backward compatibility: preserve all Task 1.2 root fields
        combined_result = dict(t_res)
        combined_result["is_eligible_for_ranking"] = is_eligible
        if elig_reasons:
            existing_reasons = list(combined_result.get("disqualification_reasons", []))
            for r in elig_reasons:
                if r not in existing_reasons:
                    existing_reasons.append(r)
            combined_result["disqualification_reasons"] = existing_reasons

        # Nested objects
        combined_result["technical_compliance"] = t_res
        combined_result["commercial_evaluation"] = c_eval
        combined_result["ranking"] = ranking_info
        combined_result["evaluated_at"] = datetime.now(timezone.utc).isoformat()

        json_safe_combined = _to_json_safe(combined_result)
        combined_quotations_result[q_id] = json_safe_combined

        summary_rankings.append({
            "quotation_id": str(q_id),
            "supplier_id": str(_get_attr(q, "supplier_id")),
            "rank": rank,
            "is_recommended": is_recommended,
            "comparison_status": comparison_status,
            "weighted_score": _to_json_safe(c_eval["weighted_score"]),
            "overall_status": t_res.get("overall_status"),
            "is_eligible_for_ranking": is_eligible,
            "is_disqualified": t_res.get("is_disqualified", False),
            "disqualification_reasons": combined_result["disqualification_reasons"],
            "total_amount": _to_json_safe(extracted_commercials[q_id]["total_amount"]),
            "currency": extracted_commercials[q_id]["currency"],
            "delivery_days": extracted_commercials[q_id]["delivery_days"],
            "criteria_scores": {
                c: _to_json_safe(c_eval["criteria"][c]["score"])
                for c in SUPPORTED_CRITERIA
            },
            "effective_weights": _to_json_safe(common_effective_weights),
            "warnings": c_eval["warnings"],
        })

    summary_rankings.sort(key=lambda x: (x["rank"] is None, x["rank"] or 9999))

    return {
        "purchase_request_id": str(pr_id) if pr_id else None,
        "total_quotations": total_quotes,
        "eligible_quotations": total_eligible,
        "disqualified_quotations": total_disqualified,
        "comparison_status": comparison_status,
        "recommended_quotation_id": str(recommended_q_id) if recommended_q_id else None,
        "common_effective_weights": _to_json_safe(common_effective_weights),
        "common_active_criteria": common_active_criteria,
        "common_excluded_criteria": common_excluded_criteria,
        "rankings": summary_rankings,
        "quotations_evaluated": combined_quotations_result,
        "warnings": overall_warnings,
        "evaluated_at": datetime.now(timezone.utc).isoformat(),
    }
