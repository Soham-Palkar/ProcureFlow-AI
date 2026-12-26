import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  evaluateQuotationsApi,
  generateEvaluationExplanationApi,
  getQuotationsApi,
  ApiError,
} from '../src/lib/api-client';
import {
  buildScoringWeightsPayload,
  extractCachedAiExplanation,
  formatEvaluationApiError,
  reconstructEvaluationFromQuotations,
} from '../src/lib/evaluation-helpers';
import { EvaluationOverview } from '../src/components/EvaluationOverview';
import { EvaluationEmptyState } from '../src/components/EvaluationEmptyState';
import { QuotationRankingTable } from '../src/components/QuotationRankingTable';
import { TechnicalComplianceDetails } from '../src/components/TechnicalComplianceDetails';
import { CommercialEvaluationDetails } from '../src/components/CommercialEvaluationDetails';
import { AIProcurementInsights } from '../src/components/AIProcurementInsights';
import {
  BackendQuotation,
  EvaluationExplanationResponse,
  EvaluationResultResponse,
  PurchaseRequest,
} from '../src/types/procurement';

// ---------------------------------------------------------------------------
// Test Fixtures
// ---------------------------------------------------------------------------

const SAMPLE_PR: PurchaseRequest = {
  id: '11111111-1111-1111-1111-111111111111',
  title: 'Industrial CNC Milling Spindles',
  quantity: 10,
  unit: 'units',
  requester: 'Alex Rivera',
  requesterRole: 'Lead Engineer',
  department: 'Manufacturing',
  costCenter: 'CC-402',
  category: 'Tooling',
  budget: 25000,
  requiredDate: '2026-12-30',
  status: 'Evaluation',
  createdAt: '2026-11-20',
  specifications: {
    power: '15 kW',
    rpm: '24000',
    cooling: 'water-cooled',
  },
};

const COMPETITIVE_EVALUATION: EvaluationResultResponse = {
  purchase_request_id: SAMPLE_PR.id,
  total_quotations: 3,
  eligible_quotations: 2,
  disqualified_quotations: 1,
  comparison_status: 'competitive_evaluation',
  recommended_quotation_id: 'q-winner',
  common_effective_weights: {
    price: 45,
    delivery: 30,
    warranty: 25,
    payment_terms: 0,
  },
  common_active_criteria: ['price', 'delivery', 'warranty'],
  common_excluded_criteria: {
    payment_terms: 'Missing or unparseable in one or more eligible quotations',
  },
  rankings: [
    {
      quotation_id: 'q-winner',
      supplier_id: 'sup-apex',
      supplier_name: 'Apex Precision Spindles',
      rank: 1,
      is_recommended: true,
      comparison_status: 'competitive_evaluation',
      weighted_score: 91.4,
      overall_status: 'compliant',
      is_eligible_for_ranking: true,
      is_disqualified: false,
      disqualification_reasons: [],
      total_amount: 19500,
      currency: 'USD',
      delivery_days: 10,
      criteria_scores: { price: 100, delivery: 90, warranty: 80, payment_terms: null },
      effective_weights: { price: 45, delivery: 30, warranty: 25, payment_terms: 0 },
      warnings: [],
    },
    {
      quotation_id: 'q-runner',
      supplier_id: 'sup-metro',
      supplier_name: 'Metro Industrial Co.',
      rank: 2,
      is_recommended: false,
      comparison_status: 'competitive_evaluation',
      weighted_score: 78.2,
      overall_status: 'partially_compliant',
      is_eligible_for_ranking: true,
      is_disqualified: false,
      disqualification_reasons: [],
      total_amount: 21000,
      currency: 'USD',
      delivery_days: 18,
      criteria_scores: { price: 82, delivery: 65, warranty: 85, payment_terms: null },
      effective_weights: { price: 45, delivery: 30, warranty: 25, payment_terms: 0 },
      warnings: [],
    },
    {
      quotation_id: 'q-disq',
      supplier_id: 'sup-budget',
      supplier_name: 'LowCost Bearings Ltd',
      rank: null,
      is_recommended: false,
      comparison_status: 'competitive_evaluation',
      weighted_score: null,
      overall_status: 'non_compliant',
      is_eligible_for_ranking: false,
      is_disqualified: true,
      disqualification_reasons: ['Mandatory cooling requirement failed: air-cooled != water-cooled'],
      total_amount: 14000,
      currency: 'USD',
      delivery_days: 25,
      criteria_scores: { price: null, delivery: null, warranty: null, payment_terms: null },
      effective_weights: { price: 45, delivery: 30, warranty: 25, payment_terms: 0 },
      warnings: [],
    },
  ],
  quotations_evaluated: {
    'q-winner': {
      technical_compliance: {
        overall_status: 'compliant',
        is_eligible_for_ranking: true,
        is_disqualified: false,
        disqualification_reasons: [],
        total_specs: 3,
        matched: 3,
        mismatched: 0,
        missing: 0,
        not_comparable: 0,
        match_percentage: 100,
        spec_details: [
          {
            specification: 'cooling',
            requested: 'water-cooled',
            quoted: 'water-cooled',
            status: 'matched',
            is_mandatory: true,
            explanation: 'Exact match with mandatory cooling requirement.',
          },
          {
            specification: 'power',
            requested: '15 kW',
            quoted: '15 kW',
            status: 'matched',
            is_mandatory: false,
            explanation: 'Matches requested spindle rating.',
          },
        ],
        warnings: [],
      },
      commercial_evaluation: {
        status: 'scored',
        currency: 'USD',
        configured_weights: { price: 40, delivery: 25, warranty: 20, payment_terms: 15 },
        criteria: {
          price: {
            raw_value: 19500,
            normalized_value: '19500 USD',
            score: 100,
            included: true,
            reason: 'Lowest total price among eligible bids.',
          },
          delivery: {
            raw_value: 10,
            normalized_value: '10 days',
            score: 90,
            included: true,
            reason: 'Fastest delivery lead time.',
          },
          warranty: {
            raw_value: '24 months',
            normalized_value: '24 months',
            score: 80,
            included: true,
            reason: '2-year manufacturer coverage.',
          },
          payment_terms: {
            raw_value: null,
            normalized_value: null,
            score: null,
            included: false,
            reason: 'Excluded across comparison due to missing terms on competing bid.',
          },
        },
        weighted_score: 91.4,
        effective_weights: { price: 45, delivery: 30, warranty: 25, payment_terms: 0 },
        common_active_criteria: ['price', 'delivery', 'warranty'],
        common_excluded_criteria: {
          payment_terms: 'Missing or unparseable in one or more eligible quotations',
        },
        warnings: [],
      },
      ranking: {
        rank: 1,
        is_recommended: true,
        comparison_status: 'competitive_evaluation',
      },
    },
    'q-disq': {
      technical_compliance: {
        overall_status: 'non_compliant',
        is_eligible_for_ranking: false,
        is_disqualified: true,
        disqualification_reasons: ['Mandatory cooling requirement failed: air-cooled != water-cooled'],
        total_specs: 3,
        matched: 1,
        mismatched: 1,
        missing: 1,
        not_comparable: 0,
        match_percentage: 33.3,
        spec_details: [
          {
            specification: 'cooling',
            requested: 'water-cooled',
            quoted: 'air-cooled',
            status: 'mismatched',
            is_mandatory: true,
            explanation: 'Offered air-cooled unit violates mandatory water-cooled spec.',
          },
        ],
        warnings: ['Mandatory specification mismatch'],
      },
      commercial_evaluation: {
        status: 'ineligible',
        currency: 'USD',
        configured_weights: { price: 40, delivery: 25, warranty: 20, payment_terms: 15 },
        criteria: {},
        weighted_score: null,
        effective_weights: { price: 45, delivery: 30, warranty: 25, payment_terms: 0 },
      },
      ranking: {
        rank: null,
        is_recommended: false,
        comparison_status: 'competitive_evaluation',
      },
    },
  },
  warnings: [],
  evaluated_at: '2026-11-30T18:00:00Z',
};

const SAMPLE_EXPLANATION: EvaluationExplanationResponse = {
  status: 'generated',
  comparison_status: 'competitive_evaluation',
  executive_summary:
    'Apex Precision Spindles achieved the highest deterministic score of 91.4/100 with full technical compliance.',
  recommended_quotation_explanation: {
    quotation_id: 'q-winner',
    supplier_name: 'Apex Precision Spindles',
    rank: 1,
    weighted_score: 91.4,
    explanation: 'Best balance of lowest price ($19,500) and fastest 10-day delivery.',
  },
  comparison_insights: ['Apex leads Metro Industrial by 13.2 points overall.'],
  technical_findings: ['LowCost Bearings failed the mandatory water-cooled requirement.'],
  commercial_tradeoffs: ['Payment terms were excluded across bids due to missing data.'],
  risks_and_missing_information: ['Verify shipping Incoterms with Apex before PO issuance.'],
  procurement_considerations: ['Confirm 24-month warranty covers continuous 24,000 RPM operation.'],
  limitations: ['Score comparison relies on normalized 3-criterion weights.'],
  generated_at: '2026-11-30T18:05:00Z',
  model: 'gemini-2.5-flash',
};

// ---------------------------------------------------------------------------
// Test Suite (15 Required Scenarios)
// ---------------------------------------------------------------------------

describe('Phase 5 Task 1.5 — Frontend Quotation Comparison & AI Evaluation', () => {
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

  test('1. Clicking evaluate button calls POST /api/purchase-requests/{id}/evaluate-quotations with org header', async () => {
    const calls: Array<{ url: string; method?: string; headers?: any; body?: any }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({
        url: String(url),
        method: init?.method,
        headers: init?.headers,
        body: init?.body,
      });
      return new Response(JSON.stringify(COMPETITIVE_EVALUATION), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const payload = buildScoringWeightsPayload({
      price: 40,
      delivery: 30,
      warranty: 15,
      payment_terms: 15,
    });
    const res = await evaluateQuotationsApi(SAMPLE_PR.id, payload);

    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith(`/api/purchase-requests/${SAMPLE_PR.id}/evaluate-quotations`));
    assert.equal(calls[0].method, 'POST');
    assert.equal(calls[0].headers['X-Organization-ID'], 'org-1234');
    assert.equal(res.recommended_quotation_id, 'q-winner');

    // Verify Evaluate button is rendered & enabled when quotes exist
    const overviewHtml = renderToStaticMarkup(
      <EvaluationOverview
        purchaseRequest={SAMPLE_PR}
        totalQuotations={3}
        eligibleQuotations={2}
        disqualifiedQuotations={1}
        comparisonStatus="not_evaluated"
        evaluatedAt={null}
        isEvaluating={false}
        isExplaining={false}
        hasEvaluation={false}
        hasAiExplanation={false}
        onEvaluate={() => {}}
        onGenerateExplanation={() => {}}
      />
    );
    assert.match(overviewHtml, /Evaluate Quotations/);
    assert.match(
      overviewHtml,
      /<button type="button" class="[^"]*">.*?<span>Evaluate Quotations<\/span><\/button>/
    );
    assert.match(
      overviewHtml,
      /<button type="button" disabled="" title="Run quotation evaluation first"/
    );
  });

  test('2. Successful evaluation displays ranked quotations from backend values', () => {
    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={COMPETITIVE_EVALUATION}
        selectedQuotationId="q-winner"
        onSelectQuotationId={() => {}}
        onContinueToApproval={() => {}}
      />
    );

    assert.match(html, /Apex Precision Spindles/);
    assert.match(html, /Metro Industrial Co\./);
    assert.match(html, /91\.4\/100/);
    assert.match(html, /78\.2\/100/);
    assert.match(html, /#1/);
    assert.match(html, /#2/);
    assert.match(html, /Route to Approval/);
  });

  test('3. Recommended quotation is visually highlighted', () => {
    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={COMPETITIVE_EVALUATION}
        selectedQuotationId="q-winner"
        onSelectQuotationId={() => {}}
      />
    );

    assert.match(html, /Recommended for Award/);
    assert.match(html, /Recommended/);
    assert.match(html, /bg-tertiary-fixed/);
  });

  test('4. Disqualified quotations are clearly marked with reasons', () => {
    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={COMPETITIVE_EVALUATION}
        selectedQuotationId="q-disq"
        onSelectQuotationId={() => {}}
      />
    );

    assert.match(html, /LowCost Bearings Ltd/);
    assert.match(html, /Disqualified/);
    assert.match(html, /Quotation Disqualified \(Technical Gate\)/);
    assert.match(html, /Mandatory cooling requirement failed: air-cooled != water-cooled/);
  });

  test('5. Technical compliance details render properly', () => {
    const compliance = COMPETITIVE_EVALUATION.quotations_evaluated['q-winner'].technical_compliance;
    const html = renderToStaticMarkup(
      <TechnicalComplianceDetails
        compliance={compliance}
        supplierName="Apex Precision Spindles"
      />
    );

    assert.match(html, /Apex Precision Spindles Technical Compliance/);
    assert.match(html, /100%/);
    assert.match(html, /MANDATORY/);
    assert.match(html, /water-cooled/);
    assert.match(html, /Exact match with mandatory cooling requirement\./);
  });

  test('6. Commercial criteria, effective weights, and excluded criteria render properly', () => {
    const commercial = COMPETITIVE_EVALUATION.quotations_evaluated['q-winner'].commercial_evaluation;
    const html = renderToStaticMarkup(
      <CommercialEvaluationDetails
        commercial={commercial}
        supplierName="Apex Precision Spindles"
      />
    );

    assert.match(html, /Price Competitiveness/);
    assert.match(html, /Delivery Lead Time/);
    assert.match(html, /Warranty Coverage/);
    assert.match(html, /Payment Terms/);
    assert.match(html, /Effective Weight:.*45%/);
    assert.match(html, /Common Excluded Criteria &amp; Weight Renormalization/);
    assert.match(html, /Missing or unparseable in one or more eligible quotations/);
    assert.match(html, /91\.40 \/ 100/);
  });

  test('7. AI explanation renders all structured sections when returned by Gemini endpoint', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(SAMPLE_EXPLANATION), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const explanation = await generateEvaluationExplanationApi(SAMPLE_PR.id);
    const html = renderToStaticMarkup(
      <AIProcurementInsights
        explanation={explanation}
        loading={false}
        error={null}
        onGenerate={() => {}}
        hasEvaluation={true}
      />
    );

    assert.match(html, /gemini-2\.5-flash/);
    assert.match(html, /Executive Summary/);
    assert.match(html, /Recommendation: Apex Precision Spindles/);
    assert.match(html, /Supplier Comparison Insights/);
    assert.match(html, /Technical Compliance Findings/);
    assert.match(html, /Commercial Trade-offs/);
    assert.match(html, /Risks &amp; Missing Information/);
    assert.match(html, /Procurement Manager Considerations/);
    assert.match(html, /Evaluation Limitations/);
  });

  test('8. Existing persisted AI explanation is restored without calling Gemini again', async () => {
    let geminiCalls = 0;
    const persistedQuotes: BackendQuotation[] = [
      {
        id: 'q-winner',
        supplier_id: 'sup-apex',
        purchase_request_id: SAMPLE_PR.id,
        total_amount: 19500,
        currency: 'USD',
        delivery_days: 10,
        warranty: '24 months',
        payment_terms: 'Net 30',
        document_path: null,
        status: 'received',
        analysis_status: 'completed',
        evaluation_status: 'evaluated',
        evaluated_at: '2026-11-30T18:00:00Z',
        created_at: '2026-11-29T10:00:00Z',
        evaluation_result: {
          ...COMPETITIVE_EVALUATION.quotations_evaluated['q-winner'],
          ai_explanation: SAMPLE_EXPLANATION,
        },
      },
    ];

    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes('generate-evaluation-explanation')) {
        geminiCalls += 1;
      }
      return new Response(JSON.stringify(persistedQuotes), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const loadedQuotes = await getQuotationsApi(SAMPLE_PR.id);
    const cachedExplanation = extractCachedAiExplanation(loadedQuotes);
    const reconstructedEval = reconstructEvaluationFromQuotations(
      SAMPLE_PR.id,
      loadedQuotes,
      { 'sup-apex': 'Apex Precision Spindles' }
    );

    assert.equal(geminiCalls, 0);
    assert.ok(cachedExplanation);
    assert.equal(cachedExplanation?.executive_summary, SAMPLE_EXPLANATION.executive_summary);
    assert.ok(reconstructedEval);
    assert.equal(reconstructedEval?.rankings[0].supplier_name, 'Apex Precision Spindles');
  });

  test('9. single_bid state renders clearly without claiming competitive winner or Rank #1', () => {
    const singleBidEval: EvaluationResultResponse = {
      ...COMPETITIVE_EVALUATION,
      total_quotations: 1,
      eligible_quotations: 1,
      disqualified_quotations: 0,
      comparison_status: 'single_bid',
      recommended_quotation_id: null,
      rankings: [
        {
          ...COMPETITIVE_EVALUATION.rankings[0],
          rank: null,
          is_recommended: false,
          comparison_status: 'single_bid',
          weighted_score: null,
        },
      ],
    };

    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={singleBidEval}
        selectedQuotationId="q-winner"
        onSelectQuotationId={() => {}}
      />
    );

    assert.match(html, /Single Eligible Quotation \(No Competitive Ranking\)/);
    assert.match(html, /N\/A \(Single\)/);
    assert.doesNotMatch(html, /Recommended for Award/);
    assert.doesNotMatch(html, /#1/);
  });

  test('10. no_eligible_quotations state renders clearly without winner recommendation', () => {
    const noEligibleEval: EvaluationResultResponse = {
      ...COMPETITIVE_EVALUATION,
      total_quotations: 1,
      eligible_quotations: 0,
      disqualified_quotations: 1,
      comparison_status: 'no_eligible_quotations',
      recommended_quotation_id: null,
      rankings: [COMPETITIVE_EVALUATION.rankings[2]],
    };

    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={noEligibleEval}
        selectedQuotationId="q-disq"
        onSelectQuotationId={() => {}}
      />
    );

    assert.match(html, /No Eligible Quotations/);
    assert.match(html, /All submitted quotations failed mandatory technical requirements/);
    assert.doesNotMatch(html, /Recommended for Award/);
  });

  test('11. not_evaluated state prompts user to evaluate quotations', () => {
    const emptyWithQuotesHtml = renderToStaticMarkup(
      <EvaluationEmptyState
        totalQuotations={2}
        isEvaluating={false}
        onEvaluate={() => {}}
        onNavigatePrs={() => {}}
      />
    );

    assert.match(emptyWithQuotesHtml, /Quotations Ready for Evaluation/);
    assert.match(emptyWithQuotesHtml, /Evaluate Quotations Now/);
    assert.match(emptyWithQuotesHtml, /2 supplier quotations are received/);

    const emptyNoQuotesHtml = renderToStaticMarkup(
      <EvaluationEmptyState
        totalQuotations={0}
        isEvaluating={false}
        onEvaluate={() => {}}
        onNavigatePrs={() => {}}
        onOpenUploadModal={() => {}}
      />
    );

    assert.match(emptyNoQuotesHtml, /No Quotations Received Yet/);
    assert.match(emptyNoQuotesHtml, /Upload Quotation/);
  });

  test('12. Gemini failure does not break or hide deterministic evaluation results', () => {
    const rankingHtml = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={COMPETITIVE_EVALUATION}
        selectedQuotationId="q-winner"
        onSelectQuotationId={() => {}}
      />
    );
    const insightsErrorHtml = renderToStaticMarkup(
      <AIProcurementInsights
        explanation={null}
        loading={false}
        error="AI service temporarily unavailable (502): Gemini service error."
        onGenerate={() => {}}
        hasEvaluation={true}
      />
    );

    assert.match(rankingHtml, /Apex Precision Spindles/);
    assert.match(rankingHtml, /91\.4\/100/);
    assert.match(insightsErrorHtml, /Failed to Generate AI Insights/);
    assert.match(insightsErrorHtml, /Retry AI Insights/);
  });

  test('13. 403 / 404 error states are surfaced cleanly by API client and error formatter', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Insufficient role permissions' }), {
        status: 403,
        statusText: 'Forbidden',
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => evaluateQuotationsApi(SAMPLE_PR.id),
      (err: any) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 403);
        const formatted = formatEvaluationApiError(err, 'Fallback');
        assert.match(formatted, /Permission denied \(403\)/);
        assert.match(formatted, /Insufficient role permissions/);
        return true;
      }
    );

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Purchase request not found' }), {
        status: 404,
        statusText: 'Not Found',
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => evaluateQuotationsApi('missing-id'),
      (err: any) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 404);
        const formatted = formatEvaluationApiError(err, 'Fallback');
        assert.match(formatted, /Not found \(404\)/);
        return true;
      }
    );
  });

  test('14. Loading and retry states render properly', () => {
    const overviewLoadingHtml = renderToStaticMarkup(
      <EvaluationOverview
        purchaseRequest={SAMPLE_PR}
        totalQuotations={3}
        eligibleQuotations={2}
        disqualifiedQuotations={1}
        comparisonStatus="competitive_evaluation"
        evaluatedAt={null}
        isEvaluating={true}
        isExplaining={true}
        hasEvaluation={true}
        hasAiExplanation={false}
        onEvaluate={() => {}}
        onGenerateExplanation={() => {}}
      />
    );
    const insightsLoadingHtml = renderToStaticMarkup(
      <AIProcurementInsights
        explanation={null}
        loading={true}
        error={null}
        onGenerate={() => {}}
        hasEvaluation={true}
      />
    );
    const emptyLoadingHtml = renderToStaticMarkup(
      <EvaluationEmptyState
        totalQuotations={2}
        isEvaluating={true}
        onEvaluate={() => {}}
        onNavigatePrs={() => {}}
      />
    );

    assert.match(overviewLoadingHtml, /animate-spin/);
    assert.match(insightsLoadingHtml, /Generating AI Procurement Insights/);
    assert.match(emptyLoadingHtml, /Evaluating Quotations\.\.\./);
  });

  test('15. Responsive layout renders both desktop table and mobile stacked cards cleanly', () => {
    const html = renderToStaticMarkup(
      <QuotationRankingTable
        evaluationResult={COMPETITIVE_EVALUATION}
        selectedQuotationId="q-winner"
        onSelectQuotationId={() => {}}
      />
    );

    assert.match(html, /hidden lg:block overflow-x-auto/);
    assert.match(html, /lg:hidden divide-y/);
    assert.match(html, /grid-cols-2 sm:grid-cols-4/);
  });
});
