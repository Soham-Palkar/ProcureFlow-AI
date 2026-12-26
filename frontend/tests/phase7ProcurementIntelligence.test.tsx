import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  downloadAnalyticsCsvApi,
  getAnalyticsOverviewApi,
  getOperationalBottlenecksApi,
  getSupplierPerformanceApi,
} from '../src/lib/api-client';
import { ProcurementIntelligenceView } from '../src/components/ProcurementIntelligenceView';
import {
  canReconcilePoDispatch,
  canRetryPoDispatch,
  getDispatchStatusBadgeMeta,
} from '../src/utils/poApprovalUtils';
import {
  AnalyticsOverviewResponse,
  BottlenecksResponse,
  CycleTimeAnalysisResponse,
  QuotationIntelligenceResponse,
  ReportsCatalogResponse,
  SpendAnalysisResponse,
  SupplierPerformanceResponse,
} from '../src/types/procurement';

const SAMPLE_WINDOW = {
  preset: '90d',
  start_date: '2026-09-01T00:00:00Z',
  end_date: '2026-12-01T00:00:00Z',
  previous_start_date: '2026-06-03T00:00:00Z',
  previous_end_date: '2026-09-01T00:00:00Z',
};

const SAMPLE_OVERVIEW: AnalyticsOverviewResponse = {
  window: SAMPLE_WINDOW,
  spend_basis_note: 'Committed spend includes approved non-draft, non-cancelled Purchase Orders.',
  primary_currency: 'USD',
  spend_by_currency: [
    {
      currency: 'USD',
      total_spend: '12500.00',
      po_count: 3,
      average_po_value: '4166.67',
      previous_total_spend: '10000.00',
      percentage_change: '25.0',
      comparison_note: null,
    },
    {
      currency: 'INR',
      total_spend: '85000.00',
      po_count: 1,
      average_po_value: '85000.00',
      previous_total_spend: null,
      percentage_change: null,
      comparison_note: 'No previous period records available',
    },
  ],
  total_purchase_orders: { label: 'Total POs', current_value: 4, percentage_change: '33.3', explanation: 'All POs created in window' },
  active_purchase_requests: { label: 'Active PRs', current_value: 2, comparison_note: 'No previous period records available', explanation: 'Open requests' },
  pending_approvals: { label: 'Pending Approvals', current_value: 1, explanation: 'Awaiting approval decision' },
  open_purchase_orders: { label: 'Open / In-Flight POs', current_value: 2, explanation: 'Issued / In Transit' },
  delivered_purchase_orders: { label: 'Delivered POs', current_value: 2, explanation: 'Delivered or Closed' },
  delayed_purchase_orders: { label: 'Delayed POs', current_value: 1, explanation: 'Past expected delivery date' },
  spend_over_time: [{ period: '2026-11', currency: 'USD', total_spend: '12500.00', po_count: 3 }],
  po_by_lifecycle_status: [{ status: 'Delivered', count: 2 }, { status: 'In Transit', count: 1 }],
  spending_by_category: [{ category: 'Hardware', currency: 'USD', total_spend: '12500.00', po_count: 3, share_percent: '100.0' }],
  spending_by_supplier: [],
  pr_by_status: [{ status: 'evaluation', count: 2 }],
  monthly_activity: [{ month: '2026-11', purchase_requests_count: 2, quotations_count: 4, purchase_orders_count: 3, delivered_pos_count: 2 }],
  has_data: true,
};

const SAMPLE_SPEND: SpendAnalysisResponse = {
  window: SAMPLE_WINDOW,
  spend_basis_note: 'Committed spend only.',
  applied_filters: {},
  totals_by_currency: SAMPLE_OVERVIEW.spend_by_currency,
  by_category: SAMPLE_OVERVIEW.spending_by_category,
  by_supplier: [],
  by_status: SAMPLE_OVERVIEW.po_by_lifecycle_status,
  over_time: SAMPLE_OVERVIEW.spend_over_time,
  records: [
    {
      po_id: 'po-1',
      po_number: 'PO-2026-0001',
      supplier_name: 'Alpha Robotics',
      category: 'Hardware',
      currency: 'USD',
      total_amount: '5000.00',
      approval_status: 'approved',
      status: 'Delivered',
      created_at: '2026-11-15T00:00:00Z',
    },
  ],
  total_records: 1,
  page: 1,
  page_size: 20,
};

const SAMPLE_SUPPLIERS: SupplierPerformanceResponse = {
  window: SAMPLE_WINDOW,
  formula_documentation: 'Composite = 45% On-Time + 25% Ack + 20% Zero-Issue + 10% Fast-Ack.',
  suppliers: [
    {
      supplier_id: 'sup-1',
      supplier_name: 'Alpha Robotics',
      supplier_status: 'approved',
      currency_totals: [SAMPLE_OVERVIEW.spend_by_currency[0]],
      awarded_po_count: 3,
      delivered_po_count: 2,
      outstanding_po_count: 1,
      late_deliveries_count: 0,
      on_time_eligible_count: 2,
      on_time_delivery_rate: '100.0',
      average_delivery_days: '6.5',
      dispatched_count: 3,
      acknowledged_count: 3,
      issue_raised_count: 0,
      acknowledgement_rate: '100.0',
      issue_frequency_rate: '0.0',
      average_dispatch_to_ack_hours: '4.2',
      composite_score: '98.5',
      performance_tier: 'Strong',
      exclusion_notes: [],
    },
    {
      supplier_id: 'sup-2',
      supplier_name: 'New Vendor Co',
      supplier_status: 'approved',
      currency_totals: [],
      awarded_po_count: 0,
      delivered_po_count: 0,
      outstanding_po_count: 0,
      late_deliveries_count: 0,
      on_time_eligible_count: 0,
      on_time_delivery_rate: null,
      average_delivery_days: null,
      dispatched_count: 0,
      acknowledged_count: 0,
      issue_raised_count: 0,
      acknowledgement_rate: null,
      issue_frequency_rate: null,
      average_dispatch_to_ack_hours: null,
      composite_score: null,
      performance_tier: 'Insufficient Data',
      exclusion_notes: ['No completed deliveries in window'],
    },
  ],
  total_suppliers: 2,
  page: 1,
  page_size: 20,
};

const SAMPLE_QUOTATIONS: QuotationIntelligenceResponse = {
  window: SAMPLE_WINDOW,
  total_quotations_received: 5,
  total_rfqs: 3,
  average_quotations_per_rfq: '1.67',
  rfqs_with_no_responses: 1,
  evaluated_quotations_count: 5,
  eligible_quotations_count: 4,
  disqualified_quotations_count: 1,
  single_bid_events_count: 1,
  competitive_events_count: 1,
  average_price_variance_percent: '22.4',
  quotation_to_awarded_po_conversion_rate: '40.0',
  evaluation_outcomes: [{ status: 'eligible', count: 4 }],
  sourcing_insights: [
    {
      code: 'single_bid_rfq',
      title: 'Single-bid sourcing event',
      description: 'Only one supplier quoted for RFQ-2026-102.',
      entity_type: 'rfq',
      entity_id: 'rfq-102',
      reference_label: 'RFQ-2026-102',
      recommended_action: 'Invite additional verified suppliers next cycle.',
    },
  ],
};

const SAMPLE_CYCLE_TIMES: CycleTimeAnalysisResponse = {
  window: SAMPLE_WINDOW,
  calendar_day_note: 'Measured in calendar days (UTC timestamp deltas).',
  metrics: [
    {
      key: 'po_approval_to_dispatch',
      label: 'PO Approval to Dispatch',
      average_calendar_days: '1.25',
      sample_size: 3,
      unit: 'days',
      note: 'PO approved_at to sent_to_supplier_at',
    },
  ],
  longest_active_processes: [
    {
      entity_type: 'purchase_order',
      entity_id: 'po-active-1',
      reference_label: 'PO-2026-0009',
      title: 'Pending Conveyor Rollers',
      current_status: 'In Transit',
      elapsed_calendar_days: '14.2',
      started_at: '2026-11-10T00:00:00Z',
    },
  ],
};

const SAMPLE_BOTTLENECKS: BottlenecksResponse = {
  generated_at: '2026-12-01T00:00:00Z',
  total_bottlenecks: 1,
  items: [
    {
      id: 'bn-1',
      category: 'pending_approval',
      severity: 'high',
      what_happened: 'PO-2026-0010 awaiting approval for 5 days',
      why_flagged: 'Exceeds 3-day pending approval threshold',
      relevant_date: '2026-11-25T00:00:00Z',
      entity_type: 'purchase_order',
      entity_id: 'po-10',
      reference_label: 'PO-2026-0010',
      supplier_name: 'Alpha Robotics',
      recommended_next_action: 'Review and approve or reassign approver',
      target_view: 'approvals',
    },
  ],
};

const SAMPLE_REPORTS: ReportsCatalogResponse = {
  window: SAMPLE_WINDOW,
  available_reports: [
    {
      report_type: 'spend_summary',
      title: 'Committed PO Spend Export',
      description: 'Awarded Purchase Orders with currency and supplier.',
    },
  ],
  data_dictionary: [
    {
      metric_name: 'Committed Spend',
      source_tables: ['purchase_orders'],
      calculation: 'SUM(total_amount) grouped by currency',
      relevant_statuses: 'Issued, Acknowledged, In Transit, Delivered, Closed',
      time_basis: 'created_at',
      limitations: 'No cross-currency FX conversion applied.',
    },
  ],
};

describe('Phase 7 Procurement Intelligence & Navigation', () => {
  test('navigation, route, and breadcrumbs are wired cleanly', () => {
    const sidebarSrc = fs.readFileSync(path.resolve('src/components/Sidebar.tsx'), 'utf8');
    const headerSrc = fs.readFileSync(path.resolve('src/components/Header.tsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

    assert.ok(sidebarSrc.includes("'procurement-intelligence'"));
    assert.ok(sidebarSrc.includes('Procurement Intelligence'));
    assert.ok(headerSrc.includes("'procurement-intelligence'"));
    assert.ok(appSrc.includes('/app/procurement-intelligence'));
    assert.ok(appSrc.includes('ProcurementIntelligenceView'));
  });

  test('renders overview multi-currency KPIs, empty state, and error retry state', () => {
    const html = renderToStaticMarkup(
      <ProcurementIntelligenceView
        disableAutoFetch
        initialTab="overview"
        initialOverview={SAMPLE_OVERVIEW}
      />,
    );
    assert.ok(html.includes('Procurement Intelligence'));
    assert.ok(html.includes('$12,500.00'));
    assert.ok(html.includes('85,000.00'));
    assert.ok(html.includes('+25.0% vs prior'));
    assert.ok(html.includes('Prior: N/A'));

    const emptyHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView
        disableAutoFetch
        initialTab="overview"
        initialOverview={{ ...SAMPLE_OVERVIEW, has_data: false, spend_by_currency: [] }}
      />,
    );
    assert.ok(emptyHtml.includes('No procurement records in selected window'));

    const errHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView
        disableAutoFetch
        initialTab="overview"
        initialError="Database analytics endpoint failed"
      />,
    );
    assert.ok(errHtml.includes('Unable to load analytics metrics'));
    assert.ok(errHtml.includes('Retry'));
  });

  test('renders Spend, Suppliers (with Insufficient Data vs score), Quotations, Cycle Times, Bottlenecks, and Reports', () => {
    const spendHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView disableAutoFetch initialTab="spend" initialSpend={SAMPLE_SPEND} />,
    );
    assert.ok(spendHtml.includes('PO-2026-0001'));

    const supHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView disableAutoFetch initialTab="suppliers" initialSupplierPerf={SAMPLE_SUPPLIERS} />,
    );
    assert.ok(supHtml.includes('Alpha Robotics'));
    assert.ok(supHtml.includes('Strong'));
    assert.ok(supHtml.includes('Insufficient Data'));
    assert.ok(supHtml.includes('No completed deliveries in window'));

    const qHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView disableAutoFetch initialTab="quotations" initialQuotations={SAMPLE_QUOTATIONS} />,
    );
    assert.ok(qHtml.includes('RFQ-2026-102'));

    const ctHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView disableAutoFetch initialTab="cycle-times" initialCycleTimes={SAMPLE_CYCLE_TIMES} />,
    );
    assert.ok(ctHtml.includes('PO-2026-0009'));
    assert.ok(ctHtml.includes('n=3'));

    const bnHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView
        disableAutoFetch
        initialTab="bottlenecks"
        initialBottlenecks={SAMPLE_BOTTLENECKS}
        onNavigate={() => {}}
      />,
    );
    assert.ok(bnHtml.includes('PO-2026-0010 awaiting approval for 5 days'));
    assert.ok(bnHtml.includes('Open Record'));

    const viewerReportsHtml = renderToStaticMarkup(
      <ProcurementIntelligenceView
        disableAutoFetch
        initialTab="reports"
        initialReports={SAMPLE_REPORTS}
        userRole="viewer"
      />,
    );
    assert.ok(viewerReportsHtml.includes('Analytics Data Dictionary'));
    assert.ok(viewerReportsHtml.includes('CSV exports are restricted to operational roles'));
  });

  test('API client builds query params and parses CSV filename cleanly', async () => {
    const origFetch = globalThis.fetch;
    const origWindow = (globalThis as any).window;
    const origStorage = (globalThis as any).localStorage;
    const store = new Map<string, string>();
    (globalThis as any).window = {};
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    };
    store.set('procureflow_active_org_id', 'org-test-77');

    const calls: Array<{ url: string; headers: any }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: init?.headers || {} });
      if (url.includes('/export/')) {
        return new Response('col1,col2\na,b\n', {
          status: 200,
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': 'attachment; filename="spend_summary_test.csv"',
          },
        });
      }
      return new Response(JSON.stringify(SAMPLE_OVERVIEW), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      await getAnalyticsOverviewApi({ preset: '30d', currency: 'USD' });
      assert.ok(calls[0].url.includes('/api/analytics/overview?preset=30d&currency=USD'));
      assert.equal(calls[0].headers['X-Organization-ID'], 'org-test-77');

      await getSupplierPerformanceApi({ sort_by: 'composite_score', sort_dir: 'desc', page: 2 });
      assert.ok(calls[1].url.includes('sort_by=composite_score'));

      await getOperationalBottlenecksApi();
      assert.ok(calls[2].url.endsWith('/api/analytics/bottlenecks'));

      const csvRes = await downloadAnalyticsCsvApi('spend_summary', { preset: '90d' });
      assert.equal(csvRes.filename, 'spend_summary_test.csv');
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as any).window = origWindow;
      (globalThis as any).localStorage = origStorage;
    }
  });

  test('Phase 6.4 dispatch reconciliation UI helper regression check', () => {
    const meta = getDispatchStatusBadgeMeta('reconciliation_required');
    assert.equal(meta.label, 'Needs Reconciliation');
    const mockPo = {
      id: 'po-rec-1',
      poNumber: 'PO-2026-0999',
      supplier: 'Alpha Robotics',
      supplierName: 'Alpha Robotics',
      prId: 'pr-1',
      itemSummary: 'Servo Drives',
      quantity: 2,
      totalAmount: 1000,
      currency: 'USD',
      issuedDate: '2026-12-01T00:00:00Z',
      deliveryStatus: 'Not Shipped',
      status: 'Issued' as const,
      approvalStatus: 'approved' as const,
      supplierDispatchStatus: 'reconciliation_required' as const,
      createdAt: '2026-12-01T00:00:00Z',
    } as any;
    assert.equal(canReconcilePoDispatch('procurement_manager', mockPo), true);
    assert.equal(canRetryPoDispatch('procurement_manager', mockPo), false);
    assert.equal(canReconcilePoDispatch('viewer', mockPo), false);
  });
});
