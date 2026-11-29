import re
from typing import Any, Dict, List, Optional, Tuple


def normalize_key(name: Any) -> str:
    """
    Normalize attribute/specification key names:
    case-insensitive, strips whitespace, hyphens, underscores and trailing punctuation.
    """
    if name is None:
        return ""
    text = str(name).strip().lower()
    text = re.sub(r"[\s\-_:]+", "", text)
    return text


def parse_numeric(val: Any) -> Optional[float]:
    """
    Parse a numeric value if possible, handling comma thousand separators and trailing decimals.
    e.g. "250", 250, "250.0", "1,500.50" -> 250.0, 1500.5
    """
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    text = str(val).strip().replace(",", "")
    match = re.match(r"^[-+]?\d+(?:\.\d+)?$", text)
    if match:
        try:
            return float(text)
        except ValueError:
            return None
    return None


def parse_quantity_and_unit(val: Any) -> Tuple[Optional[float], Optional[str]]:
    """
    Extract numeric quantity and unit from values like:
    "500 kg" -> (500.0, "kg")
    "100 units" -> (100.0, "units")
    500 -> (500.0, None)
    """
    if val is None:
        return None, None
    if isinstance(val, (int, float)):
        return float(val), None

    text = str(val).strip()
    match = re.match(r"^([-+]?\d+(?:[\.,]\d+)?)\s*([a-zA-Z/%]+.*)$", text)
    if match:
        num_str = match.group(1).replace(",", "")
        unit_str = match.group(2).strip().lower()
        try:
            return float(num_str), unit_str
        except ValueError:
            pass

    num = parse_numeric(text)
    if num is not None:
        return num, None

    return None, text.lower()


def compare_single_value(
    spec_name: str,
    requested_val: Any,
    quoted_val: Any,
    is_item_level: bool = False
) -> Tuple[str, str]:
    """
    Compare a single requested vs quoted specification value.
    Returns:
        (status, explanation)
        status in ["matched", "mismatched", "missing", "not_comparable"]
    """
    # 1. Missing check: Requested exists but quotation has no value
    if quoted_val is None or (isinstance(quoted_val, str) and not quoted_val.strip()):
        return "missing", f"Specification '{spec_name}' was not provided in the quotation."

    # 2. Not comparable check: Requested value is empty or not provided
    if requested_val is None or (isinstance(requested_val, str) and not requested_val.strip()):
        return "not_comparable", f"No baseline value requested for '{spec_name}' to compare against."

    # 3. Numeric comparison
    req_num = parse_numeric(requested_val)
    quot_num = parse_numeric(quoted_val)

    if req_num is not None and quot_num is not None:
        if abs(req_num - quot_num) < 1e-6:
            return "matched", f"Numeric value matches: requested {requested_val}, quoted {quoted_val}."
        else:
            return "mismatched", f"Numeric mismatch for '{spec_name}': requested {requested_val}, quoted {quoted_val}."

    # 4. Quantity and Unit combined comparison
    req_qty, req_u = parse_quantity_and_unit(requested_val)
    quot_qty, quot_u = parse_quantity_and_unit(quoted_val)

    if req_qty is not None and quot_qty is not None and (req_u or quot_u):
        qty_matches = abs(req_qty - quot_qty) < 1e-6
        unit_matches = (req_u == quot_u) or (req_u is None or quot_u is None)
        if qty_matches and unit_matches:
            return "matched", f"Quantity and unit match: {requested_val} vs {quoted_val}."
        elif not unit_matches:
            return "mismatched", f"Unit mismatch for '{spec_name}': requested unit '{req_u}', quoted unit '{quot_u}'."
        else:
            return "mismatched", f"Quantity mismatch for '{spec_name}': requested {req_qty}, quoted {quot_qty}."

    # 5. String normalization comparison
    norm_req = re.sub(r"\s+", " ", str(requested_val)).strip().lower()
    norm_quot = re.sub(r"\s+", " ", str(quoted_val)).strip().lower()

    if norm_req == norm_quot:
        return "matched", f"Specification '{spec_name}' matches: '{quoted_val}'."

    # 6. Compact string comparison (ignoring all spaces e.g. "SS 304" vs "SS304", "2mm" vs "2 mm")
    compact_req = re.sub(r"\s+", "", norm_req)
    compact_quot = re.sub(r"\s+", "", norm_quot)
    if compact_req == compact_quot:
        return "matched", f"Specification '{spec_name}' matches (format normalized): '{quoted_val}'."

    # If different values with no conversion/equivalence
    return "mismatched", f"Mismatch for '{spec_name}': requested '{requested_val}', quoted '{quoted_val}'."


def compare_specifications(
    requested_specs: Dict[str, Any],
    quoted_specs: List[Dict[str, Any]],
    quoted_item: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Compare purchase request specifications and item requirements with
    extracted quotation specifications and line items.
    
    Supports:
    - Technical specifications (Grade, Thickness, Material, Finish, etc.)
    - Item-level attributes (Product Name, Quantity, Unit, Unit Price, Line Total)
    - Detailed categorization and explanations
    """
    # Build dictionary of quoted technical specifications
    quoted_tech_dict: Dict[str, Any] = {}
    for item in quoted_specs:
        if isinstance(item, dict) and item.get("name"):
            k = normalize_key(item["name"])
            quoted_tech_dict[k] = item.get("value")

    # Build dictionary of quoted item-level attributes if provided
    quoted_item_dict: Dict[str, Any] = {}
    if quoted_item and isinstance(quoted_item, dict):
        if quoted_item.get("product_name"):
            quoted_item_dict["productname"] = quoted_item.get("product_name")
            quoted_item_dict["product"] = quoted_item.get("product_name")
            quoted_item_dict["item"] = quoted_item.get("product_name")
            quoted_item_dict["itemname"] = quoted_item.get("product_name")
        if quoted_item.get("quantity") is not None:
            quoted_item_dict["quantity"] = quoted_item.get("quantity")
            quoted_item_dict["qty"] = quoted_item.get("quantity")
        if quoted_item.get("unit"):
            quoted_item_dict["unit"] = quoted_item.get("unit")
            quoted_item_dict["uom"] = quoted_item.get("unit")
        if quoted_item.get("unit_price") is not None:
            quoted_item_dict["unitprice"] = quoted_item.get("unit_price")
            quoted_item_dict["price"] = quoted_item.get("unit_price")
        if quoted_item.get("line_total") is not None:
            quoted_item_dict["linetotal"] = quoted_item.get("line_total")
            quoted_item_dict["total"] = quoted_item.get("line_total")

    ITEM_LEVEL_KEYS = {"productname", "product", "item", "itemname", "quantity", "qty", "unit", "uom", "unitprice", "price", "linetotal", "total"}

    results: List[Dict[str, Any]] = []
    matched = 0
    mismatched = 0
    missing = 0
    not_comparable = 0

    technical_results: List[Dict[str, Any]] = []
    item_level_results: List[Dict[str, Any]] = []

    for name, requested_value in (requested_specs or {}).items():
        norm_name = normalize_key(name)
        is_item_level = norm_name in ITEM_LEVEL_KEYS

        # First look in item-level attributes if applicable, then technical specs
        quoted_val = None
        if is_item_level and norm_name in quoted_item_dict:
            quoted_val = quoted_item_dict[norm_name]
        elif norm_name in quoted_tech_dict:
            quoted_val = quoted_tech_dict[norm_name]
        elif norm_name in quoted_item_dict:
            quoted_val = quoted_item_dict[norm_name]

        status, explanation = compare_single_value(
            spec_name=name,
            requested_val=requested_value,
            quoted_val=quoted_val,
            is_item_level=is_item_level
        )

        if status == "matched":
            matched += 1
        elif status == "mismatched":
            mismatched += 1
        elif status == "missing":
            missing += 1
        elif status == "not_comparable":
            not_comparable += 1

        detail_entry = {
            "specification": name,
            "category": "item_level" if is_item_level else "technical",
            "requested": requested_value,
            "quoted": quoted_val,
            "status": status,
            "explanation": explanation
        }

        results.append(detail_entry)
        if is_item_level:
            item_level_results.append(detail_entry)
        else:
            technical_results.append(detail_entry)

    total = len(requested_specs or {})
    comparable_total = total - not_comparable
    match_percentage = round((matched / comparable_total) * 100, 2) if comparable_total > 0 else 0.0

    overall_status = "match" if comparable_total > 0 and matched == comparable_total else "review_required"

    return {
        "total_specifications": total,
        "matched": matched,
        "mismatched": mismatched,
        "missing": missing,
        "not_comparable": not_comparable,
        "match_percentage": match_percentage,
        "overall_status": overall_status,
        "details": results,
        "item_level_details": item_level_results,
        "technical_details": technical_results,
    }
