"""
Pydantic Response Schemas for Phase 7: Procurement Intelligence & Operational Insights.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class DateWindowMetadata(BaseModel):
    preset: str
    start_date: datetime
    end_date: datetime
    previous_start_date: datetime
    previous_end_date: datetime


class CurrencyAmountSummary(BaseModel):
    currency: str
    total_spend: Decimal
    po_count: int
    average_po_value: Decimal
    previous_total_spend: Decimal | None = None
    percentage_change: Decimal | None = None
    comparison_note: str | None = None


class MetricComparisonSummary(BaseModel):
    label: str
    current_value: Decimal | int
    previous_value: Decimal | int | None = None
    percentage_change: Decimal | None = None
    comparison_note: str | None = None
    explanation: str


class StatusCountItem(BaseModel):
    status: str
    count: int


class SpendTimeBucketItem(BaseModel):
    period: str
    currency: str
    total_spend: Decimal
    po_count: int


class CategorySpendItem(BaseModel):
    category: str
    currency: str
    total_spend: Decimal
    po_count: int
    share_percent: Decimal


class SupplierSpendItem(BaseModel):
    supplier_id: UUID | None = None
    supplier_name: str
    currency: str
    total_spend: Decimal
    po_count: int
    share_percent: Decimal


class MonthlyActivityItem(BaseModel):
    month: str
    purchase_requests_count: int
    quotations_count: int
    purchase_orders_count: int
    delivered_pos_count: int


class AnalyticsOverviewResponse(BaseModel):
    window: DateWindowMetadata
    spend_basis_note: str
    primary_currency: str | None = None
    spend_by_currency: list[CurrencyAmountSummary] = Field(default_factory=list)
    total_purchase_orders: MetricComparisonSummary
    active_purchase_requests: MetricComparisonSummary
    pending_approvals: MetricComparisonSummary
    open_purchase_orders: MetricComparisonSummary
    delivered_purchase_orders: MetricComparisonSummary
    delayed_purchase_orders: MetricComparisonSummary
    spend_over_time: list[SpendTimeBucketItem] = Field(default_factory=list)
    po_by_lifecycle_status: list[StatusCountItem] = Field(default_factory=list)
    spending_by_category: list[CategorySpendItem] = Field(default_factory=list)
    spending_by_supplier: list[SupplierSpendItem] = Field(default_factory=list)
    pr_by_status: list[StatusCountItem] = Field(default_factory=list)
    monthly_activity: list[MonthlyActivityItem] = Field(default_factory=list)
    has_data: bool = False


class PurchaseOrderSpendDetailItem(BaseModel):
    po_id: UUID
    po_number: str
    supplier_name: str
    category: str
    purchase_request_title: str | None = None
    currency: str
    total_amount: Decimal
    approval_status: str
    status: str
    created_at: datetime | None = None


class SpendAnalysisResponse(BaseModel):
    window: DateWindowMetadata
    spend_basis_note: str
    applied_filters: dict[str, Any] = Field(default_factory=dict)
    totals_by_currency: list[CurrencyAmountSummary] = Field(default_factory=list)
    by_category: list[CategorySpendItem] = Field(default_factory=list)
    by_supplier: list[SupplierSpendItem] = Field(default_factory=list)
    by_status: list[StatusCountItem] = Field(default_factory=list)
    over_time: list[SpendTimeBucketItem] = Field(default_factory=list)
    records: list[PurchaseOrderSpendDetailItem] = Field(default_factory=list)
    total_records: int = 0
    page: int = 1
    page_size: int = 25


class SupplierPerformanceItem(BaseModel):
    supplier_id: UUID
    supplier_name: str
    supplier_status: str | None = None
    currency_totals: list[CurrencyAmountSummary] = Field(default_factory=list)
    awarded_po_count: int
    delivered_po_count: int
    outstanding_po_count: int
    late_deliveries_count: int
    on_time_eligible_count: int
    on_time_delivery_rate: Decimal | None = None
    average_delivery_days: Decimal | None = None
    dispatched_count: int
    acknowledged_count: int
    issue_raised_count: int
    acknowledgement_rate: Decimal | None = None
    issue_frequency_rate: Decimal | None = None
    average_dispatch_to_ack_hours: Decimal | None = None
    composite_score: Decimal | None = None
    performance_tier: str
    exclusion_notes: list[str] = Field(default_factory=list)


class SupplierPerformanceResponse(BaseModel):
    window: DateWindowMetadata
    formula_documentation: str
    suppliers: list[SupplierPerformanceItem] = Field(default_factory=list)
    total_suppliers: int = 0
    page: int = 1
    page_size: int = 25


class SourcingAlertItem(BaseModel):
    code: str
    title: str
    description: str
    entity_type: str
    entity_id: UUID
    reference_label: str
    recommended_action: str


class QuotationIntelligenceResponse(BaseModel):
    window: DateWindowMetadata
    total_quotations_received: int
    total_rfqs: int
    average_quotations_per_rfq: Decimal | None = None
    rfqs_with_no_responses: int
    evaluated_quotations_count: int
    eligible_quotations_count: int
    disqualified_quotations_count: int
    single_bid_events_count: int
    competitive_events_count: int
    average_price_variance_percent: Decimal | None = None
    quotation_to_awarded_po_conversion_rate: Decimal | None = None
    evaluation_outcomes: list[StatusCountItem] = Field(default_factory=list)
    sourcing_insights: list[SourcingAlertItem] = Field(default_factory=list)


class CycleTimeMetricItem(BaseModel):
    key: str
    label: str
    average_calendar_days: Decimal | None = None
    sample_size: int = 0
    unit: str = "calendar_days"
    note: str


class ActiveProcessDurationItem(BaseModel):
    entity_type: str
    entity_id: UUID
    reference_label: str
    title: str
    current_status: str
    elapsed_calendar_days: Decimal
    started_at: datetime


class CycleTimeAnalysisResponse(BaseModel):
    window: DateWindowMetadata
    calendar_day_note: str
    metrics: list[CycleTimeMetricItem] = Field(default_factory=list)
    longest_active_processes: list[ActiveProcessDurationItem] = Field(default_factory=list)


class OperationalBottleneckItem(BaseModel):
    id: str
    category: str
    severity: str  # "high" | "medium" | "low"
    what_happened: str
    why_flagged: str
    relevant_date: datetime | None = None
    entity_type: str
    entity_id: UUID
    reference_label: str
    supplier_name: str | None = None
    recommended_next_action: str
    target_view: str


class BottlenecksResponse(BaseModel):
    generated_at: datetime
    total_bottlenecks: int
    items: list[OperationalBottleneckItem] = Field(default_factory=list)


class AnalyticsDataDictionaryItem(BaseModel):
    metric_name: str
    source_tables: list[str]
    calculation: str
    relevant_statuses: str
    time_basis: str
    limitations: str


class ReportsCatalogResponse(BaseModel):
    window: DateWindowMetadata
    available_reports: list[dict[str, str]]
    data_dictionary: list[AnalyticsDataDictionaryItem]
