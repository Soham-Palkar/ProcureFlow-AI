import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpDown,
  ArrowUpRight,
  Award,
  BarChart3,
  BookOpen,
  Building2,
  Calendar,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  Info,
  Layers,
  Loader2,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import {
  AnalyticsDatePreset,
  AnalyticsOverviewResponse,
  AppView,
  BottlenecksResponse,
  CurrencyAmountSummary,
  CycleTimeAnalysisResponse,
  QuotationIntelligenceResponse,
  ReportsCatalogResponse,
  SpendAnalysisResponse,
  SupplierPerformanceItem,
  SupplierPerformanceResponse,
} from '../types/procurement';
import {
  AnalyticsQueryParams,
  downloadAnalyticsCsvApi,
  getAnalyticsOverviewApi,
  getCycleTimeAnalysisApi,
  getOperationalBottlenecksApi,
  getQuotationIntelligenceApi,
  getReportsCatalogApi,
  getSpendAnalysisApi,
  getSupplierPerformanceApi,
} from '../lib/api-client';

export type IntelligenceTabId =
  | 'overview'
  | 'spend'
  | 'suppliers'
  | 'quotations'
  | 'cycle-times'
  | 'bottlenecks'
  | 'reports';

export interface ProcurementIntelligenceViewProps {
  onNavigate?: (view: AppView, targetId?: string) => void;
  userRole?: string;
  initialTab?: IntelligenceTabId;
  initialPreset?: AnalyticsDatePreset;
  initialOverview?: AnalyticsOverviewResponse | null;
  initialSpend?: SpendAnalysisResponse | null;
  initialSupplierPerf?: SupplierPerformanceResponse | null;
  initialQuotations?: QuotationIntelligenceResponse | null;
  initialCycleTimes?: CycleTimeAnalysisResponse | null;
  initialBottlenecks?: BottlenecksResponse | null;
  initialReports?: ReportsCatalogResponse | null;
  initialError?: string | null;
  disableAutoFetch?: boolean;
}

const TABS: Array<{ id: IntelligenceTabId; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'spend', label: 'Spend Analysis' },
  { id: 'suppliers', label: 'Supplier Performance' },
  { id: 'quotations', label: 'Sourcing Intelligence' },
  { id: 'cycle-times', label: 'Cycle-Time Analysis' },
  { id: 'bottlenecks', label: 'Operational Bottlenecks' },
  { id: 'reports', label: 'Reports & Exports' },
];

const PRESET_OPTIONS: Array<{ id: AnalyticsDatePreset; label: string }> = [
  { id: '30d', label: 'Last 30 Days' },
  { id: '90d', label: 'Last 90 Days' },
  { id: '6m', label: 'Last 6 Months' },
  { id: '12m', label: 'Last 12 Months' },
  { id: 'custom', label: 'Custom Range' },
];

function toNumber(val: number | string | null | undefined): number {
  if (val === null || val === undefined || val === '') return 0;
  const parsed = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatMoney(val: number | string | null | undefined, currency = 'USD'): string {
  const num = toNumber(val);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency || 'USD'} ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
}

function formatPercent(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return 'N/A';
  const num = toNumber(val);
  return `${num.toFixed(1)}%`;
}

function formatDecimal(val: number | string | null | undefined, suffix = ''): string {
  if (val === null || val === undefined || val === '') return 'N/A';
  return `${toNumber(val).toFixed(1)}${suffix}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatStatusLabel(status: string): string {
  return status
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function CurrencySummaryBadges({ summaries }: { summaries: CurrencyAmountSummary[] }) {
  if (!summaries || summaries.length === 0) {
    return <p className="text-[13px] text-on-surface-variant font-medium">No committed PO spend in window</p>;
  }
  return (
    <div className="space-y-1.5">
      {summaries.map((item) => {
        const pct = item.percentage_change !== null && item.percentage_change !== undefined
          ? toNumber(item.percentage_change)
          : null;
        return (
          <div key={item.currency} className="flex items-baseline justify-between gap-2 flex-wrap">
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold text-on-surface tracking-tight">
                {formatMoney(item.total_spend, item.currency)}
              </span>
              <span className="text-[11px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-variant">
                {item.currency} · {item.po_count} PO{item.po_count === 1 ? '' : 's'}
              </span>
            </div>
            {pct !== null ? (
              <span
                className={`inline-flex items-center gap-0.5 text-[11px] font-semibold ${
                  pct >= 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {pct >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
                {pct >= 0 ? '+' : ''}
                {pct.toFixed(1)}% vs prior
              </span>
            ) : item.comparison_note ? (
              <span className="text-[11px] text-on-surface-variant" title={item.comparison_note}>
                Prior: N/A
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export const ProcurementIntelligenceView: React.FC<ProcurementIntelligenceViewProps> = ({
  onNavigate,
  userRole,
  initialTab = 'overview',
  initialPreset = '90d',
  initialOverview = null,
  initialSpend = null,
  initialSupplierPerf = null,
  initialQuotations = null,
  initialCycleTimes = null,
  initialBottlenecks = null,
  initialReports = null,
  initialError = null,
  disableAutoFetch = false,
}) => {
  const [activeTab, setActiveTab] = useState<IntelligenceTabId>(initialTab);
  const [preset, setPreset] = useState<AnalyticsDatePreset>(initialPreset);
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [appliedCustomStart, setAppliedCustomStart] = useState<string>('');
  const [appliedCustomEnd, setAppliedCustomEnd] = useState<string>('');
  const [selectedCurrency, setSelectedCurrency] = useState<string>('');

  // Tab-specific filters & pagination
  const [spendCategoryFilter, setSpendCategoryFilter] = useState<string>('');
  const [spendStatusFilter, setSpendStatusFilter] = useState<string>('');
  const [spendPage, setSpendPage] = useState<number>(1);
  const [supplierSortBy, setSupplierSortBy] = useState<string>('total_spend');
  const [supplierSortDir, setSupplierSortDir] = useState<'asc' | 'desc'>('desc');
  const [supplierPage, setSupplierPage] = useState<number>(1);

  // Data state
  const [overview, setOverview] = useState<AnalyticsOverviewResponse | null>(initialOverview);
  const [spendData, setSpendData] = useState<SpendAnalysisResponse | null>(initialSpend);
  const [supplierPerf, setSupplierPerf] = useState<SupplierPerformanceResponse | null>(initialSupplierPerf);
  const [quotationsData, setQuotationsData] = useState<QuotationIntelligenceResponse | null>(initialQuotations);
  const [cycleTimesData, setCycleTimesData] = useState<CycleTimeAnalysisResponse | null>(initialCycleTimes);
  const [bottlenecksData, setBottlenecksData] = useState<BottlenecksResponse | null>(initialBottlenecks);
  const [reportsData, setReportsData] = useState<ReportsCatalogResponse | null>(initialReports);

  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [exportingType, setExportingType] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [refreshCounter, setRefreshCounter] = useState<number>(0);

  const buildQueryParams = useCallback((): AnalyticsQueryParams => {
    const params: AnalyticsQueryParams = {
      preset,
      currency: selectedCurrency || undefined,
    };
    if (preset === 'custom' && appliedCustomStart && appliedCustomEnd) {
      params.start_date = appliedCustomStart;
      params.end_date = appliedCustomEnd;
    }
    return params;
  }, [preset, selectedCurrency, appliedCustomStart, appliedCustomEnd]);

  const loadCurrentTab = useCallback(async () => {
    if (disableAutoFetch) return;
    if (preset === 'custom' && (!appliedCustomStart || !appliedCustomEnd)) {
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    const baseParams = buildQueryParams();
    try {
      if (activeTab === 'overview') {
        const res = await getAnalyticsOverviewApi(baseParams);
        setOverview(res);
      } else if (activeTab === 'spend') {
        const res = await getSpendAnalysisApi({
          ...baseParams,
          category: spendCategoryFilter || undefined,
          status: spendStatusFilter || undefined,
          page: spendPage,
          page_size: 20,
        });
        setSpendData(res);
      } else if (activeTab === 'suppliers') {
        const res = await getSupplierPerformanceApi({
          ...baseParams,
          sort_by: supplierSortBy,
          sort_dir: supplierSortDir,
          page: supplierPage,
          page_size: 20,
        });
        setSupplierPerf(res);
      } else if (activeTab === 'quotations') {
        const res = await getQuotationIntelligenceApi(baseParams);
        setQuotationsData(res);
      } else if (activeTab === 'cycle-times') {
        const res = await getCycleTimeAnalysisApi(baseParams);
        setCycleTimesData(res);
      } else if (activeTab === 'bottlenecks') {
        const res = await getOperationalBottlenecksApi();
        setBottlenecksData(res);
      } else if (activeTab === 'reports') {
        const res = await getReportsCatalogApi(baseParams);
        setReportsData(res);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || 'Unable to load procurement intelligence data.');
    } finally {
      setLoading(false);
    }
  }, [
    disableAutoFetch,
    preset,
    appliedCustomStart,
    appliedCustomEnd,
    buildQueryParams,
    activeTab,
    spendCategoryFilter,
    spendStatusFilter,
    spendPage,
    supplierSortBy,
    supplierSortDir,
    supplierPage,
  ]);

  useEffect(() => {
    loadCurrentTab();
  }, [loadCurrentTab, refreshCounter]);

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>();
    overview?.spend_by_currency?.forEach((c) => set.add(c.currency));
    spendData?.totals_by_currency?.forEach((c) => set.add(c.currency));
    supplierPerf?.suppliers?.forEach((s) => s.currency_totals?.forEach((c) => set.add(c.currency)));
    if (selectedCurrency) set.add(selectedCurrency);
    return Array.from(set).sort();
  }, [overview, spendData, supplierPerf, selectedCurrency]);

  const handleApplyCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customStart || !customEnd) {
      setErrorMessage('Select both a start date and end date for custom analytics windows.');
      return;
    }
    if (customStart > customEnd) {
      setErrorMessage('Start date must be on or before end date.');
      return;
    }
    setErrorMessage(null);
    setAppliedCustomStart(customStart);
    setAppliedCustomEnd(customEnd);
    setSpendPage(1);
    setSupplierPage(1);
  };

  const handleSortSuppliers = (column: string) => {
    if (supplierSortBy === column) {
      setSupplierSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSupplierSortBy(column);
      setSupplierSortDir(column === 'supplier_name' ? 'asc' : 'desc');
    }
    setSupplierPage(1);
  };

  const handleExportCsv = async (reportType: string) => {
    setExportingType(reportType);
    setExportMessage(null);
    try {
      const { blob, filename } = await downloadAnalyticsCsvApi(reportType, buildQueryParams());
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setExportMessage({
        type: 'success',
        text: `Downloaded ${filename}`,
      });
    } catch (err: any) {
      setExportMessage({
        type: 'error',
        text: err?.message || 'Unable to export CSV report.',
      });
    } finally {
      setExportingType(null);
    }
  };

  const activeWindow =
    overview?.window ||
    spendData?.window ||
    supplierPerf?.window ||
    quotationsData?.window ||
    cycleTimesData?.window ||
    reportsData?.window ||
    null;

  const isViewerRole = userRole === 'viewer';

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header & Global Controls */}
      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-6 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-primary mb-1">
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Phase 7 · Procurement Intelligence &amp; Operational Insights</span>
            </div>
            <h1 className="text-2xl font-bold text-on-surface tracking-tight">
              Procurement Intelligence
            </h1>
            <p className="text-[13px] text-on-surface-variant mt-1">
              Auditable spend analytics, supplier execution reliability, sourcing competitiveness, cycle-time tracking, and operational bottlenecks derived strictly from tenant database records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {availableCurrencies.length > 0 && (
              <div className="flex items-center gap-1.5 bg-surface border border-outline-variant rounded-xl px-3 py-1.5">
                <Filter className="w-3.5 h-3.5 text-on-surface-variant" />
                <select
                  aria-label="Currency filter"
                  value={selectedCurrency}
                  onChange={(e) => {
                    setSelectedCurrency(e.target.value);
                    setSpendPage(1);
                    setSupplierPage(1);
                  }}
                  className="text-[12px] font-medium bg-transparent text-on-surface focus:outline-none"
                >
                  <option value="">All Currencies</option>
                  {availableCurrencies.map((curr) => (
                    <option key={curr} value={curr}>
                      {curr}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => setRefreshCounter((c) => c + 1)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-outline-variant bg-surface hover:bg-surface-container text-[12px] font-semibold text-on-surface transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Date Preset Bar */}
        <div className="mt-5 pt-4 border-t border-outline-variant/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Date range presets">
            <span className="inline-flex items-center gap-1 text-[12px] font-medium text-on-surface-variant mr-1">
              <Calendar className="w-3.5 h-3.5" />
              Window:
            </span>
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setPreset(opt.id);
                  setSpendPage(1);
                  setSupplierPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold transition-all ${
                  preset === opt.id
                    ? 'bg-primary text-on-primary shadow-xs'
                    : 'bg-surface-container-low text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {activeWindow && (
            <div className="text-[12px] text-on-surface-variant font-medium">
              Active period:{' '}
              <span className="text-on-surface font-semibold">
                {formatDate(activeWindow.start_date)} – {formatDate(activeWindow.end_date)}
              </span>
            </div>
          )}
        </div>

        {preset === 'custom' && (
          <form onSubmit={handleApplyCustomRange} className="mt-3 flex flex-wrap items-end gap-3 bg-surface-container-low p-3 rounded-xl border border-outline-variant/70">
            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">Start Date</label>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-outline-variant bg-surface text-[12px] text-on-surface"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">End Date</label>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-outline-variant bg-surface text-[12px] text-on-surface"
              />
            </div>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-[12px] font-semibold hover:opacity-95"
            >
              Apply Custom Range
            </button>
          </form>
        )}

        {/* Sub-Navigation Tabs */}
        <div className="mt-5 flex items-center gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Procurement Intelligence Sections">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-all ${
                  active
                    ? 'bg-primary/10 text-primary border border-primary/25'
                    : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error State Banner */}
      {errorMessage && (
        <div className="bg-error-container/30 border border-error/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-error shrink-0 mt-0.5" />
            <div>
              <h3 className="text-[13px] font-bold text-on-surface">Unable to load analytics metrics</h3>
              <p className="text-[12px] text-on-surface-variant mt-0.5">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRefreshCounter((c) => c + 1)}
            className="px-3 py-1.5 rounded-lg bg-error text-white text-[12px] font-semibold shrink-0 hover:opacity-90"
          >
            Retry
          </button>
        </div>
      )}

      {/* Loading Indicator */}
      {loading && (
        <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-8 flex items-center justify-center gap-3 text-on-surface-variant">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
          <span className="text-[13px] font-medium">Calculating procurement intelligence from live records...</span>
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {!loading && activeTab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="bg-primary/5 border border-primary/15 rounded-xl px-4 py-2.5 flex items-start gap-2.5 text-[12px] text-on-surface-variant">
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <span>{overview.spend_basis_note}</span>
          </div>

          {!overview.has_data ? (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-10 text-center">
              <BarChart3 className="w-10 h-10 text-on-surface-variant/40 mx-auto mb-3" />
              <h3 className="text-base font-semibold text-on-surface">No procurement records in selected window</h3>
              <p className="text-[13px] text-on-surface-variant mt-1 max-w-md mx-auto">
                Create Purchase Requests, invite suppliers to RFQs, or approve Purchase Orders to populate organization-scoped intelligence metrics.
              </p>
            </div>
          ) : (
            <>
              {/* KPI Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 md:col-span-2 xl:col-span-1">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">
                      Committed PO Spend
                    </span>
                    <TrendingUp className="w-4 h-4 text-primary" />
                  </div>
                  <CurrencySummaryBadges summaries={overview.spend_by_currency} />
                  <p className="text-[11px] text-on-surface-variant mt-2.5">
                    Separated per currency with zero fabricated FX conversion.
                  </p>
                </div>

                {[
                  overview.total_purchase_orders,
                  overview.active_purchase_requests,
                  overview.pending_approvals,
                  overview.open_purchase_orders,
                  overview.delivered_purchase_orders,
                  overview.delayed_purchase_orders,
                ].map((metric) => {
                  const pct =
                    metric.percentage_change !== null && metric.percentage_change !== undefined
                      ? toNumber(metric.percentage_change)
                      : null;
                  return (
                    <div
                      key={metric.label}
                      className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[12px] font-semibold uppercase tracking-wider text-on-surface-variant">
                          {metric.label}
                        </span>
                        {pct !== null ? (
                          <span
                            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              pct >= 0
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                          >
                            {pct >= 0 ? '+' : ''}
                            {pct.toFixed(1)}%
                          </span>
                        ) : metric.comparison_note ? (
                          <span className="text-[11px] font-medium text-on-surface-variant">
                            Prior: N/A
                          </span>
                        ) : null}
                      </div>
                      <div className="text-3xl font-bold text-on-surface tracking-tight">
                        {metric.current_value}
                      </div>
                      <p className="text-[11px] text-on-surface-variant mt-2">{metric.explanation}</p>
                    </div>
                  );
                })}
              </div>

              {/* Spend Over Time & Lifecycle Breakdown */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="lg:col-span-2 bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 className="text-[15px] font-bold text-on-surface">Committed Spend Over Time</h2>
                      <p className="text-[12px] text-on-surface-variant">Monthly totals grouped strictly by currency</p>
                    </div>
                    <Layers className="w-4 h-4 text-on-surface-variant" />
                  </div>
                  {overview.spend_over_time.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant py-8 text-center">
                      No committed Purchase Orders recorded in this window.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {(() => {
                        const maxByCurrency = new Map<string, number>();
                        overview.spend_over_time.forEach((b) => {
                          const cur = maxByCurrency.get(b.currency) || 0;
                          const val = toNumber(b.total_spend);
                          if (val > cur) maxByCurrency.set(b.currency, val);
                        });
                        return overview.spend_over_time.map((bucket) => {
                          const maxVal = maxByCurrency.get(bucket.currency) || 1;
                          const pct = Math.max(4, Math.round((toNumber(bucket.total_spend) / maxVal) * 100));
                          return (
                            <div key={`${bucket.period}-${bucket.currency}`} className="space-y-1">
                              <div className="flex items-center justify-between text-[12px]">
                                <span className="font-semibold text-on-surface">
                                  {bucket.period} ({bucket.currency})
                                </span>
                                <span className="text-on-surface-variant font-medium">
                                  {formatMoney(bucket.total_spend, bucket.currency)} · {bucket.po_count} PO
                                  {bucket.po_count === 1 ? '' : 's'}
                                </span>
                              </div>
                              <div className="h-2.5 bg-surface-container rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-primary rounded-full transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  )}
                </div>

                <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
                  <h2 className="text-[15px] font-bold text-on-surface mb-1">PO Lifecycle Status</h2>
                  <p className="text-[12px] text-on-surface-variant mb-4">All window Purchase Orders by status</p>
                  {overview.po_by_lifecycle_status.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant py-6 text-center">No PO status data</p>
                  ) : (
                    <div className="space-y-2.5">
                      {overview.po_by_lifecycle_status.map((item) => (
                        <div
                          key={item.status}
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface-container-low"
                        >
                          <span className="text-[12px] font-semibold text-on-surface">
                            {formatStatusLabel(item.status)}
                          </span>
                          <span className="text-[13px] font-bold text-primary">{item.count}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Monthly Activity & Category/Supplier Top Breakdowns */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
                  <h2 className="text-[15px] font-bold text-on-surface mb-1">Top Spend Categories</h2>
                  <p className="text-[12px] text-on-surface-variant mb-4">Share calculated within each currency</p>
                  {overview.spending_by_category.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant py-6 text-center">No categorized PO spend</p>
                  ) : (
                    <div className="space-y-2.5">
                      {overview.spending_by_category.slice(0, 6).map((cat) => (
                        <div key={`${cat.category}-${cat.currency}`} className="flex items-center justify-between text-[12px] border-b border-outline-variant/40 pb-2">
                          <div>
                            <span className="font-semibold text-on-surface">{cat.category}</span>
                            <span className="text-on-surface-variant ml-2">({cat.po_count} POs)</span>
                          </div>
                          <div className="text-right">
                            <span className="font-bold text-on-surface">{formatMoney(cat.total_spend, cat.currency)}</span>
                            <span className="text-on-surface-variant ml-2">{formatPercent(cat.share_percent)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
                  <h2 className="text-[15px] font-bold text-on-surface mb-1">Monthly Procurement Activity</h2>
                  <p className="text-[12px] text-on-surface-variant mb-4">Requests, Quotations, POs, and Delivered POs</p>
                  {overview.monthly_activity.length === 0 ? (
                    <p className="text-[13px] text-on-surface-variant py-6 text-center">No activity in window</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-[12px]">
                        <thead>
                          <tr className="text-on-surface-variant border-b border-outline-variant">
                            <th className="py-2 font-semibold">Month</th>
                            <th className="py-2 font-semibold text-right">PRs</th>
                            <th className="py-2 font-semibold text-right">Quotes</th>
                            <th className="py-2 font-semibold text-right">POs</th>
                            <th className="py-2 font-semibold text-right">Delivered</th>
                          </tr>
                        </thead>
                        <tbody>
                          {overview.monthly_activity.map((row) => (
                            <tr key={row.month} className="border-b border-outline-variant/40">
                              <td className="py-2 font-semibold text-on-surface">{row.month}</td>
                              <td className="py-2 text-right">{row.purchase_requests_count}</td>
                              <td className="py-2 text-right">{row.quotations_count}</td>
                              <td className="py-2 text-right">{row.purchase_orders_count}</td>
                              <td className="py-2 text-right font-semibold text-emerald-700">{row.delivered_pos_count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: SPEND ANALYSIS */}
      {!loading && activeTab === 'spend' && spendData && (
        <div className="space-y-5">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-on-surface">Committed Spend Analysis</h2>
                <p className="text-[12px] text-on-surface-variant mt-0.5">{spendData.spend_basis_note}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Filter category..."
                  value={spendCategoryFilter}
                  onChange={(e) => {
                    setSpendCategoryFilter(e.target.value);
                    setSpendPage(1);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface text-[12px] text-on-surface"
                />
                <select
                  aria-label="Filter PO status"
                  value={spendStatusFilter}
                  onChange={(e) => {
                    setSpendStatusFilter(e.target.value);
                    setSpendPage(1);
                  }}
                  className="px-3 py-1.5 rounded-lg border border-outline-variant bg-surface text-[12px] text-on-surface"
                >
                  <option value="">All Awarded Statuses</option>
                  <option value="Issued">Issued</option>
                  <option value="Acknowledged">Acknowledged</option>
                  <option value="In Transit">In Transit</option>
                  <option value="Delivered">Delivered</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
            </div>

            <CurrencySummaryBadges summaries={spendData.totals_by_currency} />
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-[15px] font-bold text-on-surface">
                Awarded Purchase Orders ({spendData.total_records})
              </h3>
            </div>
            {spendData.records.length === 0 ? (
              <p className="text-[13px] text-on-surface-variant py-8 text-center">
                No awarded Purchase Orders matched the active filters.
              </p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-outline-variant text-on-surface-variant">
                        <th className="py-2.5 pr-3 font-semibold">PO Number</th>
                        <th className="py-2.5 pr-3 font-semibold">Supplier</th>
                        <th className="py-2.5 pr-3 font-semibold">Category</th>
                        <th className="py-2.5 pr-3 font-semibold">Status</th>
                        <th className="py-2.5 pr-3 font-semibold text-right">Amount</th>
                        <th className="py-2.5 font-semibold text-right">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spendData.records.map((rec) => (
                        <tr key={rec.po_id} className="border-b border-outline-variant/40 hover:bg-surface-container-low/50">
                          <td className="py-2.5 pr-3 font-semibold text-primary">
                            {onNavigate ? (
                              <button
                                type="button"
                                onClick={() => onNavigate('purchase-orders', rec.po_id)}
                                className="hover:underline"
                              >
                                {rec.po_number}
                              </button>
                            ) : (
                              rec.po_number
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-on-surface">{rec.supplier_name}</td>
                          <td className="py-2.5 pr-3 text-on-surface-variant">{rec.category}</td>
                          <td className="py-2.5 pr-3">
                            <span className="px-2 py-0.5 rounded-full bg-surface-container text-[11px] font-semibold text-on-surface">
                              {rec.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-right font-bold text-on-surface">
                            {formatMoney(rec.total_amount, rec.currency)}
                          </td>
                          <td className="py-2.5 text-right text-on-surface-variant">{formatDate(rec.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {spendData.total_records > spendData.page_size && (
                  <div className="mt-4 flex items-center justify-between text-[12px]">
                    <span className="text-on-surface-variant">
                      Page {spendData.page} of {Math.ceil(spendData.total_records / spendData.page_size)}
                    </span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={spendPage <= 1}
                        onClick={() => setSpendPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1 rounded-lg border border-outline-variant disabled:opacity-40"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={spendPage * spendData.page_size >= spendData.total_records}
                        onClick={() => setSpendPage((p) => p + 1)}
                        className="px-3 py-1 rounded-lg border border-outline-variant disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: SUPPLIER PERFORMANCE */}
      {!loading && activeTab === 'suppliers' && supplierPerf && (
        <div className="space-y-5">
          <div className="bg-primary/5 border border-primary/15 rounded-xl px-4 py-3 flex items-start gap-2.5 text-[12px] text-on-surface-variant">
            <Award className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <div>
              <strong className="text-on-surface">Transparent Scoring Methodology:</strong>{' '}
              {supplierPerf.formula_documentation}
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
            {supplierPerf.suppliers.length === 0 ? (
              <div className="py-10 text-center">
                <Building2 className="w-9 h-9 text-on-surface-variant/40 mx-auto mb-2" />
                <p className="text-[13px] text-on-surface-variant">No suppliers found for this organization.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-outline-variant text-on-surface-variant">
                      {[
                        { key: 'supplier_name', label: 'Supplier' },
                        { key: 'total_spend', label: 'Spend (by Currency)' },
                        { key: 'awarded_po_count', label: 'POs (Deliv/Outst)' },
                        { key: 'on_time_delivery_rate', label: 'On-Time Rate' },
                        { key: 'average_delivery_days', label: 'Avg Delivery' },
                        { key: 'acknowledgement_rate', label: 'Ack Rate' },
                        { key: 'issue_frequency_rate', label: 'Issue Rate' },
                        { key: 'composite_score', label: 'Composite Score' },
                      ].map((col) => (
                        <th key={col.key} className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSortSuppliers(col.key)}
                            className="inline-flex items-center gap-1 hover:text-on-surface"
                          >
                            <span>{col.label}</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {supplierPerf.suppliers.map((sup: SupplierPerformanceItem) => (
                      <tr key={sup.supplier_id} className="border-b border-outline-variant/40 align-top">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-on-surface">{sup.supplier_name}</div>
                          {sup.exclusion_notes.length > 0 && (
                            <div className="text-[11px] text-on-surface-variant mt-0.5">
                              {sup.exclusion_notes[0]}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {sup.currency_totals.length === 0 ? (
                            <span className="text-on-surface-variant">—</span>
                          ) : (
                            <div className="space-y-0.5">
                              {sup.currency_totals.map((ct) => (
                                <div key={ct.currency} className="font-semibold text-on-surface">
                                  {formatMoney(ct.total_spend, ct.currency)}
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <span className="font-semibold">{sup.awarded_po_count}</span>{' '}
                          <span className="text-on-surface-variant">
                            ({sup.delivered_po_count}/{sup.outstanding_po_count})
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-medium">
                          {sup.on_time_delivery_rate !== null && sup.on_time_delivery_rate !== undefined ? (
                            <span>
                              {formatPercent(sup.on_time_delivery_rate)}{' '}
                              <span className="text-[11px] text-on-surface-variant">
                                (n={sup.on_time_eligible_count})
                              </span>
                            </span>
                          ) : (
                            <span className="text-on-surface-variant">Insufficient Data</span>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          {formatDecimal(sup.average_delivery_days, 'd')}
                        </td>
                        <td className="py-3 pr-3">{formatPercent(sup.acknowledgement_rate)}</td>
                        <td className="py-3 pr-3">{formatPercent(sup.issue_frequency_rate)}</td>
                        <td className="py-3 pr-3">
                          {sup.performance_tier === 'Insufficient Data' || sup.performance_tier === 'Insufficient Delivery Evidence' ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-surface-container text-[11px] font-semibold text-on-surface-variant">
                              {sup.performance_tier}
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-on-surface">
                                {formatDecimal(sup.composite_score, '')}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  sup.performance_tier === 'Reliable' || sup.performance_tier === 'Strong'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : sup.performance_tier === 'Monitor'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-700'
                                }`}
                              >
                                {sup.performance_tier}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: SOURCING INTELLIGENCE */}
      {!loading && activeTab === 'quotations' && quotationsData && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">Quotations Received</div>
              <div className="text-2xl font-bold text-on-surface mt-1">{quotationsData.total_quotations_received}</div>
              <div className="text-[11px] text-on-surface-variant mt-1">
                Avg {quotationsData.average_quotations_per_rfq ?? 'N/A'} per RFQ ({quotationsData.total_rfqs} RFQs)
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">Competitive vs Single-Bid</div>
              <div className="text-2xl font-bold text-on-surface mt-1">
                {quotationsData.competitive_events_count} / {quotationsData.single_bid_events_count}
              </div>
              <div className="text-[11px] text-on-surface-variant mt-1">
                {quotationsData.rfqs_with_no_responses} RFQs with 0 responses
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">Eligible vs Disqualified</div>
              <div className="text-2xl font-bold text-on-surface mt-1">
                {quotationsData.eligible_quotations_count} / {quotationsData.disqualified_quotations_count}
              </div>
              <div className="text-[11px] text-on-surface-variant mt-1">
                {quotationsData.evaluated_quotations_count} total evaluated
              </div>
            </div>
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase text-on-surface-variant">Bid Variance / Conversion</div>
              <div className="text-2xl font-bold text-on-surface mt-1">
                {formatPercent(quotationsData.average_price_variance_percent)}
              </div>
              <div className="text-[11px] text-on-surface-variant mt-1">
                PO Conversion: {formatPercent(quotationsData.quotation_to_awarded_po_conversion_rate)}
              </div>
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
            <h3 className="text-[15px] font-bold text-on-surface mb-3">Actionable Sourcing Insights</h3>
            {quotationsData.sourcing_insights.length === 0 ? (
              <p className="text-[13px] text-on-surface-variant py-6 text-center">
                No sourcing concentration or zero-response RFQ flags detected in this window.
              </p>
            ) : (
              <div className="space-y-3">
                {quotationsData.sourcing_insights.map((insight, idx) => (
                  <div
                    key={`${insight.entity_id}-${idx}`}
                    className="p-4 rounded-xl border border-outline-variant bg-surface-container-low flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-bold uppercase px-2 py-0.5 rounded bg-amber-100 text-amber-800">
                          {insight.reference_label}
                        </span>
                        <h4 className="text-[13px] font-bold text-on-surface">{insight.title}</h4>
                      </div>
                      <p className="text-[12px] text-on-surface-variant mt-1">{insight.description}</p>
                      <p className="text-[12px] font-medium text-primary mt-1">
                        Next: {insight.recommended_action}
                      </p>
                    </div>
                    {onNavigate && (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(insight.entity_type === 'rfq' ? 'rfqs' : 'quotations', insight.entity_id)
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface border border-outline-variant text-[12px] font-semibold hover:bg-surface-container shrink-0"
                      >
                        Inspect <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: CYCLE-TIME ANALYSIS */}
      {!loading && activeTab === 'cycle-times' && cycleTimesData && (
        <div className="space-y-5">
          <div className="bg-primary/5 border border-primary/15 rounded-xl px-4 py-2.5 flex items-start gap-2.5 text-[12px] text-on-surface-variant">
            <Clock className="w-4 h-4 text-primary shrink-0 mt-0.5" />
            <span>{cycleTimesData.calendar_day_note}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {cycleTimesData.metrics.map((m) => (
              <div key={m.key} className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
                <div className="text-[12px] font-semibold text-on-surface-variant">{m.label}</div>
                <div className="text-2xl font-bold text-on-surface mt-1.5">
                  {m.average_calendar_days !== null && m.average_calendar_days !== undefined
                    ? `${toNumber(m.average_calendar_days).toFixed(2)} ${m.unit}`
                    : 'N/A'}
                </div>
                <div className="text-[11px] font-semibold text-primary mt-1">Sample size: n={m.sample_size}</div>
                <p className="text-[11px] text-on-surface-variant mt-2">{m.note}</p>
              </div>
            ))}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
            <h3 className="text-[15px] font-bold text-on-surface mb-3">Longest-Running Active Purchase Orders</h3>
            {cycleTimesData.longest_active_processes.length === 0 ? (
              <p className="text-[13px] text-on-surface-variant py-6 text-center">No active open POs found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12px]">
                  <thead>
                    <tr className="border-b border-outline-variant text-on-surface-variant">
                      <th className="py-2 pr-3 font-semibold">Reference</th>
                      <th className="py-2 pr-3 font-semibold">Title</th>
                      <th className="py-2 pr-3 font-semibold">Current Status</th>
                      <th className="py-2 pr-3 font-semibold text-right">Elapsed Calendar Days</th>
                      <th className="py-2 font-semibold text-right">Started</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cycleTimesData.longest_active_processes.map((proc) => (
                      <tr key={proc.entity_id} className="border-b border-outline-variant/40">
                        <td className="py-2.5 pr-3 font-semibold text-primary">{proc.reference_label}</td>
                        <td className="py-2.5 pr-3 text-on-surface">{proc.title}</td>
                        <td className="py-2.5 pr-3">{proc.current_status}</td>
                        <td className="py-2.5 pr-3 text-right font-bold">{toNumber(proc.elapsed_calendar_days).toFixed(1)}d</td>
                        <td className="py-2.5 text-right text-on-surface-variant">{formatDate(proc.started_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: OPERATIONAL BOTTLENECKS */}
      {!loading && activeTab === 'bottlenecks' && bottlenecksData && (
        <div className="space-y-4">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-on-surface">
                Operational Bottlenecks ({bottlenecksData.total_bottlenecks})
              </h2>
              <p className="text-[12px] text-on-surface-variant mt-0.5">
                Deterministic flags with explicit rule explanations and direct record links.
              </p>
            </div>
            <Activity className="w-5 h-5 text-primary" />
          </div>

          {bottlenecksData.items.length === 0 ? (
            <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-10 text-center">
              <PackageCheck className="w-10 h-10 text-emerald-600 mx-auto mb-2" />
              <h3 className="text-[15px] font-semibold text-on-surface">No active bottlenecks detected</h3>
              <p className="text-[13px] text-on-surface-variant mt-1">
                All approvals, supplier dispatches, shipments, and RFQs are within healthy operational thresholds.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {bottlenecksData.items.map((item) => (
                <div
                  key={item.id}
                  className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                          item.severity === 'high'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3" />
                        {item.severity}
                      </span>
                      <span className="text-[12px] font-bold text-primary">{item.reference_label}</span>
                      {item.supplier_name && (
                        <span className="text-[12px] text-on-surface-variant">· {item.supplier_name}</span>
                      )}
                      {item.relevant_date && (
                        <span className="text-[11px] text-on-surface-variant">
                          · Date: {formatDate(item.relevant_date)}
                        </span>
                      )}
                    </div>
                    <h3 className="text-[14px] font-bold text-on-surface">{item.what_happened}</h3>
                    <p className="text-[12px] text-on-surface-variant">
                      <strong>Why flagged:</strong> {item.why_flagged}
                    </p>
                    <p className="text-[12px] font-medium text-primary">
                      Recommended action: {item.recommended_next_action}
                    </p>
                  </div>

                  {onNavigate && (
                    <button
                      type="button"
                      onClick={() => onNavigate(item.target_view as AppView, item.entity_id)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-on-primary text-[12px] font-semibold shrink-0 hover:opacity-95"
                    >
                      Open Record <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 7: REPORTS & EXPORTS */}
      {!loading && activeTab === 'reports' && reportsData && (
        <div className="space-y-5">
          {exportMessage && (
            <div
              className={`rounded-xl px-4 py-3 text-[13px] font-medium border ${
                exportMessage.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {exportMessage.text}
            </div>
          )}

          {isViewerRole && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-[12px] text-amber-800">
              Viewer accounts can explore analytics dashboards in read-only mode; CSV exports are restricted to operational roles.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {reportsData.available_reports.map((rep) => (
              <div
                key={rep.report_type}
                className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center gap-2 text-primary mb-2">
                    <FileSpreadsheet className="w-4 h-4" />
                    <span className="text-[11px] font-bold uppercase tracking-wider">CSV Export</span>
                  </div>
                  <h3 className="text-[15px] font-bold text-on-surface">{rep.title}</h3>
                  <p className="text-[12px] text-on-surface-variant mt-1">{rep.description}</p>
                </div>
                <button
                  type="button"
                  disabled={exportingType === rep.report_type || isViewerRole}
                  onClick={() => handleExportCsv(rep.report_type)}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-primary text-on-primary text-[12px] font-semibold disabled:opacity-45 hover:opacity-95"
                >
                  {exportingType === rep.report_type ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Download CSV
                </button>
              </div>
            ))}
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <BookOpen className="w-4 h-4 text-primary" />
              <h3 className="text-[15px] font-bold text-on-surface">Analytics Data Dictionary</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead>
                  <tr className="border-b border-outline-variant text-on-surface-variant">
                    <th className="py-2.5 pr-3 font-semibold">Metric</th>
                    <th className="py-2.5 pr-3 font-semibold">Source Tables</th>
                    <th className="py-2.5 pr-3 font-semibold">Calculation &amp; Status Scope</th>
                    <th className="py-2.5 font-semibold">Limitations</th>
                  </tr>
                </thead>
                <tbody>
                  {reportsData.data_dictionary.map((entry) => (
                    <tr key={entry.metric_name} className="border-b border-outline-variant/40 align-top">
                      <td className="py-3 pr-3 font-bold text-on-surface">{entry.metric_name}</td>
                      <td className="py-3 pr-3 text-on-surface-variant font-mono text-[11px]">
                        {entry.source_tables.join(', ')}
                      </td>
                      <td className="py-3 pr-3 text-on-surface">
                        <div>{entry.calculation}</div>
                        <div className="text-[11px] text-on-surface-variant mt-0.5">
                          Statuses: {entry.relevant_statuses} · Basis: {entry.time_basis}
                        </div>
                      </td>
                      <td className="py-3 text-on-surface-variant">{entry.limitations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
