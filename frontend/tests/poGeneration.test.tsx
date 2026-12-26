import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ApiError, generatePurchaseOrderApi } from '../src/lib/api-client';
import {
  getPoEligibilityDisplayState,
  QuotationRankingTable,
} from '../src/components/QuotationRankingTable';
import { POGenerationConfirmModal } from '../src/components/CompareQuotationsView';
import { PurchaseOrdersView } from '../src/components/PurchaseOrdersView';
import {
  BackendPurchaseOrderResponse,
  EvaluationResultResponse,
  PurchaseOrder,
} from '../src/types/procurement';

const SAMPLE_EVAL: EvaluationResultResponse = {
  purchase_request_id: 'pr-1',
  total_quotations: 2,
  eligible_quotations: 1,
  disqualified_quotations: 1,
  comparison_status: 'single_bid',
  recommended_quotation_id: null,
  common_effective_weights: { price: 50, delivery: 50 },
  common_active_criteria: ['price', 'delivery'],
  common_excluded_criteria: {},
  rankings: [
    {
      quotation_id: 'q-eligible',
      supplier_id: 'sup-1',
      supplier_name: 'Apex Precision Ltd',
      rank: null,
      is_recommended: false,
      comparison_status: 'single_bid',
      weighted_score: null,
      overall_status: 'compliant',
      is_eligible_for_ranking: true,
      is_disqualified: false,
      disqualification_reasons: [],
      total_amount: 19500,
      currency: 'USD',
      delivery_days: 10,
      criteria_scores: {},
      effective_weights: {},
    },
    {
      quotation_id: 'q-disq',
      supplier_id: 'sup-2',
      supplier_name: 'Bad Spec Vendor',
      rank: null,
      is_recommended: false,
      comparison_status: 'single_bid',
      weighted_score: null,
      overall_status: 'non_compliant',
      is_eligible_for_ranking: false,
      is_disqualified: true,
      disqualification_reasons: ['Mandatory cooling spec failed'],
      total_amount: 12000,
      currency: 'USD',
      delivery_days: 14,
      criteria_scores: {},
      effective_weights: {},
    },
  ],
  quotations_evaluated: {
    'q-eligible': {
      technical_compliance: {
        overall_status: 'compliant',
        is_eligible_for_ranking: true,
        is_disqualified: false,
        disqualification_reasons: [],
        total_specs: 2,
        matched: 2,
        mismatched: 0,
        missing: 0,
        not_comparable: 0,
        match_percentage: 100,
        spec_details: [],
      },
      commercial_evaluation: {
        status: 'single_bid',
        currency: 'USD',
        configured_weights: { price: 50, delivery: 50 },
        criteria: {},
        weighted_score: null,
        effective_weights: {},
      },
    },
    'q-disq': {
      technical_compliance: {
        overall_status: 'non_compliant',
        is_eligible_for_ranking: false,
        is_disqualified: true,
        disqualification_reasons: ['Mandatory cooling spec failed'],
        total_specs: 2,
        matched: 1,
        mismatched: 1,
        missing: 0,
        not_comparable: 0,
        match_percentage: 50,
        spec_details: [],
      },
      commercial_evaluation: {
        status: 'ineligible',
        currency: 'USD',
        configured_weights: { price: 50, delivery: 50 },
        criteria: {},
        weighted_score: null,
        effective_weights: {},
      },
    },
  },
  warnings: [],
  evaluated_at: '2026-12-01T00:00:00Z',
};

describe('Phase 6.3.1 — Frontend Purchase Order Generation Integration', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    const store: Record<string, string> = {
      procureflow_active_org_id: 'org-1234',
    };
    (globalThis as any).localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).localStorage = originalLocalStorage;
  });

  test('1. Generate Purchase Order button is enabled for eligible quotation', () => {
    const state = getPoEligibilityDisplayState(SAMPLE_EVAL.rankings[0], null);
    assert.equal(state.canGenerate, true);

    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={SAMPLE_EVAL}
        selectedQuotationId="q-eligible"
        onSelectQuotationId={() => {}}
        onRequestGeneratePo={() => {}}
      />
    );

    assert.match(html, /Generate Purchase Order/);
    assert.doesNotMatch(
      html,
      /<button type="button" disabled=""[^>]*>.*?Generate Purchase Order/
    );
  });

  test('2. Ineligible or already-awarded quotation disables Generate PO button with explanation', () => {
    const disqState = getPoEligibilityDisplayState(SAMPLE_EVAL.rankings[1], null);
    assert.equal(disqState.canGenerate, false);
    assert.match(disqState.reason || '', /Mandatory cooling spec failed/);

    const existingState = getPoEligibilityDisplayState(SAMPLE_EVAL.rankings[0], {
      po_number: 'PO-2026-00001',
      approval_status: 'pending_approval',
    });
    assert.equal(existingState.canGenerate, false);
    assert.match(existingState.reason || '', /PO-2026-00001 already exists/);

    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={SAMPLE_EVAL}
        selectedQuotationId="q-disq"
        onSelectQuotationId={() => {}}
        onRequestGeneratePo={() => {}}
      />
    );

    assert.match(html, /PO generation unavailable: Mandatory cooling spec failed/);
    assert.match(html, /<button type="button" disabled=""/);
  });

  test('3. Confirmation modal displays authoritative supplier, currency, total, and delivery lead time', () => {
    const html = renderToStaticMarkup(
      <POGenerationConfirmModal
        open={true}
        quotationItem={SAMPLE_EVAL.rankings[0]}
        purchaseRequestTitle="Precision CNC Milling Spindles"
        notes="Awarded per spec match"
        isGenerating={false}
        error={null}
        onChangeNotes={() => {}}
        onClose={() => {}}
        onConfirm={() => {}}
      />
    );

    assert.match(html, /Confirm Purchase Order Generation/);
    assert.match(html, /Pending Approval/);
    assert.match(html, /Apex Precision Ltd/);
    assert.match(html, /USD\s*19,500\.00/);
    assert.match(html, /10 days/);
    assert.match(html, /Confirm &amp; Generate PO/);
  });

  test('4. Confirmation modal loading state prevents duplicate clicks', () => {
    const html = renderToStaticMarkup(
      <POGenerationConfirmModal
        open={true}
        quotationItem={SAMPLE_EVAL.rankings[0]}
        notes=""
        isGenerating={true}
        error={null}
        onChangeNotes={() => {}}
        onClose={() => {}}
        onConfirm={() => {}}
      />
    );

    assert.match(html, /Generating PO\.\.\./);
    assert.match(html, /animate-spin/);
    assert.match(html, /<button type="button" disabled=""[^>]*>.*?Generating PO\.\.\./);
  });

  test('5. API error handling surfaces 400/409 failures cleanly in confirmation modal', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ detail: 'An active Purchase Order (PO-2026-00001) already exists for this quotation.' }),
        {
          status: 409,
          statusText: 'Conflict',
          headers: { 'Content-Type': 'application/json' },
        }
      )) as typeof fetch;

    await assert.rejects(
      () => generatePurchaseOrderApi('q-eligible', 'Award note'),
      (err: any) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 409);
        assert.match(err.message, /already exists/);
        return true;
      }
    );

    const errHtml = renderToStaticMarkup(
      <POGenerationConfirmModal
        open={true}
        quotationItem={SAMPLE_EVAL.rankings[0]}
        notes=""
        isGenerating={false}
        error="An active Purchase Order (PO-2026-00001) already exists for this quotation."
        onChangeNotes={() => {}}
        onClose={() => {}}
        onConfirm={() => {}}
      />
    );

    assert.match(errHtml, /role="alert"/);
    assert.match(errHtml, /PO-2026-00001/);
  });

  test('6. Successful PO generation calls minimal endpoint payload and PO view shows Pending Approval', async () => {
    const calls: Array<{ url: string; body: any; headers: any }> = [];
    const mockPoResp: BackendPurchaseOrderResponse = {
      id: 'po-uuid-1',
      organization_id: 'org-1234',
      supplier_id: 'sup-1',
      purchase_request_id: 'pr-1',
      quotation_id: 'q-eligible',
      rfq_id: 'rfq-1',
      po_number: 'PO-2026-00001',
      total_amount: '19500.00',
      currency: 'USD',
      delivery_days: 10,
      payment_terms: 'Net 30',
      notes: 'Urgent',
      line_items: [{ product_name: 'CNC Spindles', quantity: 10, unit: 'units' }],
      status: 'Draft',
      approval_status: 'pending_approval',
      supplier_dispatch_status: 'not_sent',
      supplier_name: 'Apex Precision Ltd',
      purchase_request_title: 'Precision CNC Milling Spindles',
      rfq_number: 'RFQ-2026-0201',
      approval_id: 'appr-1',
    };

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        body: init?.body ? JSON.parse(String(init.body)) : null,
        headers: init?.headers || {},
      });
      return new Response(JSON.stringify(mockPoResp), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const po = await generatePurchaseOrderApi('q-eligible', 'Urgent');
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/api/purchase-orders/generate'));
    assert.deepEqual(calls[0].body, { quotation_id: 'q-eligible', notes: 'Urgent' });
    assert.equal(calls[0].headers['X-Organization-ID'], 'org-1234');
    assert.equal(po.po_number, 'PO-2026-00001');
    assert.equal(po.approval_status, 'pending_approval');

    const uiOrders: PurchaseOrder[] = [
      {
        id: po.id,
        poNumber: po.po_number,
        prId: po.purchase_request_id || '',
        supplierName: po.supplier_name || 'Apex Precision Ltd',
        itemSummary: po.purchase_request_title || 'Precision CNC Milling Spindles',
        quantity: '10 units',
        totalAmount: 19500,
        currency: 'USD',
        issuedDate: 'Today',
        expectedDelivery: 'In 10 Days',
        paymentTerms: 'Net 30',
        status: 'Draft',
        approvalStatus: 'pending_approval',
      },
    ];

    const poListHtml = renderToStaticMarkup(
      <PurchaseOrdersView
        orders={uiOrders}
        highlightedPo="PO-2026-00001"
        onUpdatePoStatus={() => {}}
      />
    );

    assert.match(poListHtml, /PO-2026-00001/);
    assert.match(poListHtml, /Pending Approval/);
    assert.match(poListHtml, /Apex Precision Ltd/);
    assert.match(poListHtml, /USD\s*19,500\.00/);
    assert.doesNotMatch(poListHtml, /Mark Shipped/);
  });
});
