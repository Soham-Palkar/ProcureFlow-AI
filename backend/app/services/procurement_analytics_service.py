"""
Phase 7 — Procurement Intelligence & Operational Insights Service.

Design Principles:
- Strict tenant isolation: every query scoped to authenticated organization_id.
- Deterministic database truth: never fabricates metrics, scores, or missing timestamps.
- Financial precision: Decimal arithmetic throughout; never sums heterogeneous currencies.
- Auditability: documents source tables, formulas, and exclusions explicitly.
"""

from __future__ import annotations

import csv
import io
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.approval import Approval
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
from app.schemas.procurement_analytics import (
    ActiveProcessDurationItem,
    AnalyticsDataDictionaryItem,
    AnalyticsOverviewResponse,
    BottlenecksResponse,
    CategorySpendItem,
    CurrencyAmountSummary,
    CycleTimeAnalysisResponse,
    CycleTimeMetricItem,
    DateWindowMetadata,
    MetricComparisonSummary,
    MonthlyActivityItem,
    OperationalBottleneckItem,
    PurchaseOrderSpendDetailItem,
    QuotationIntelligenceResponse,
    ReportsCatalogResponse,
    SourcingAlertItem,
    SpendAnalysisResponse,
    SpendTimeBucketItem,
    StatusCountItem,
    SupplierPerformanceItem,
    SupplierPerformanceResponse,
    SupplierSpendItem,
)


CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
ALLOWED_PRESETS = ("30d", "90d", "6m", "12m", "custom")
ALLOWED_PO_STATUSES = ("Draft", "Issued", "In Transit", "Delivered", "Cancelled")
ALLOWED_REPORT_TYPES = (
    "supplier_performance",
    "procurement_spend",
    "po_status",
    "procurement_activity",
)
CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _to_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _q1(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)


def sanitize_csv_cell(value: Any) -> str:
    """Protect against CSV formula/DDE injection in spreadsheet applications."""
    if value is None:
        return ""
    text = str(value)
    stripped = text.lstrip(" ")
    if text.startswith(CSV_FORMULA_PREFIXES) or (stripped and stripped.startswith(CSV_FORMULA_PREFIXES)):
        return f"'{text}"
    return text


def resolve_date_window(
    *,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    now: datetime | None = None,
) -> DateWindowMetadata:
    clean_preset = (preset or "90d").strip().lower()
    if clean_preset not in ALLOWED_PRESETS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid preset '{preset}'. Allowed: {', '.join(ALLOWED_PRESETS)}.",
        )

    current = _to_utc(now) or datetime.now(timezone.utc)

    if clean_preset == "custom":
        if start_date is None or end_date is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Both start_date and end_date are required for custom date range.",
            )
        start_utc = _to_utc(start_date)
        end_utc = _to_utc(end_date)
        assert start_utc is not None and end_utc is not None
        if start_utc > end_utc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="start_date cannot be after end_date.",
            )
        if (end_utc - start_utc).days > 1825:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Custom date range cannot exceed 5 years (1825 days).",
            )
    else:
        days_map = {"30d": 30, "90d": 90, "6m": 180, "12m": 365}
        end_utc = current
        start_utc = current - timedelta(days=days_map[clean_preset])

    duration = max(end_utc - start_utc, timedelta(seconds=1))
    prev_end = start_utc
    prev_start = prev_end - duration

    return DateWindowMetadata(
        preset=clean_preset,
        start_date=start_utc,
        end_date=end_utc,
        previous_start_date=prev_start,
        previous_end_date=prev_end,
    )


def _validate_currency_filter(currency: str | None) -> str | None:
    if currency is None or not currency.strip():
        return None
    clean = currency.strip().upper()
    if not CURRENCY_RE.match(clean):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="currency filter must be a 3-letter ISO currency code.",
        )
    return clean


def _validate_po_status_filter(po_status: str | None) -> str | None:
    if po_status is None or not po_status.strip():
        return None
    clean = po_status.strip()
    if clean not in ALLOWED_PO_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid PO status '{clean}'. Allowed: {', '.join(ALLOWED_PO_STATUSES)}.",
        )
    return clean


def _in_window(dt: datetime | None, start: datetime, end: datetime) -> bool:
    aware = _to_utc(dt)
    if aware is None:
        return False
    return start <= aware <= end


def _compute_pct_change(current_val: Decimal | int, prev_val: Decimal | int | None) -> tuple[Decimal | None, str | None]:
    if prev_val is None:
        return None, "No previous period records available"
    prev_dec = Decimal(str(prev_val))
    curr_dec = Decimal(str(current_val))
    if prev_dec == Decimal("0"):
        if curr_dec == Decimal("0"):
            return None, "Both current and previous periods are 0"
        return None, "Previous period baseline is 0; percentage change omitted"
    pct = _q1(((curr_dec - prev_dec) / prev_dec) * Decimal("100"))
    return pct, None


def _expected_delivery_timestamp(
    po: PurchaseOrder,
    shipments: list[PurchaseOrderShipment],
) -> datetime | None:
    for s in shipments:
        eta = _to_utc(getattr(s, "estimated_delivery_date", None))
        if eta is not None:
            return eta
    if po.delivery_days is not None:
        base_dt = _to_utc(po.sent_to_supplier_at) or _to_utc(po.approved_at) or _to_utc(po.created_at)
        if base_dt is not None:
            return base_dt + timedelta(days=int(po.delivery_days))
    return None


def _actual_delivery_timestamp(
    po: PurchaseOrder,
    confirmations: list[PurchaseOrderDeliveryConfirmation],
) -> datetime | None:
    if po.status != "Delivered":
        return None
    for c in confirmations:
        if c.source == "buyer_confirmation":
            return _to_utc(c.delivery_date) or _to_utc(c.confirmed_at)
    return _to_utc(po.delivered_at)


def _fetch_org_datasets(db: Session, organization_id: UUID) -> dict[str, list[Any]]:
    def _q(model):
        rows = db.query(model).filter(model.organization_id == organization_id).all()
        return list(rows) if isinstance(rows, list) else []

    return {
        "prs": _q(PurchaseRequest),
        "suppliers": _q(Supplier),
        "rfqs": _q(RFQ),
        "invitations": _q(RFQInvitation),
        "quotations": _q(Quotation),
        "approvals": _q(Approval),
        "pos": _q(PurchaseOrder),
        "dispatches": _q(PurchaseOrderDispatch),
        "acks": _q(PurchaseOrderAcknowledgement),
        "shipments": _q(PurchaseOrderShipment),
        "confirmations": _q(PurchaseOrderDeliveryConfirmation),
        "audits": _q(ProcurementAuditLog),
    }


def _aggregate_currency_totals(
    current_pos: list[PurchaseOrder],
    previous_pos: list[PurchaseOrder],
) -> list[CurrencyAmountSummary]:
    curr_map: dict[str, list[Decimal]] = defaultdict(list)
    prev_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))

    for po in current_pos:
        cur = (po.currency or "INR").upper()
        curr_map[cur].append(Decimal(str(po.total_amount or 0)))

    for po in previous_pos:
        cur = (po.currency or "INR").upper()
        prev_map[cur] += Decimal(str(po.total_amount or 0))

    results: list[CurrencyAmountSummary] = []
    for cur in sorted(curr_map.keys()):
        amounts = curr_map[cur]
        total = _q2(sum(amounts, Decimal("0.00")))
        cnt = len(amounts)
        avg = _q2(total / Decimal(cnt)) if cnt > 0 else Decimal("0.00")
        has_prev = cur in prev_map
        prev_total = _q2(prev_map[cur]) if has_prev else None
        pct, note = _compute_pct_change(total, prev_total)
        results.append(
            CurrencyAmountSummary(
                currency=cur,
                total_spend=total,
                po_count=cnt,
                average_po_value=avg,
                previous_total_spend=prev_total,
                percentage_change=pct,
                comparison_note=note,
            )
        )
    return results


# ---------------------------------------------------------------------------
# 1. Overview Dashboard
# ---------------------------------------------------------------------------

def get_analytics_overview(
    db: Session,
    *,
    organization_id: UUID,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    currency: str | None = None,
    now: datetime | None = None,
) -> AnalyticsOverviewResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    curr_filter = _validate_currency_filter(currency)
    ref_now = _to_utc(now) or datetime.now(timezone.utc)

    data = _fetch_org_datasets(db, organization_id)
    prs = data["prs"]
    suppliers = data["suppliers"]
    quotations = data["quotations"]
    approvals = data["approvals"]
    pos = data["pos"]
    shipments = data["shipments"]

    pr_map = {p.id: p for p in prs}
    sup_map = {s.id: s for s in suppliers}
    ship_by_po: dict[UUID, list[PurchaseOrderShipment]] = defaultdict(list)
    for s in shipments:
        ship_by_po[s.purchase_order_id].append(s)

    def _po_eligible_spend(po: PurchaseOrder) -> bool:
        if po.approval_status != "approved" or po.status == "Cancelled":
            return False
        if curr_filter and (po.currency or "INR").upper() != curr_filter:
            return False
        return True

    curr_pos_all = [
        po for po in pos
        if _in_window(po.created_at, window.start_date, window.end_date)
        and (not curr_filter or (po.currency or "INR").upper() == curr_filter)
    ]
    prev_pos_all = [
        po for po in pos
        if _in_window(po.created_at, window.previous_start_date, window.previous_end_date)
        and (not curr_filter or (po.currency or "INR").upper() == curr_filter)
    ]

    curr_spend_pos = [po for po in curr_pos_all if _po_eligible_spend(po)]
    prev_spend_pos = [po for po in prev_pos_all if _po_eligible_spend(po)]

    spend_by_currency = _aggregate_currency_totals(curr_spend_pos, prev_spend_pos)
    primary_currency = (
        spend_by_currency[0].currency
        if len(spend_by_currency) == 1
        else ("MULTI" if len(spend_by_currency) > 1 else curr_filter)
    )

    # Metric comparisons
    pct_po, note_po = _compute_pct_change(len(curr_spend_pos), len(prev_spend_pos) if prev_pos_all else None)
    total_po_metric = MetricComparisonSummary(
        label="Total Awarded Purchase Orders",
        current_value=len(curr_spend_pos),
        previous_value=len(prev_spend_pos) if prev_pos_all else None,
        percentage_change=pct_po,
        comparison_note=note_po,
        explanation="Approved, non-cancelled Purchase Orders created within the selected period.",
    )

    curr_active_prs = [
        p for p in prs
        if (p.status or "").lower() not in ("po created", "rejected")
        and _in_window(p.created_at, window.start_date, window.end_date)
    ]
    prev_active_prs = [
        p for p in prs
        if (p.status or "").lower() not in ("po created", "rejected")
        and _in_window(p.created_at, window.previous_start_date, window.previous_end_date)
    ]
    pct_pr, note_pr = _compute_pct_change(len(curr_active_prs), len(prev_active_prs) if prev_active_prs else None)
    active_pr_metric = MetricComparisonSummary(
        label="Active Purchase Requests",
        current_value=len(curr_active_prs),
        previous_value=len(prev_active_prs) if prev_active_prs else None,
        percentage_change=pct_pr,
        comparison_note=note_pr,
        explanation="Purchase Requests created in period not yet converted to PO or rejected.",
    )

    curr_pending_approvals = [
        a for a in approvals
        if a.decision == "pending" and _in_window(a.created_at, window.start_date, window.end_date)
    ]
    pending_metric = MetricComparisonSummary(
        label="Pending Approvals",
        current_value=len(curr_pending_approvals),
        previous_value=None,
        percentage_change=None,
        comparison_note="Point-in-time operational backlog",
        explanation="Open Purchase Request and Purchase Order approval items currently awaiting decision.",
    )

    curr_open_pos = [po for po in curr_pos_all if po.status in ("Draft", "Issued", "In Transit")]
    open_po_metric = MetricComparisonSummary(
        label="Open Purchase Orders",
        current_value=len(curr_open_pos),
        previous_value=None,
        percentage_change=None,
        comparison_note="Point-in-time open backlog",
        explanation="Non-cancelled, non-delivered Purchase Orders created in period.",
    )

    curr_delivered_pos = [po for po in curr_pos_all if po.status == "Delivered"]
    prev_delivered_pos = [po for po in prev_pos_all if po.status == "Delivered"]
    pct_del, note_del = _compute_pct_change(len(curr_delivered_pos), len(prev_delivered_pos) if prev_pos_all else None)
    delivered_po_metric = MetricComparisonSummary(
        label="Delivered Purchase Orders",
        current_value=len(curr_delivered_pos),
        previous_value=len(prev_delivered_pos) if prev_pos_all else None,
        percentage_change=pct_del,
        comparison_note=note_del,
        explanation="Purchase Orders with explicit buyer delivery confirmation.",
    )

    delayed_count = 0
    for po in curr_open_pos:
        if po.status in ("Issued", "In Transit"):
            exp = _expected_delivery_timestamp(po, ship_by_po.get(po.id, []))
            if exp is not None and ref_now > exp:
                delayed_count += 1
    delayed_po_metric = MetricComparisonSummary(
        label="Delayed Purchase Orders",
        current_value=delayed_count,
        previous_value=None,
        percentage_change=None,
        comparison_note="Point-in-time overdue active POs",
        explanation="Issued or In Transit POs whose expected delivery date has passed without confirmation.",
    )

    # Spend over time (YYYY-MM) per currency
    time_buckets: dict[tuple[str, str], list[Decimal]] = defaultdict(list)
    for po in curr_spend_pos:
        dt = _to_utc(po.approved_at) or _to_utc(po.created_at) or window.start_date
        month_key = dt.strftime("%Y-%m")
        cur = (po.currency or "INR").upper()
        time_buckets[(month_key, cur)].append(Decimal(str(po.total_amount or 0)))

    spend_over_time = [
        SpendTimeBucketItem(
            period=period,
            currency=cur,
            total_spend=_q2(sum(vals, Decimal("0.00"))),
            po_count=len(vals),
        )
        for (period, cur), vals in sorted(time_buckets.items())
    ]

    # PO lifecycle status breakdown
    po_status_counts: dict[str, int] = defaultdict(int)
    for po in curr_pos_all:
        po_status_counts[po.status or "Draft"] += 1
    po_by_lifecycle = [StatusCountItem(status=k, count=v) for k, v in sorted(po_status_counts.items())]

    # Spending by category & currency
    cat_buckets: dict[tuple[str, str], list[Decimal]] = defaultdict(list)
    cur_totals = {c.currency: c.total_spend for c in spend_by_currency}
    for po in curr_spend_pos:
        pr = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
        cat = (pr.category if pr and pr.category else None) or "Uncategorized"
        cur = (po.currency or "INR").upper()
        cat_buckets[(cat, cur)].append(Decimal(str(po.total_amount or 0)))

    spending_by_category = []
    for (cat, cur), vals in cat_buckets.items():
        tot = _q2(sum(vals, Decimal("0.00")))
        denom = cur_totals.get(cur, Decimal("0.00"))
        share = _q1((tot / denom) * Decimal("100")) if denom > 0 else Decimal("0.0")
        spending_by_category.append(
            CategorySpendItem(category=cat, currency=cur, total_spend=tot, po_count=len(vals), share_percent=share)
        )
    spending_by_category.sort(key=lambda x: x.total_spend, reverse=True)

    # Spending by supplier & currency
    sup_buckets: dict[tuple[UUID | None, str, str], list[Decimal]] = defaultdict(list)
    for po in curr_spend_pos:
        sup = sup_map.get(po.supplier_id) if po.supplier_id else None
        sup_name = sup.name if sup else "Unknown Supplier"
        cur = (po.currency or "INR").upper()
        sup_buckets[(po.supplier_id, sup_name, cur)].append(Decimal(str(po.total_amount or 0)))

    spending_by_supplier = []
    for (sid, sname, cur), vals in sup_buckets.items():
        tot = _q2(sum(vals, Decimal("0.00")))
        denom = cur_totals.get(cur, Decimal("0.00"))
        share = _q1((tot / denom) * Decimal("100")) if denom > 0 else Decimal("0.0")
        spending_by_supplier.append(
            SupplierSpendItem(
                supplier_id=sid,
                supplier_name=sname,
                currency=cur,
                total_spend=tot,
                po_count=len(vals),
                share_percent=share,
            )
        )
    spending_by_supplier.sort(key=lambda x: x.total_spend, reverse=True)

    # PR status breakdown in period
    curr_prs = [p for p in prs if _in_window(p.created_at, window.start_date, window.end_date)]
    pr_status_counts: dict[str, int] = defaultdict(int)
    for pr in curr_prs:
        pr_status_counts[pr.status or "draft"] += 1
    pr_by_status = [StatusCountItem(status=k, count=v) for k, v in sorted(pr_status_counts.items())]

    # Monthly activity
    monthly_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"prs": 0, "quots": 0, "pos": 0, "delivered": 0}
    )
    for pr in curr_prs:
        dt = _to_utc(pr.created_at)
        if dt:
            monthly_map[dt.strftime("%Y-%m")]["prs"] += 1
    for q in quotations:
        if _in_window(q.created_at, window.start_date, window.end_date):
            dt = _to_utc(q.created_at)
            if dt:
                monthly_map[dt.strftime("%Y-%m")]["quots"] += 1
    for po in curr_pos_all:
        dt = _to_utc(po.created_at)
        if dt:
            monthly_map[dt.strftime("%Y-%m")]["pos"] += 1
            if po.status == "Delivered":
                monthly_map[dt.strftime("%Y-%m")]["delivered"] += 1

    monthly_activity = [
        MonthlyActivityItem(
            month=m,
            purchase_requests_count=counts["prs"],
            quotations_count=counts["quots"],
            purchase_orders_count=counts["pos"],
            delivered_pos_count=counts["delivered"],
        )
        for m, counts in sorted(monthly_map.items())
    ]

    return AnalyticsOverviewResponse(
        window=window,
        spend_basis_note="Awarded PO Value (approved, non-cancelled POs; reflects committed PO value rather than invoice payments).",
        primary_currency=primary_currency,
        spend_by_currency=spend_by_currency,
        total_purchase_orders=total_po_metric,
        active_purchase_requests=active_pr_metric,
        pending_approvals=pending_metric,
        open_purchase_orders=open_po_metric,
        delivered_purchase_orders=delivered_po_metric,
        delayed_purchase_orders=delayed_po_metric,
        spend_over_time=spend_over_time,
        po_by_lifecycle_status=po_by_lifecycle,
        spending_by_category=spending_by_category,
        spending_by_supplier=spending_by_supplier,
        pr_by_status=pr_by_status,
        monthly_activity=monthly_activity,
        has_data=bool(curr_pos_all or curr_prs or quotations),
    )


# ---------------------------------------------------------------------------
# 2. Spend Analysis & Reporting
# ---------------------------------------------------------------------------

def get_spend_analysis(
    db: Session,
    *,
    organization_id: UUID,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    currency: str | None = None,
    category: str | None = None,
    supplier_id: UUID | None = None,
    purchase_request_id: UUID | None = None,
    po_status: str | None = None,
    page: int = 1,
    page_size: int = 25,
    now: datetime | None = None,
) -> SpendAnalysisResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    curr_filter = _validate_currency_filter(currency)
    status_filter = _validate_po_status_filter(po_status)
    clean_cat = category.strip().lower() if category and category.strip() else None

    data = _fetch_org_datasets(db, organization_id)
    pr_map = {p.id: p for p in data["prs"]}
    sup_map = {s.id: s for s in data["suppliers"]}

    def _matches(po: PurchaseOrder) -> bool:
        if po.approval_status != "approved" or po.status == "Cancelled":
            return False
        if curr_filter and (po.currency or "INR").upper() != curr_filter:
            return False
        if status_filter and po.status != status_filter:
            return False
        if supplier_id and po.supplier_id != supplier_id:
            return False
        if purchase_request_id and po.purchase_request_id != purchase_request_id:
            return False
        if clean_cat:
            pr = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
            cat = ((pr.category if pr and pr.category else None) or "Uncategorized").lower()
            if cat != clean_cat:
                return False
        return True

    curr_pos = [
        po for po in data["pos"]
        if _in_window(po.created_at, window.start_date, window.end_date) and _matches(po)
    ]
    prev_pos = [
        po for po in data["pos"]
        if _in_window(po.created_at, window.previous_start_date, window.previous_end_date) and _matches(po)
    ]

    totals_by_currency = _aggregate_currency_totals(curr_pos, prev_pos)
    cur_totals = {c.currency: c.total_spend for c in totals_by_currency}

    cat_buckets: dict[tuple[str, str], list[Decimal]] = defaultdict(list)
    sup_buckets: dict[tuple[UUID | None, str, str], list[Decimal]] = defaultdict(list)
    status_counts: dict[str, int] = defaultdict(int)
    time_buckets: dict[tuple[str, str], list[Decimal]] = defaultdict(list)

    for po in curr_pos:
        pr = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
        sup = sup_map.get(po.supplier_id) if po.supplier_id else None
        cat_name = (pr.category if pr and pr.category else None) or "Uncategorized"
        sup_name = sup.name if sup else "Unknown Supplier"
        cur = (po.currency or "INR").upper()
        amt = Decimal(str(po.total_amount or 0))

        cat_buckets[(cat_name, cur)].append(amt)
        sup_buckets[(po.supplier_id, sup_name, cur)].append(amt)
        status_counts[po.status or "Draft"] += 1
        dt = _to_utc(po.approved_at) or _to_utc(po.created_at) or window.start_date
        time_buckets[(dt.strftime("%Y-%m"), cur)].append(amt)

    by_category = [
        CategorySpendItem(
            category=cat_name,
            currency=cur,
            total_spend=_q2(sum(vals, Decimal("0.00"))),
            po_count=len(vals),
            share_percent=_q1((_q2(sum(vals, Decimal("0.00"))) / cur_totals[cur]) * Decimal("100"))
            if cur_totals.get(cur, Decimal("0")) > 0
            else Decimal("0.0"),
        )
        for (cat_name, cur), vals in cat_buckets.items()
    ]
    by_category.sort(key=lambda x: x.total_spend, reverse=True)

    by_supplier = [
        SupplierSpendItem(
            supplier_id=sid,
            supplier_name=sname,
            currency=cur,
            total_spend=_q2(sum(vals, Decimal("0.00"))),
            po_count=len(vals),
            share_percent=_q1((_q2(sum(vals, Decimal("0.00"))) / cur_totals[cur]) * Decimal("100"))
            if cur_totals.get(cur, Decimal("0")) > 0
            else Decimal("0.0"),
        )
        for (sid, sname, cur), vals in sup_buckets.items()
    ]
    by_supplier.sort(key=lambda x: x.total_spend, reverse=True)

    by_status = [StatusCountItem(status=k, count=v) for k, v in sorted(status_counts.items())]
    over_time = [
        SpendTimeBucketItem(
            period=p,
            currency=c,
            total_spend=_q2(sum(vals, Decimal("0.00"))),
            po_count=len(vals),
        )
        for (p, c), vals in sorted(time_buckets.items())
    ]

    curr_pos_sorted = sorted(curr_pos, key=lambda p: str(p.created_at or ""), reverse=True)
    start_idx = max(0, (page - 1) * page_size)
    paged_pos = curr_pos_sorted[start_idx : start_idx + page_size]

    records = []
    for po in paged_pos:
        pr = pr_map.get(po.purchase_request_id) if po.purchase_request_id else None
        sup = sup_map.get(po.supplier_id) if po.supplier_id else None
        records.append(
            PurchaseOrderSpendDetailItem(
                po_id=po.id,
                po_number=po.po_number,
                supplier_name=sup.name if sup else "Unknown Supplier",
                category=(pr.category if pr and pr.category else None) or "Uncategorized",
                purchase_request_title=pr.title if pr else None,
                currency=(po.currency or "INR").upper(),
                total_amount=_q2(Decimal(str(po.total_amount or 0))),
                approval_status=po.approval_status,
                status=po.status or "Draft",
                created_at=po.created_at,
            )
        )

    return SpendAnalysisResponse(
        window=window,
        spend_basis_note="Awarded PO Value (excludes Cancelled and unapproved POs; multi-currency totals kept separate).",
        applied_filters={
            "currency": curr_filter,
            "category": category,
            "supplier_id": str(supplier_id) if supplier_id else None,
            "purchase_request_id": str(purchase_request_id) if purchase_request_id else None,
            "status": status_filter,
        },
        totals_by_currency=totals_by_currency,
        by_category=by_category,
        by_supplier=by_supplier,
        by_status=by_status,
        over_time=over_time,
        records=records,
        total_records=len(curr_pos_sorted),
        page=page,
        page_size=page_size,
    )


# ---------------------------------------------------------------------------
# 3. Supplier Performance Intelligence
# ---------------------------------------------------------------------------

def get_supplier_performance(
    db: Session,
    *,
    organization_id: UUID,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    currency: str | None = None,
    sort_by: str = "total_spend",
    sort_dir: str = "desc",
    page: int = 1,
    page_size: int = 25,
    now: datetime | None = None,
) -> SupplierPerformanceResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    curr_filter = _validate_currency_filter(currency)
    data = _fetch_org_datasets(db, organization_id)

    sup_map = {s.id: s for s in data["suppliers"]}
    ship_by_po: dict[UUID, list[PurchaseOrderShipment]] = defaultdict(list)
    for sh in data["shipments"]:
        ship_by_po[sh.purchase_order_id].append(sh)

    conf_by_po: dict[UUID, list[PurchaseOrderDeliveryConfirmation]] = defaultdict(list)
    for c in data["confirmations"]:
        conf_by_po[c.purchase_order_id].append(c)

    acks_by_po: dict[UUID, list[PurchaseOrderAcknowledgement]] = defaultdict(list)
    for a in data["acks"]:
        acks_by_po[a.purchase_order_id].append(a)

    disp_by_po: dict[UUID, list[PurchaseOrderDispatch]] = defaultdict(list)
    for d in data["dispatches"]:
        disp_by_po[d.purchase_order_id].append(d)

    pos_by_sup: dict[UUID, list[PurchaseOrder]] = defaultdict(list)
    for po in data["pos"]:
        if not po.supplier_id:
            continue
        if not _in_window(po.created_at, window.start_date, window.end_date):
            continue
        if curr_filter and (po.currency or "INR").upper() != curr_filter:
            continue
        pos_by_sup[po.supplier_id].append(po)

    items: list[SupplierPerformanceItem] = []
    for sid, sup in sup_map.items():
        sup_pos = pos_by_sup.get(sid, [])
        exclusions: list[str] = []

        # Cancelled POs excluded from spend and delivered counts
        active_or_done_pos = [
            po for po in sup_pos
            if po.approval_status == "approved" and po.status != "Cancelled"
        ]
        cancelled_cnt = sum(1 for po in sup_pos if po.status == "Cancelled")
        if cancelled_cnt:
            exclusions.append(f"Excluded {cancelled_cnt} cancelled PO(s) from spend and delivery rate.")

        currency_totals = _aggregate_currency_totals(active_or_done_pos, [])
        awarded_count = len(active_or_done_pos)
        delivered_pos = [po for po in active_or_done_pos if po.status == "Delivered"]
        outstanding_count = sum(1 for po in active_or_done_pos if po.status in ("Issued", "In Transit"))

        on_time_eligible = 0
        on_time_count = 0
        late_count = 0
        delivery_durations: list[Decimal] = []

        for po in delivered_pos:
            actual_dt = _actual_delivery_timestamp(po, conf_by_po.get(po.id, []))
            expected_dt = _expected_delivery_timestamp(po, ship_by_po.get(po.id, []))
            start_dt = _to_utc(po.sent_to_supplier_at) or _to_utc(po.approved_at) or _to_utc(po.created_at)

            if actual_dt is not None and start_dt is not None and actual_dt >= start_dt:
                days = Decimal(str((actual_dt - start_dt).total_seconds() / 86400.0))
                delivery_durations.append(_q1(days))

            if actual_dt is not None and expected_dt is not None:
                on_time_eligible += 1
                if actual_dt <= expected_dt:
                    on_time_count += 1
                else:
                    late_count += 1
            else:
                exclusions.append(f"PO {po.po_number} omitted from on-time calculation (missing expected or actual delivery date).")

        on_time_rate = (
            _q1((Decimal(on_time_count) / Decimal(on_time_eligible)) * Decimal("100"))
            if on_time_eligible > 0
            else None
        )
        avg_del_days = (
            _q1(sum(delivery_durations, Decimal("0.0")) / Decimal(len(delivery_durations)))
            if delivery_durations
            else None
        )

        # Acknowledgement & Dispatch-to-Ack duration
        dispatched_pos = [
            po for po in active_or_done_pos
            if any(d.dispatch_status == "sent" for d in disp_by_po.get(po.id, []))
        ]
        dispatched_count = len(dispatched_pos)
        ack_count = 0
        issue_count = 0
        ack_hours: list[Decimal] = []

        for po in dispatched_pos:
            po_acks = acks_by_po.get(po.id, [])
            rev_acks = [a for a in po_acks if int(a.revision_number or 1) == int(po.revision_number or 1)]
            if any(a.status == "acknowledged" for a in rev_acks):
                ack_count += 1
            if any(a.status == "issue_raised" for a in po_acks):
                issue_count += 1

            sent_dispatches = [
                d for d in disp_by_po.get(po.id, [])
                if d.dispatch_status == "sent" and d.sent_at is not None and int(d.revision_number or 1) == int(po.revision_number or 1)
            ]
            if sent_dispatches and rev_acks:
                sent_dt = _to_utc(sent_dispatches[0].sent_at)
                ack_dt = _to_utc(rev_acks[0].acknowledged_at)
                if sent_dt and ack_dt and ack_dt >= sent_dt:
                    ack_hours.append(_q1(Decimal(str((ack_dt - sent_dt).total_seconds() / 3600.0))))

        ack_rate = (
            _q1((Decimal(ack_count) / Decimal(dispatched_count)) * Decimal("100"))
            if dispatched_count > 0
            else None
        )
        issue_rate = (
            _q1((Decimal(issue_count) / Decimal(dispatched_count)) * Decimal("100"))
            if dispatched_count > 0
            else None
        )
        avg_ack_hours = (
            _q1(sum(ack_hours, Decimal("0.0")) / Decimal(len(ack_hours)))
            if ack_hours
            else None
        )

        # Transparent deterministic composite score ONLY when sufficient delivery & dispatch evidence exists
        composite_score: Decimal | None = None
        if on_time_rate is not None and ack_rate is not None and issue_rate is not None:
            no_issue_score = max(Decimal("0.0"), Decimal("100.0") - issue_rate)
            raw_score = (
                Decimal("0.60") * on_time_rate
                + Decimal("0.25") * ack_rate
                + Decimal("0.15") * no_issue_score
            )
            composite_score = _q1(raw_score)

        if awarded_count == 0 or (on_time_rate is None and ack_rate is None):
            tier = "Insufficient Data"
        elif composite_score is not None and composite_score >= Decimal("85.0"):
            tier = "Reliable"
        elif composite_score is not None and composite_score >= Decimal("65.0"):
            tier = "Monitor"
        elif composite_score is not None:
            tier = "Needs Attention"
        else:
            tier = "Insufficient Delivery Evidence"

        items.append(
            SupplierPerformanceItem(
                supplier_id=sid,
                supplier_name=sup.name,
                supplier_status=sup.status,
                currency_totals=currency_totals,
                awarded_po_count=awarded_count,
                delivered_po_count=len(delivered_pos),
                outstanding_po_count=outstanding_count,
                late_deliveries_count=late_count,
                on_time_eligible_count=on_time_eligible,
                on_time_delivery_rate=on_time_rate,
                average_delivery_days=avg_del_days,
                dispatched_count=dispatched_count,
                acknowledged_count=ack_count,
                issue_raised_count=issue_count,
                acknowledgement_rate=ack_rate,
                issue_frequency_rate=issue_rate,
                average_dispatch_to_ack_hours=avg_ack_hours,
                composite_score=composite_score,
                performance_tier=tier,
                exclusion_notes=exclusions,
            )
        )

    reverse = (sort_dir or "desc").lower() != "asc"

    def _sort_key(item: SupplierPerformanceItem):
        primary_spend = item.currency_totals[0].total_spend if item.currency_totals else Decimal("-1")
        if sort_by == "po_count":
            return item.awarded_po_count
        if sort_by == "delivered_count":
            return item.delivered_po_count
        if sort_by == "on_time_rate":
            return item.on_time_delivery_rate if item.on_time_delivery_rate is not None else Decimal("-1")
        if sort_by == "avg_delivery_days":
            return item.average_delivery_days if item.average_delivery_days is not None else Decimal("999999")
        if sort_by == "acknowledgement_rate":
            return item.acknowledgement_rate if item.acknowledgement_rate is not None else Decimal("-1")
        if sort_by == "outstanding_count":
            return item.outstanding_po_count
        return primary_spend

    items.sort(key=_sort_key, reverse=reverse)
    start_idx = max(0, (page - 1) * page_size)
    paged = items[start_idx : start_idx + page_size]

    return SupplierPerformanceResponse(
        window=window,
        formula_documentation=(
            "Composite Score = 0.60 * On-Time Delivery Rate + 0.25 * Acknowledgement Rate "
            "+ 0.15 * (100 - Issue Frequency Rate). Computed only when supplier has >=1 dispatched PO "
            "and >=1 delivered PO with both expected and confirmed actual delivery dates; otherwise marked 'Insufficient Data'."
        ),
        suppliers=paged,
        total_suppliers=len(items),
        page=page,
        page_size=page_size,
    )


# ---------------------------------------------------------------------------
# 4. Quotation & Sourcing Intelligence
# ---------------------------------------------------------------------------

def get_quotation_intelligence(
    db: Session,
    *,
    organization_id: UUID,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    now: datetime | None = None,
) -> QuotationIntelligenceResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    data = _fetch_org_datasets(db, organization_id)

    rfqs = [r for r in data["rfqs"] if _in_window(r.created_at, window.start_date, window.end_date)]
    quotations = [q for q in data["quotations"] if _in_window(q.created_at, window.start_date, window.end_date)]
    prs = {p.id: p for p in data["prs"]}
    awarded_quot_ids = {
        po.quotation_id for po in data["pos"]
        if po.quotation_id and po.approval_status == "approved" and po.status != "Cancelled"
    }

    quots_by_rfq: dict[UUID, list[Quotation]] = defaultdict(list)
    quots_by_pr: dict[UUID, list[Quotation]] = defaultdict(list)
    for q in quotations:
        if q.rfq_id:
            quots_by_rfq[q.rfq_id].append(q)
        quots_by_pr[q.purchase_request_id].append(q)

    avg_quots_per_rfq = (
        _q1(Decimal(len(quotations)) / Decimal(len(rfqs))) if rfqs else None
    )
    rfqs_no_resp = [r for r in rfqs if r.status in ("published", "closed", "expired") and len(quots_by_rfq.get(r.id, [])) == 0]

    evaluated = 0
    eligible = 0
    disqualified = 0
    outcomes: dict[str, int] = defaultdict(int)
    sourcing_insights: list[SourcingAlertItem] = []

    for q in quotations:
        if q.evaluation_status == "evaluated" and isinstance(q.evaluation_result, dict):
            evaluated += 1
            ev = q.evaluation_result
            if ev.get("is_disqualified"):
                disqualified += 1
                outcomes["disqualified"] += 1
            elif ev.get("is_eligible_for_ranking"):
                eligible += 1
                outcomes[str(ev.get("overall_status") or "compliant")] += 1
            else:
                outcomes[str(ev.get("overall_status") or "pending")] += 1
        else:
            outcomes["not_evaluated"] += 1

    # Single-bid vs competitive sourcing + bid variance per PR (same currency only)
    single_bid_count = 0
    competitive_count = 0
    variances: list[Decimal] = []

    for pr_id, pr_quots in quots_by_pr.items():
        pr_obj = prs.get(pr_id)
        pr_title = pr_obj.title if pr_obj else f"PR {str(pr_id)[:8]}"
        elig_bids = [
            q for q in pr_quots
            if q.evaluation_status == "evaluated"
            and isinstance(q.evaluation_result, dict)
            and q.evaluation_result.get("is_eligible_for_ranking")
            and not q.evaluation_result.get("is_disqualified")
        ]
        if len(elig_bids) == 1:
            single_bid_count += 1
            sourcing_insights.append(
                SourcingAlertItem(
                    code="single_eligible_bid",
                    title="Single Eligible Quotation",
                    description=f"'{pr_title}' has only 1 eligible quotation ({len(pr_quots)} total submitted).",
                    entity_type="purchase_request",
                    entity_id=pr_id,
                    reference_label=pr_title,
                    recommended_action="Consider inviting additional approved suppliers before award if schedule permits.",
                )
            )
        elif len(elig_bids) >= 2:
            competitive_count += 1
            # Group by currency to avoid mixing currencies in variance
            by_cur: dict[str, list[Decimal]] = defaultdict(list)
            for b in elig_bids:
                if b.total_amount and Decimal(str(b.total_amount)) > 0:
                    by_cur[(b.currency or "INR").upper()].append(Decimal(str(b.total_amount)))
            for cur, amts in by_cur.items():
                if len(amts) >= 2:
                    min_v = min(amts)
                    max_v = max(amts)
                    var_pct = _q1(((max_v - min_v) / min_v) * Decimal("100"))
                    variances.append(var_pct)
                    if var_pct >= Decimal("25.0"):
                        sourcing_insights.append(
                            SourcingAlertItem(
                                code="high_bid_variance",
                                title="High Bid Price Spread",
                                description=f"Eligible {cur} bids for '{pr_title}' vary by {var_pct}% ({min_v:,.2f} to {max_v:,.2f}).",
                                entity_type="purchase_request",
                                entity_id=pr_id,
                                reference_label=pr_title,
                                recommended_action="Verify scope parity and unit assumptions across quotations.",
                            )
                        )

        disq_in_pr = sum(
            1 for q in pr_quots
            if isinstance(q.evaluation_result, dict) and q.evaluation_result.get("is_disqualified")
        )
        if disq_in_pr >= 2:
            sourcing_insights.append(
                SourcingAlertItem(
                    code="frequent_disqualifications",
                    title="Repeated Spec Disqualifications",
                    description=f"{disq_in_pr} of {len(pr_quots)} quotations failed mandatory specs on '{pr_title}'.",
                    entity_type="purchase_request",
                    entity_id=pr_id,
                    reference_label=pr_title,
                    recommended_action="Clarify mandatory technical tolerances in RFQ specifications.",
                )
            )

    for r in rfqs_no_resp:
        sourcing_insights.append(
            SourcingAlertItem(
                code="rfq_no_responses",
                title="RFQ Without Supplier Quotations",
                description=f"{r.rfq_number} ({r.title}) has received 0 quotations.",
                entity_type="rfq",
                entity_id=r.id,
                reference_label=r.rfq_number,
                recommended_action="Send supplier reminders or invite additional verified suppliers.",
            )
        )

    avg_variance = (
        _q1(sum(variances, Decimal("0.0")) / Decimal(len(variances)))
        if variances
        else None
    )
    converted_count = sum(1 for q in quotations if q.id in awarded_quot_ids)
    conversion_rate = (
        _q1((Decimal(converted_count) / Decimal(len(quotations))) * Decimal("100"))
        if quotations
        else None
    )

    return QuotationIntelligenceResponse(
        window=window,
        total_quotations_received=len(quotations),
        total_rfqs=len(rfqs),
        average_quotations_per_rfq=avg_quots_per_rfq,
        rfqs_with_no_responses=len(rfqs_no_resp),
        evaluated_quotations_count=evaluated,
        eligible_quotations_count=eligible,
        disqualified_quotations_count=disqualified,
        single_bid_events_count=single_bid_count,
        competitive_events_count=competitive_count,
        average_price_variance_percent=avg_variance,
        quotation_to_awarded_po_conversion_rate=conversion_rate,
        evaluation_outcomes=[StatusCountItem(status=k, count=v) for k, v in sorted(outcomes.items())],
        sourcing_insights=sourcing_insights,
    )


# ---------------------------------------------------------------------------
# 5. Cycle-Time Analysis
# ---------------------------------------------------------------------------

def _avg_days_from_pairs(pairs: list[tuple[datetime | None, datetime | None]]) -> tuple[Decimal | None, int]:
    diffs: list[Decimal] = []
    for start_raw, end_raw in pairs:
        s = _to_utc(start_raw)
        e = _to_utc(end_raw)
        if s is not None and e is not None and e >= s:
            diffs.append(Decimal(str((e - s).total_seconds() / 86400.0)))
    if not diffs:
        return None, 0
    return _q1(sum(diffs, Decimal("0.0")) / Decimal(len(diffs))), len(diffs)


def get_cycle_time_analysis(
    db: Session,
    *,
    organization_id: UUID,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    now: datetime | None = None,
) -> CycleTimeAnalysisResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    ref_now = _to_utc(now) or datetime.now(timezone.utc)
    data = _fetch_org_datasets(db, organization_id)

    prs = {p.id: p for p in data["prs"]}
    rfqs = {r.id: r for r in data["rfqs"]}
    pos = [
        po for po in data["pos"]
        if _in_window(po.created_at, window.start_date, window.end_date) and po.status != "Cancelled"
    ]
    quots_by_rfq: dict[UUID, list[Quotation]] = defaultdict(list)
    for q in data["quotations"]:
        if q.rfq_id:
            quots_by_rfq[q.rfq_id].append(q)

    acks_by_po: dict[UUID, list[PurchaseOrderAcknowledgement]] = defaultdict(list)
    for a in data["acks"]:
        acks_by_po[a.purchase_order_id].append(a)

    conf_by_po: dict[UUID, list[PurchaseOrderDeliveryConfirmation]] = defaultdict(list)
    for c in data["confirmations"]:
        conf_by_po[c.purchase_order_id].append(c)

    # Milestone pairs
    pr_to_delivery_pairs: list[tuple[datetime | None, datetime | None]] = []
    po_approval_pairs: list[tuple[datetime | None, datetime | None]] = []
    dispatch_to_ack_pairs: list[tuple[datetime | None, datetime | None]] = []
    dispatch_to_delivery_pairs: list[tuple[datetime | None, datetime | None]] = []

    for po in pos:
        po_approval_pairs.append((po.created_at, po.approved_at))
        rev_acks = [a for a in acks_by_po.get(po.id, []) if int(a.revision_number or 1) == int(po.revision_number or 1)]
        if rev_acks:
            dispatch_to_ack_pairs.append((po.sent_to_supplier_at, rev_acks[0].acknowledged_at))
        actual_del = _actual_delivery_timestamp(po, conf_by_po.get(po.id, []))
        if actual_del:
            dispatch_to_delivery_pairs.append((po.sent_to_supplier_at, actual_del))
            pr = prs.get(po.purchase_request_id) if po.purchase_request_id else None
            if pr:
                pr_to_delivery_pairs.append((pr.created_at, actual_del))

    supplier_response_pairs: list[tuple[datetime | None, datetime | None]] = []
    for r_id, r in rfqs.items():
        if _in_window(r.created_at, window.start_date, window.end_date) and r.published_at:
            for q in quots_by_rfq.get(r_id, []):
                supplier_response_pairs.append((r.published_at, q.created_at))

    m1_val, m1_cnt = _avg_days_from_pairs(pr_to_delivery_pairs)
    m2_val, m2_cnt = _avg_days_from_pairs(po_approval_pairs)
    m3_val, m3_cnt = _avg_days_from_pairs(supplier_response_pairs)
    m4_val, m4_cnt = _avg_days_from_pairs(dispatch_to_ack_pairs)
    m5_val, m5_cnt = _avg_days_from_pairs(dispatch_to_delivery_pairs)

    metrics = [
        CycleTimeMetricItem(
            key="end_to_end_cycle_days",
            label="End-to-End Procurement Cycle",
            average_calendar_days=m1_val,
            sample_size=m1_cnt,
            note="PR creation -> Buyer delivery confirmation (calendar days; records missing either timestamp omitted).",
        ),
        CycleTimeMetricItem(
            key="po_approval_days",
            label="PO Approval Turnaround",
            average_calendar_days=m2_val,
            sample_size=m2_cnt,
            note="PO generation -> Final PO approval timestamp (calendar days).",
        ),
        CycleTimeMetricItem(
            key="rfq_supplier_response_days",
            label="Supplier RFQ Response Time",
            average_calendar_days=m3_val,
            sample_size=m3_cnt,
            note="RFQ publication -> Quotation submission timestamp (calendar days).",
        ),
        CycleTimeMetricItem(
            key="dispatch_to_ack_days",
            label="Dispatch to Acknowledgement",
            average_calendar_days=m4_val,
            sample_size=m4_cnt,
            note="PO dispatch timestamp -> Supplier portal acknowledgement (calendar days).",
        ),
        CycleTimeMetricItem(
            key="dispatch_to_delivery_days",
            label="Dispatch to Delivery Confirmation",
            average_calendar_days=m5_val,
            sample_size=m5_cnt,
            note="PO dispatch timestamp -> Buyer confirmed delivery (calendar days).",
        ),
    ]

    # Longest-running active processes
    active_items: list[ActiveProcessDurationItem] = []
    for po in data["pos"]:
        if po.status in ("Draft", "Issued", "In Transit"):
            started = _to_utc(po.created_at)
            if started:
                elapsed = _q1(Decimal(str(max(0.0, (ref_now - started).total_seconds() / 86400.0))))
                pr = prs.get(po.purchase_request_id) if po.purchase_request_id else None
                active_items.append(
                    ActiveProcessDurationItem(
                        entity_type="purchase_order",
                        entity_id=po.id,
                        reference_label=po.po_number,
                        title=pr.title if pr else po.po_number,
                        current_status=f"{po.status} ({po.approval_status})",
                        elapsed_calendar_days=elapsed,
                        started_at=started,
                    )
                )
    active_items.sort(key=lambda x: x.elapsed_calendar_days, reverse=True)

    return CycleTimeAnalysisResponse(
        window=window,
        calendar_day_note="All durations are measured in UTC calendar days (86,400 seconds/day). Missing milestone timestamps are excluded rather than estimated.",
        metrics=metrics,
        longest_active_processes=active_items[:10],
    )


# ---------------------------------------------------------------------------
# 6. Operational Bottlenecks & Actionable Insights
# ---------------------------------------------------------------------------

def get_operational_bottlenecks(
    db: Session,
    *,
    organization_id: UUID,
    now: datetime | None = None,
) -> BottlenecksResponse:
    ref_now = _to_utc(now) or datetime.now(timezone.utc)
    data = _fetch_org_datasets(db, organization_id)

    sup_map = {s.id: s for s in data["suppliers"]}
    quots_by_rfq: dict[UUID, list[Quotation]] = defaultdict(list)
    for q in data["quotations"]:
        if q.rfq_id:
            quots_by_rfq[q.rfq_id].append(q)

    ship_by_po: dict[UUID, list[PurchaseOrderShipment]] = defaultdict(list)
    for sh in data["shipments"]:
        ship_by_po[sh.purchase_order_id].append(sh)

    items: list[OperationalBottleneckItem] = []

    # 1. PRs awaiting approval
    for pr in data["prs"]:
        if (pr.status or "").strip().lower().replace("_", " ") == "pending approval":
            items.append(
                OperationalBottleneckItem(
                    id=f"pr-pending-{pr.id}",
                    category="pr_awaiting_approval",
                    severity="medium",
                    what_happened=f"Purchase Request '{pr.title}' is awaiting approval.",
                    why_flagged="Requisition status is 'pending approval'.",
                    relevant_date=pr.created_at,
                    entity_type="purchase_request",
                    entity_id=pr.id,
                    reference_label=pr.title,
                    recommended_next_action="Review and decide on requisition approval.",
                    target_view="approvals",
                )
            )

    # 2–5 & 8–9. PO bottlenecks
    for po in data["pos"]:
        sup = sup_map.get(po.supplier_id) if po.supplier_id else None
        sup_name = sup.name if sup else None

        if po.approval_status == "pending_approval" and po.status != "Cancelled":
            items.append(
                OperationalBottleneckItem(
                    id=f"po-pending-approval-{po.id}",
                    category="po_awaiting_approval",
                    severity="medium",
                    what_happened=f"{po.po_number} is awaiting executive PO approval.",
                    why_flagged=f"PO approval_status is 'pending_approval' (Cycle #{po.revision_number}).",
                    relevant_date=po.resubmitted_at or po.created_at,
                    entity_type="purchase_order",
                    entity_id=po.id,
                    reference_label=po.po_number,
                    supplier_name=sup_name,
                    recommended_next_action="Approve, request changes, or assign an eligible approver.",
                    target_view="approvals",
                )
            )

        if po.supplier_dispatch_status in ("failed", "reconciliation_required") and po.status == "Issued":
            items.append(
                OperationalBottleneckItem(
                    id=f"po-dispatch-issue-{po.id}",
                    category="failed_dispatch",
                    severity="high",
                    what_happened=f"{po.po_number} supplier email dispatch status is '{po.supplier_dispatch_status}'.",
                    why_flagged="Supplier has not confirmed receipt because dispatch failed or requires reconciliation.",
                    relevant_date=po.created_at,
                    entity_type="purchase_order",
                    entity_id=po.id,
                    reference_label=po.po_number,
                    supplier_name=sup_name,
                    recommended_next_action="Inspect dispatch history and retry or reconcile dispatch.",
                    target_view="purchase-orders",
                )
            )

        if po.supplier_dispatch_status == "sent" and po.acknowledgement_status == "pending" and po.status not in ("Cancelled", "Delivered"):
            items.append(
                OperationalBottleneckItem(
                    id=f"po-unacknowledged-{po.id}",
                    category="awaiting_acknowledgement",
                    severity="medium",
                    what_happened=f"{po.po_number} was dispatched to {sup_name or 'supplier'} without acknowledgement yet.",
                    why_flagged="Dispatch succeeded but supplier acknowledgement_status remains 'pending'.",
                    relevant_date=po.sent_to_supplier_at,
                    entity_type="purchase_order",
                    entity_id=po.id,
                    reference_label=po.po_number,
                    supplier_name=sup_name,
                    recommended_next_action="Follow up with supplier to confirm PO receipt via portal.",
                    target_view="purchase-orders",
                )
            )

        if po.acknowledgement_status == "issue_raised" and po.status != "Cancelled":
            items.append(
                OperationalBottleneckItem(
                    id=f"po-supplier-issue-{po.id}",
                    category="unresolved_supplier_issue",
                    severity="high",
                    what_happened=f"{sup_name or 'Supplier'} raised an issue on {po.po_number}.",
                    why_flagged="Supplier blocked acceptance via Raise Issue on the PO portal.",
                    relevant_date=po.acknowledged_at,
                    entity_type="purchase_order",
                    entity_id=po.id,
                    reference_label=po.po_number,
                    supplier_name=sup_name,
                    recommended_next_action="Inspect issue details and either resolve or cancel/revise the PO.",
                    target_view="purchase-orders",
                )
            )

        if po.shipment_status == "delivery_reported" and po.status == "In Transit":
            items.append(
                OperationalBottleneckItem(
                    id=f"po-delivery-confirm-{po.id}",
                    category="awaiting_delivery_confirmation",
                    severity="medium",
                    what_happened=f"Supplier reported delivery arrival for {po.po_number}.",
                    why_flagged="Shipment status is 'delivery_reported' awaiting formal buyer goods confirmation.",
                    relevant_date=po.sent_to_supplier_at or po.created_at,
                    entity_type="purchase_order",
                    entity_id=po.id,
                    reference_label=po.po_number,
                    supplier_name=sup_name,
                    recommended_next_action="Verify physical receipt and confirm delivery in Purchase Orders.",
                    target_view="purchase-orders",
                )
            )

        if po.status in ("Issued", "In Transit"):
            exp = _expected_delivery_timestamp(po, ship_by_po.get(po.id, []))
            if exp is not None and ref_now > exp:
                overdue_days = int((ref_now - exp).total_seconds() // 86400)
                items.append(
                    OperationalBottleneckItem(
                        id=f"po-overdue-{po.id}",
                        category="overdue_delivery",
                        severity="high",
                        what_happened=f"{po.po_number} expected delivery passed ({overdue_days}d overdue).",
                        why_flagged="Expected delivery deadline has passed while PO remains open.",
                        relevant_date=exp,
                        entity_type="purchase_order",
                        entity_id=po.id,
                        reference_label=po.po_number,
                        supplier_name=sup_name,
                        recommended_next_action="Contact supplier for updated tracking ETA or escalate.",
                        target_view="purchase-orders",
                    )
                )

    # 6 & 7. RFQ bottlenecks
    for r in data["rfqs"]:
        r_quots = quots_by_rfq.get(r.id, [])
        if r.status == "published" and r.submission_deadline:
            dl = _to_utc(r.submission_deadline)
            if dl and timedelta(0) < (dl - ref_now) <= timedelta(hours=48):
                items.append(
                    OperationalBottleneckItem(
                        id=f"rfq-deadline-{r.id}",
                        category="rfq_approaching_deadline",
                        severity="medium",
                        what_happened=f"{r.rfq_number} submission deadline is within 48 hours.",
                        why_flagged=f"Currently published with {len(r_quots)} quotation(s) received.",
                        relevant_date=r.submission_deadline,
                        entity_type="rfq",
                        entity_id=r.id,
                        reference_label=r.rfq_number,
                        recommended_next_action="Send reminders to pending invited suppliers.",
                        target_view="rfqs",
                    )
                )
        if r.status in ("published", "closed") and len(r_quots) == 0:
            items.append(
                OperationalBottleneckItem(
                    id=f"rfq-no-resp-{r.id}",
                    category="rfq_no_responses",
                    severity="medium",
                    what_happened=f"{r.rfq_number} ({r.title}) has zero supplier quotations.",
                    why_flagged="No supplier submissions recorded against this RFQ.",
                    relevant_date=r.published_at or r.created_at,
                    entity_type="rfq",
                    entity_id=r.id,
                    reference_label=r.rfq_number,
                    recommended_next_action="Invite additional approved suppliers or follow up with invitees.",
                    target_view="rfqs",
                )
            )

    sev_rank = {"high": 0, "medium": 1, "low": 2}
    items.sort(key=lambda x: (sev_rank.get(x.severity, 9), str(x.relevant_date or "")))

    return BottlenecksResponse(
        generated_at=ref_now,
        total_bottlenecks=len(items),
        items=items,
    )


# ---------------------------------------------------------------------------
# 7. Data Dictionary & Reports Catalog + Secure CSV Exports
# ---------------------------------------------------------------------------

def get_reports_catalog_and_dictionary(
    *,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    now: datetime | None = None,
) -> ReportsCatalogResponse:
    window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
    dictionary = [
        AnalyticsDataDictionaryItem(
            metric_name="Total Procurement Spend (Awarded PO Value)",
            source_tables=["purchase_orders"],
            calculation="SUM(purchase_orders.total_amount) grouped per currency using Decimal arithmetic.",
            relevant_statuses="approval_status = 'approved' AND status != 'Cancelled'",
            time_basis="purchase_orders.created_at within selected period (time-series grouped by approved_at/created_at).",
            limitations="Represents committed PO value rather than settled invoice payments; currencies are never mixed.",
        ),
        AnalyticsDataDictionaryItem(
            metric_name="On-Time Delivery Rate",
            source_tables=["purchase_orders", "purchase_order_shipments", "purchase_order_delivery_confirmations"],
            calculation="(Count where actual_delivery <= expected_delivery) / (Count of Delivered POs with both dates) * 100.",
            relevant_statuses="status = 'Delivered' with buyer_confirmation",
            time_basis="PO created_at within selected period.",
            limitations="Excludes Cancelled POs and Delivered POs lacking expected_delivery or confirmed delivery_date; NULL when denominator is 0.",
        ),
        AnalyticsDataDictionaryItem(
            metric_name="Supplier Acknowledgement Rate",
            source_tables=["purchase_order_dispatches", "purchase_order_acknowledgements"],
            calculation="(Current-revision accepted POs / Dispatched POs) * 100.",
            relevant_statuses="dispatch_status = 'sent' AND acknowledgement status = 'acknowledged'",
            time_basis="PO created_at within selected period.",
            limitations="Revisions require fresh dispatch and acknowledgement; NULL when 0 POs dispatched.",
        ),
        AnalyticsDataDictionaryItem(
            metric_name="Bid Price Variance (%)",
            source_tables=["quotations"],
            calculation="((max_eligible_amount - min_eligible_amount) / min_eligible_amount) * 100 within same PR and currency.",
            relevant_statuses="evaluation_status = 'evaluated' AND is_eligible_for_ranking = true",
            time_basis="quotations.created_at within selected period.",
            limitations="Computed only when >=2 eligible bids share the same currency.",
        ),
        AnalyticsDataDictionaryItem(
            metric_name="Procurement Cycle Times",
            source_tables=["purchase_requests", "rfqs", "quotations", "purchase_orders", "purchase_order_acknowledgements", "purchase_order_delivery_confirmations"],
            calculation="Average (end_timestamp - start_timestamp) in calendar days (86,400s/day).",
            relevant_statuses="Non-cancelled records with both milestone timestamps present",
            time_basis="UTC timestamps recorded on source tables.",
            limitations="Measures calendar days, not business days; missing milestone timestamps are omitted.",
        ),
    ]
    reports = [
        {"report_type": "procurement_spend", "title": "Procurement Spend Report", "description": "Approved PO spend breakdown by currency, category, and supplier."},
        {"report_type": "supplier_performance", "title": "Supplier Performance Report", "description": "Delivery timeliness, acknowledgement rate, issues, and open commitments."},
        {"report_type": "po_status", "title": "Purchase Order Status Report", "description": "Complete PO lifecycle, dispatch, acknowledgement, and shipment snapshot."},
        {"report_type": "procurement_activity", "title": "Procurement Activity Report", "description": "Monthly volume of Purchase Requests, Quotations, POs, and Deliveries."},
    ]
    return ReportsCatalogResponse(window=window, available_reports=reports, data_dictionary=dictionary)


def export_analytics_csv(
    db: Session,
    *,
    organization_id: UUID,
    report_type: str,
    preset: str = "90d",
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    currency: str | None = None,
    now: datetime | None = None,
) -> tuple[str, bytes]:
    clean_type = (report_type or "").strip().lower()
    if clean_type not in ALLOWED_REPORT_TYPES:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Unsupported report_type '{report_type}'. Allowed: {', '.join(ALLOWED_REPORT_TYPES)}.",
        )

    buf = io.StringIO()
    writer = csv.writer(buf)

    if clean_type == "supplier_performance":
        perf = get_supplier_performance(
            db,
            organization_id=organization_id,
            preset=preset,
            start_date=start_date,
            end_date=end_date,
            currency=currency,
            page=1,
            page_size=500,
            now=now,
        )
        writer.writerow([
            "Supplier Name",
            "Verification Status",
            "Awarded POs",
            "Delivered POs",
            "Outstanding POs",
            "On-Time Delivery Rate (%)",
            "Avg Delivery Days",
            "Acknowledgement Rate (%)",
            "Issue Frequency (%)",
            "Performance Tier",
            "Currency Breakdown",
        ])
        for row in perf.suppliers:
            cur_summary = "; ".join(f"{c.currency} {c.total_spend}" for c in row.currency_totals) or "None"
            writer.writerow([
                sanitize_csv_cell(row.supplier_name),
                sanitize_csv_cell(row.supplier_status or ""),
                row.awarded_po_count,
                row.delivered_po_count,
                row.outstanding_po_count,
                str(row.on_time_delivery_rate) if row.on_time_delivery_rate is not None else "N/A",
                str(row.average_delivery_days) if row.average_delivery_days is not None else "N/A",
                str(row.acknowledgement_rate) if row.acknowledgement_rate is not None else "N/A",
                str(row.issue_frequency_rate) if row.issue_frequency_rate is not None else "N/A",
                sanitize_csv_cell(row.performance_tier),
                sanitize_csv_cell(cur_summary),
            ])
        filename = f"procureflow-supplier-performance-{perf.window.preset}.csv"

    elif clean_type == "procurement_spend":
        spend = get_spend_analysis(
            db,
            organization_id=organization_id,
            preset=preset,
            start_date=start_date,
            end_date=end_date,
            currency=currency,
            page=1,
            page_size=500,
            now=now,
        )
        writer.writerow([
            "PO Number",
            "Supplier",
            "Category",
            "Purchase Request",
            "Currency",
            "Awarded Amount",
            "Approval Status",
            "Lifecycle Status",
            "Created At (UTC)",
        ])
        for rec in spend.records:
            writer.writerow([
                sanitize_csv_cell(rec.po_number),
                sanitize_csv_cell(rec.supplier_name),
                sanitize_csv_cell(rec.category),
                sanitize_csv_cell(rec.purchase_request_title or ""),
                sanitize_csv_cell(rec.currency),
                str(rec.total_amount),
                sanitize_csv_cell(rec.approval_status),
                sanitize_csv_cell(rec.status),
                rec.created_at.isoformat() if rec.created_at else "",
            ])
        filename = f"procureflow-procurement-spend-{spend.window.preset}.csv"

    elif clean_type == "po_status":
        window = resolve_date_window(preset=preset, start_date=start_date, end_date=end_date, now=now)
        curr_filter = _validate_currency_filter(currency)
        data = _fetch_org_datasets(db, organization_id)
        sup_map = {s.id: s for s in data["suppliers"]}
        writer.writerow([
            "PO Number",
            "Supplier",
            "Currency",
            "Total Amount",
            "Approval Status",
            "Lifecycle Status",
            "Dispatch Status",
            "Acknowledgement Status",
            "Shipment Status",
            "Revision",
            "Created At (UTC)",
        ])
        for po in data["pos"]:
            if not _in_window(po.created_at, window.start_date, window.end_date):
                continue
            if curr_filter and (po.currency or "INR").upper() != curr_filter:
                continue
            sup = sup_map.get(po.supplier_id) if po.supplier_id else None
            writer.writerow([
                sanitize_csv_cell(po.po_number),
                sanitize_csv_cell(sup.name if sup else "Unknown"),
                sanitize_csv_cell((po.currency or "INR").upper()),
                str(_q2(Decimal(str(po.total_amount or 0)))),
                sanitize_csv_cell(po.approval_status),
                sanitize_csv_cell(po.status or "Draft"),
                sanitize_csv_cell(po.supplier_dispatch_status),
                sanitize_csv_cell(po.acknowledgement_status),
                sanitize_csv_cell(po.shipment_status),
                int(po.revision_number or 1),
                po.created_at.isoformat() if po.created_at else "",
            ])
        filename = f"procureflow-po-status-{window.preset}.csv"

    else:  # procurement_activity
        overview = get_analytics_overview(
            db,
            organization_id=organization_id,
            preset=preset,
            start_date=start_date,
            end_date=end_date,
            currency=currency,
            now=now,
        )
        writer.writerow([
            "Month",
            "Purchase Requests Created",
            "Quotations Received",
            "Purchase Orders Created",
            "Delivered Purchase Orders",
        ])
        for m in overview.monthly_activity:
            writer.writerow([
                sanitize_csv_cell(m.month),
                m.purchase_requests_count,
                m.quotations_count,
                m.purchase_orders_count,
                m.delivered_pos_count,
            ])
        filename = f"procureflow-procurement-activity-{overview.window.preset}.csv"

    return filename, buf.getvalue().encode("utf-8")
