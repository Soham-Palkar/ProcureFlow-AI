import {
  BackendQuotation,
  EvaluationExplanationResponse,
  EvaluationResultResponse,
  QuotationRankingItem,
} from '../types/procurement';

export function formatEvaluationApiError(err: any, fallback: string): string {
  const status = err?.status ?? err?.response?.status;
  const detail = err?.response?.data?.detail || err?.message || fallback;

  if (status === 403) {
    return `Permission denied (403): ${detail}. Only organization Owners, Admins, or Procurement Managers can run evaluations.`;
  }
  if (status === 404) {
    return `Not found (404): ${detail}`;
  }
  if (status === 429) {
    return `AI rate limit exceeded (429): ${detail}. Deterministic evaluation results remain valid.`;
  }
  if (status === 502 || status === 504) {
    return `AI service temporarily unavailable (${status}): ${detail}. Deterministic evaluation results remain valid.`;
  }
  return detail;
}

export function buildScoringWeightsPayload(weights: {
  price: number;
  delivery: number;
  warranty: number;
  payment_terms: number;
}): Record<string, number> | undefined {
  const totalWeight =
    weights.price + weights.delivery + weights.warranty + weights.payment_terms;
  if (totalWeight <= 0) return undefined;

  return {
    price: Number(((weights.price / totalWeight) * 100).toFixed(2)),
    delivery: Number(((weights.delivery / totalWeight) * 100).toFixed(2)),
    warranty: Number(((weights.warranty / totalWeight) * 100).toFixed(2)),
    payment_terms: Number(((weights.payment_terms / totalWeight) * 100).toFixed(2)),
  };
}

export function extractCachedAiExplanation(
  quotes: BackendQuotation[]
): EvaluationExplanationResponse | null {
  for (const q of quotes) {
    if (
      q.evaluation_status === 'evaluated' &&
      q.evaluation_result?.ai_explanation
    ) {
      return q.evaluation_result.ai_explanation as EvaluationExplanationResponse;
    }
  }
  return null;
}

export function reconstructEvaluationFromQuotations(
  prId: string,
  quotes: BackendQuotation[],
  supplierNameMap: Record<string, string> = {}
): EvaluationResultResponse | null {
  const evaluatedQuotes = quotes.filter(
    (q) => q.evaluation_status === 'evaluated' && q.evaluation_result
  );
  if (evaluatedQuotes.length === 0) {
    return null;
  }

  const sampleQuote = evaluatedQuotes.find((q) => q.evaluation_result?.ranking);
  if (!sampleQuote) {
    return null;
  }

  const rankingInfo = sampleQuote.evaluation_result.ranking;
  const quotationsEvaluated: Record<string, any> = {};
  const rankingsList: QuotationRankingItem[] = [];

  quotes.forEach((q) => {
    const ev = q.evaluation_result;
    if (ev) {
      quotationsEvaluated[q.id] = ev;
      const r = ev.ranking || {};
      const tc = ev.technical_compliance || ev;
      const ce = ev.commercial_evaluation || {};

      rankingsList.push({
        quotation_id: q.id,
        supplier_id: q.supplier_id,
        supplier_name:
          (q as any).supplier?.name ||
          supplierNameMap[q.supplier_id] ||
          `Supplier (${q.supplier_id.slice(0, 8)})`,
        rank: r.rank ?? null,
        is_recommended: Boolean(r.is_recommended),
        comparison_status: r.comparison_status,
        weighted_score: ce.weighted_score ?? null,
        overall_status: tc.overall_status || ev.overall_status || 'not_evaluated',
        is_eligible_for_ranking: Boolean(
          ev.is_eligible_for_ranking ?? tc.is_eligible_for_ranking
        ),
        is_disqualified: Boolean(tc.is_disqualified ?? ev.is_disqualified),
        disqualification_reasons:
          ev.disqualification_reasons || tc.disqualification_reasons || [],
        total_amount:
          q.total_amount !== null && q.total_amount !== undefined
            ? Number(q.total_amount)
            : null,
        currency: q.currency || 'USD',
        delivery_days: q.delivery_days,
        criteria_scores: ce.criteria
          ? Object.fromEntries(
              Object.entries(ce.criteria).map(([k, v]: [string, any]) => [
                k,
                v?.score ?? null,
              ])
            )
          : {},
        effective_weights: ce.effective_weights || {},
        warnings: ce.warnings || [],
      });
    }
  });

  rankingsList.sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank;
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return 0;
  });

  const sampleCe = sampleQuote.evaluation_result?.commercial_evaluation;
  const eligibleCount = quotes.filter(
    (q) =>
      q.evaluation_result?.is_eligible_for_ranking ??
      q.evaluation_result?.technical_compliance?.is_eligible_for_ranking
  ).length;
  const disqualifiedCount = quotes.filter(
    (q) =>
      q.evaluation_result?.is_disqualified ??
      q.evaluation_result?.technical_compliance?.is_disqualified
  ).length;

  return {
    purchase_request_id: prId,
    total_quotations: quotes.length,
    eligible_quotations: eligibleCount,
    disqualified_quotations: disqualifiedCount,
    comparison_status:
      rankingInfo.comparison_status ||
      (eligibleCount > 1
        ? 'competitive_evaluation'
        : eligibleCount === 1
        ? 'single_bid'
        : 'no_eligible_quotations'),
    recommended_quotation_id:
      rankingsList.find((r) => r.is_recommended)?.quotation_id || null,
    common_effective_weights: sampleCe?.effective_weights || {},
    common_active_criteria: sampleCe?.common_active_criteria || [],
    common_excluded_criteria: sampleCe?.common_excluded_criteria || {},
    rankings: rankingsList,
    quotations_evaluated: quotationsEvaluated,
    warnings: sampleCe?.warnings || [],
    evaluated_at: sampleQuote.evaluated_at || new Date().toISOString(),
  };
}
