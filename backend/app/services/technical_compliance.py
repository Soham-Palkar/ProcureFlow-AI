"""
Technical Compliance Evaluation Service — ProcureFlow AI, Phase 5, Task 1.2

Performs deterministic (non-AI) evaluation of a supplier quotation against
the technical specifications of an associated purchase request.

Mandatory-spec convention
-------------------------
Spec keys prefixed with ``!`` (e.g. ``"!Material": "SS 316"``) are treated as
**mandatory**.  All other keys are treated as **optional**.

This is a backward-compatible convention: existing purchase requests without
any ``!``-prefixed keys continue to work and produce a warning instead of
failing.  No DB schema change is required.

A mandatory mismatch or mandatory missing value sets ``is_disqualified=True``
and ``is_eligible_for_ranking=False``, regardless of price.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.services.specification_matcher import compare_specifications, normalize_key


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def evaluate_technical_compliance(
    purchase_request: Any,
    quotation: Any,
) -> dict:
    """
    Compare a quotation against its purchase request and return a structured
    ``TechnicalComplianceResult`` dict.

    Parameters
    ----------
    purchase_request:
        A ``PurchaseRequest`` ORM instance **or** a plain dict with at least:
        ``id``, ``title``, ``specifications`` (flat ``{str: Any}`` dict).
    quotation:
        A ``Quotation`` ORM instance **or** a plain dict with at least:
        ``id``, ``analysis_status``, ``analysis_result``.

    Returns
    -------
    dict
        Always returns a dict — never raises.  Inspect ``overall_status``.
    """
    pr_id = _get(purchase_request, "id")
    q_id  = _get(quotation, "id")

    # ------------------------------------------------------------------
    # 1. Guard: quotation must have a completed analysis
    # ------------------------------------------------------------------
    analysis_status = _get(quotation, "analysis_status")
    analysis_result = _get(quotation, "analysis_result")

    if analysis_status != "completed" or analysis_result is None:
        return _not_evaluable(
            pr_id, q_id,
            reason=(
                "Quotation has not been analyzed yet. "
                "Run /analyze before evaluating compliance."
            ),
        )

    # ------------------------------------------------------------------
    # 2. Extract items from stored analysis result
    # ------------------------------------------------------------------
    extraction = analysis_result.get("extraction", {})
    if not isinstance(extraction, dict):
        return _not_evaluable(pr_id, q_id, reason="Stored analysis extraction is malformed.")

    items = extraction.get("items", [])
    if not items:
        return _not_evaluable(
            pr_id, q_id,
            reason="Stored analysis contains no quoted items.",
        )

    # ------------------------------------------------------------------
    # 3. Select the best-matching quotation item
    # ------------------------------------------------------------------
    pr_title = (_get(purchase_request, "title") or "").lower()
    matched_item, item_selection_method = _select_item(items, pr_title)

    # ------------------------------------------------------------------
    # 4. Parse PR specifications — split mandatory vs optional
    # ------------------------------------------------------------------
    raw_specs: dict = _get(purchase_request, "specifications") or {}
    if not isinstance(raw_specs, dict):
        raw_specs = {}

    mandatory_keys: set[str] = set()
    cleaned_specs: dict[str, Any] = {}
    warnings: list[str] = []

    for key, value in raw_specs.items():
        if key.startswith("!"):
            clean_key = key[1:]
            mandatory_keys.add(normalize_key(clean_key))
            cleaned_specs[clean_key] = value
        else:
            cleaned_specs[key] = value

    has_mandatory_specs = bool(mandatory_keys)
    if not has_mandatory_specs and cleaned_specs:
        warnings.append(
            "No mandatory specifications defined (none prefixed with '!'). "
            "All specifications are treated as optional. "
            "To mark a spec mandatory, prefix its key with '!' e.g. '!Material'."
        )

    # ------------------------------------------------------------------
    # 5. Call the existing deterministic matcher
    # ------------------------------------------------------------------
    quoted_specs  = matched_item.get("specifications", [])
    comparison    = compare_specifications(cleaned_specs, quoted_specs, quoted_item=matched_item)

    # ------------------------------------------------------------------
    # 6. Categorise each detail entry as mandatory or optional
    # ------------------------------------------------------------------
    all_details:       list[dict] = comparison.get("details", [])
    mandatory_details: list[dict] = []
    optional_details:  list[dict] = []

    mandatory_mismatched = 0
    mandatory_missing    = 0
    mandatory_matched    = 0

    for entry in all_details:
        norm = normalize_key(entry.get("specification", ""))
        if norm in mandatory_keys:
            mandatory_details.append({**entry, "is_mandatory": True})
            if entry["status"] == "matched":
                mandatory_matched += 1
            elif entry["status"] == "mismatched":
                mandatory_mismatched += 1
            elif entry["status"] == "missing":
                mandatory_missing += 1
        else:
            optional_details.append({**entry, "is_mandatory": False})

    # ------------------------------------------------------------------
    # 7. Determine disqualification
    # ------------------------------------------------------------------
    disqualification_reasons: list[str] = []
    is_disqualified = False

    for entry in mandatory_details:
        if entry["status"] == "mismatched":
            is_disqualified = True
            disqualification_reasons.append(
                f"Mandatory spec mismatch: {entry['specification']} — "
                f"requested '{entry['requested']}', quoted '{entry['quoted']}'."
            )
        elif entry["status"] == "missing":
            is_disqualified = True
            disqualification_reasons.append(
                f"Mandatory spec missing: {entry['specification']} — "
                f"requested '{entry['requested']}', not provided in quotation."
            )

    is_eligible_for_ranking = not is_disqualified

    # ------------------------------------------------------------------
    # 8. Determine overall_status
    # ------------------------------------------------------------------
    total_specs   = comparison["total_specifications"]
    matched       = comparison["matched"]
    mismatched    = comparison["mismatched"]
    missing_count = comparison["missing"]
    not_comparable = comparison["not_comparable"]
    match_pct     = comparison["match_percentage"]

    if total_specs == 0:
        overall_status = "not_comparable"
        warnings.append(
            "No specifications are defined on the purchase request. "
            "Compliance cannot be determined."
        )
    elif (mismatched + missing_count) == 0 and not_comparable < total_specs:
        overall_status = "compliant"
    elif is_disqualified or (mandatory_mismatched + mandatory_missing) > 0:
        overall_status = "non_compliant"
    elif (mismatched + missing_count) > 0:
        overall_status = "partially_compliant"
    elif not_comparable == total_specs:
        overall_status = "not_comparable"
    else:
        overall_status = "partially_compliant"

    # ------------------------------------------------------------------
    # 9. Mandatory match percentage
    # ------------------------------------------------------------------
    total_mandatory = len(mandatory_details)
    mandatory_comparable = total_mandatory - sum(
        1 for e in mandatory_details if e["status"] == "not_comparable"
    )
    mandatory_match_pct = (
        round((mandatory_matched / mandatory_comparable) * 100, 2)
        if mandatory_comparable > 0 else 0.0
    )

    # ------------------------------------------------------------------
    # 10. Build matched_item summary (no sensitive data)
    # ------------------------------------------------------------------
    matched_item_summary = {
        "product_name": matched_item.get("product_name"),
        "quantity":     matched_item.get("quantity"),
        "unit":         matched_item.get("unit"),
        "unit_price":   matched_item.get("unit_price"),
        "line_total":   matched_item.get("line_total"),
    }

    return {
        "overall_status":               overall_status,
        "is_eligible_for_ranking":      is_eligible_for_ranking,
        "is_disqualified":              is_disqualified,
        "disqualification_reasons":     disqualification_reasons,

        "mandatory_spec_convention":    "prefix_exclamation",
        "has_mandatory_specs":          has_mandatory_specs,

        "total_specs":                  total_specs,
        "mandatory_specs_count":        total_mandatory,
        "optional_specs_count":         len(optional_details),

        "matched":                      matched,
        "mismatched":                   mismatched,
        "missing":                      missing_count,
        "not_comparable":               not_comparable,
        "match_percentage":             match_pct,
        "mandatory_match_percentage":   mandatory_match_pct,

        "matched_item":                 matched_item_summary,
        "item_selection_method":        item_selection_method,

        "spec_details":                 all_details,
        "mandatory_details":            mandatory_details,
        "optional_details":             optional_details,

        "warnings":                     warnings,

        "evaluated_at":                 datetime.now(timezone.utc).isoformat(),
        "evaluated_purchase_request_id": str(pr_id) if pr_id else None,
        "evaluated_quotation_id":        str(q_id) if q_id else None,
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _get(obj: Any, attr: str) -> Any:
    """Retrieve an attribute from an ORM instance or a plain dict."""
    if isinstance(obj, dict):
        return obj.get(attr)
    return getattr(obj, attr, None)


def _select_item(items: list[dict], pr_title: str) -> tuple[dict, str]:
    """
    Choose the best-matching item from a list of quoted line items.

    Strategy:
    1. If only one item → use it.
    2. If multiple items → find first whose product_name contains the PR title.
    3. Fall back to the first item.
    """
    if len(items) == 1:
        return items[0], "first_item"

    if pr_title:
        for item in items:
            product_name = (item.get("product_name") or "").lower()
            if pr_title in product_name:
                return item, "title_match"

    return items[0], "first_item"


def _not_evaluable(pr_id: Any, q_id: Any, *, reason: str) -> dict:
    return {
        "overall_status":               "not_evaluable",
        "is_eligible_for_ranking":      False,
        "is_disqualified":              False,
        "disqualification_reasons":     [],
        "reason":                       reason,
        "evaluated_purchase_request_id": str(pr_id) if pr_id else None,
        "evaluated_quotation_id":        str(q_id) if q_id else None,
        "evaluated_at":                 datetime.now(timezone.utc).isoformat(),
    }
