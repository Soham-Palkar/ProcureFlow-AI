import React, { useState, useEffect } from 'react';
import {
  Award,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  SlidersHorizontal,
  Banknote,
  Truck,
  Shield,
  CreditCard,
  Eye,
  ShoppingBag,
} from 'lucide-react';
import {
  QuotationRankingItem,
  EvaluationResultResponse,
  TechnicalComplianceData,
  CommercialEvaluationData,
} from '../types/procurement';
import { TechnicalComplianceDetails } from './TechnicalComplianceDetails';
import { CommercialEvaluationDetails } from './CommercialEvaluationDetails';

export interface ActivePurchaseOrderSummary {
  id?: string;
  po_number: string;
  approval_status: string;
}

export function getPoEligibilityDisplayState(
  item: QuotationRankingItem,
  existingPo?: ActivePurchaseOrderSummary | null
): { canGenerate: boolean; reason: string | null } {
  if (existingPo) {
    return {
      canGenerate: false,
      reason: `Purchase Order ${existingPo.po_number} already exists (${existingPo.approval_status.replace(/_/g, ' ')}).`,
    };
  }
  if (item.is_disqualified) {
    return {
      canGenerate: false,
      reason:
        item.disqualification_reasons?.[0] ||
        'Quotation is technically disqualified under Phase 5 compliance rules.',
    };
  }
  if (!item.is_eligible_for_ranking) {
    return {
      canGenerate: false,
      reason: 'Quotation is not eligible for award under Phase 5 evaluation rules.',
    };
  }
  if (item.total_amount === null || item.total_amount === undefined || Number(item.total_amount) <= 0) {
    return {
      canGenerate: false,
      reason: 'Quotation is missing a valid positive total amount.',
    };
  }
  if (item.delivery_days === null || item.delivery_days === undefined) {
    return {
      canGenerate: false,
      reason: 'Quotation is missing required delivery lead time.',
    };
  }
  return { canGenerate: true, reason: null };
}

interface QuotationRankingTableProps {
  evaluationResult: EvaluationResultResponse;
  selectedQuotationId: string | null;
  onSelectQuotationId: (id: string) => void;
  onContinueToApproval?: (quotationId: string, supplierName: string) => void;
  existingPoByQuotationId?: Record<string, ActivePurchaseOrderSummary>;
  onRequestGeneratePo?: (item: QuotationRankingItem) => void;
  isGeneratingPo?: boolean;
}

export const QuotationRankingTable: React.FC<QuotationRankingTableProps> = ({
  evaluationResult,
  selectedQuotationId,
  onSelectQuotationId,
  onContinueToApproval,
  existingPoByQuotationId = {},
  onRequestGeneratePo,
  isGeneratingPo = false,
}) => {
  const [detailTab, setDetailTab] = useState<'technical' | 'commercial'>('technical');
  const [expandedQuotationId, setExpandedQuotationId] = useState<string | null>(
    selectedQuotationId || evaluationResult.rankings[0]?.quotation_id || null
  );

  useEffect(() => {
    setExpandedQuotationId(
      selectedQuotationId || evaluationResult.rankings[0]?.quotation_id || null
    );
  }, [evaluationResult.purchase_request_id, selectedQuotationId, evaluationResult.rankings]);

  const {
    comparison_status,
    recommended_quotation_id,
    common_effective_weights,
    common_excluded_criteria,
    rankings,
    quotations_evaluated,
  } = evaluationResult;

  const toggleExpand = (qId: string) => {
    if (expandedQuotationId === qId) {
      setExpandedQuotationId(null);
    } else {
      setExpandedQuotationId(qId);
      onSelectQuotationId(qId);
    }
  };

  const selectedRanking = rankings.find(
    (r) => r.quotation_id === (expandedQuotationId || selectedQuotationId)
  );
  const selectedQuoteData = selectedRanking
    ? quotations_evaluated[selectedRanking.quotation_id]
    : null;

  const technicalData: TechnicalComplianceData | null =
    selectedQuoteData?.technical_compliance || selectedQuoteData || null;
  const commercialData: CommercialEvaluationData | null =
    selectedQuoteData?.commercial_evaluation || null;

  return (
    <div className="space-y-6">
      {/* 1. Comparison Status Callouts */}
      {comparison_status === 'single_bid' && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-3 text-amber-800 text-xs">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-semibold text-sm text-amber-900">Single Eligible Quotation (No Competitive Ranking)</h4>
            <p className="leading-relaxed">
              Only one eligible quotation was submitted or passed technical compliance. Comparative ranking and competitive weighted scores are unavailable due to the absence of competing bids. You may inspect the supplier's commercial terms and technical compliance below.
            </p>
          </div>
        </div>
      )}

      {comparison_status === 'no_eligible_quotations' && (
        <div className="p-4 rounded-xl bg-error-container/20 border border-error-container/50 flex items-start gap-3 text-error text-xs">
          <XCircle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h4 className="font-semibold text-sm">No Eligible Quotations</h4>
            <p className="leading-relaxed">
              All submitted quotations failed mandatory technical requirements or were disqualified. No winner can be recommended. Review the recorded disqualification reasons below and consider re-issuing the RFQ or clarifying specifications.
            </p>
          </div>
        </div>
      )}

      {comparison_status === 'competitive_evaluation' && recommended_quotation_id && (
        <div className="p-4 rounded-xl bg-tertiary-fixed/20 border border-tertiary-fixed/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed flex items-center justify-center shrink-0">
              <Award className="w-5 h-5" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-tertiary">
                Recommended for Award
              </span>
              <h4 className="text-sm font-semibold text-on-surface">
                {rankings.find((r) => r.is_recommended)?.supplier_name || 'Rank #1 Supplier'}
              </h4>
              <p className="text-[11px] text-secondary mt-0.5">
                Achieved top deterministic score of{' '}
                <strong className="text-on-surface font-mono">
                  {rankings.find((r) => r.is_recommended)?.weighted_score?.toFixed(1) ?? '—'}/100
                </strong>{' '}
                with full technical compliance.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onRequestGeneratePo && (() => {
              const rec = rankings.find((r) => r.is_recommended);
              if (!rec) return null;
              const recPo = existingPoByQuotationId[rec.quotation_id] || null;
              const recState = getPoEligibilityDisplayState(rec, recPo);
              return (
                <button
                  type="button"
                  onClick={() => onRequestGeneratePo(rec)}
                  disabled={!recState.canGenerate || isGeneratingPo}
                  title={recState.reason || 'Generate server-validated Purchase Order'}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>{recPo ? `PO ${recPo.po_number}` : 'Generate Purchase Order'}</span>
                </button>
              );
            })()}
            {onContinueToApproval && (
              <button
                type="button"
                onClick={() => {
                  const rec = rankings.find((r) => r.is_recommended);
                  if (rec) onContinueToApproval(rec.quotation_id, rec.supplier_name || 'Recommended Supplier');
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-surface-container-lowest border border-outline-variant/40 text-on-surface text-xs font-semibold rounded-lg hover:bg-surface-container transition-colors cursor-pointer"
              >
                <span>Route to Approval</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2. Common Effective Weights Distribution Bar */}
      {common_effective_weights && Object.keys(common_effective_weights).length > 0 && (
        <div className="bg-surface-container-low rounded-xl border border-outline-variant/20 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <span className="font-semibold text-on-surface text-[11px] uppercase tracking-wider flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-primary" />
              <span>Common Effective Scoring Weights</span>
            </span>
            <span className="text-[11px] text-secondary">
              Weights applied equally across all eligible bids (Total: 100%)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="bg-surface-container-lowest p-2 rounded-lg border border-outline-variant/20">
              <span className="text-[10px] text-secondary">Price Competitiveness</span>
              <p className="font-mono font-bold text-on-surface text-sm">
                {common_effective_weights.price ?? 0}%
              </p>
            </div>
            <div className="bg-surface-container-lowest p-2 rounded-lg border border-outline-variant/20">
              <span className="text-[10px] text-secondary">Delivery Lead Time</span>
              <p className="font-mono font-bold text-on-surface text-sm">
                {common_effective_weights.delivery ?? 0}%
              </p>
            </div>
            <div className="bg-surface-container-lowest p-2 rounded-lg border border-outline-variant/20">
              <span className="text-[10px] text-secondary">Warranty Coverage</span>
              <p className="font-mono font-bold text-on-surface text-sm">
                {common_effective_weights.warranty ?? 0}%
              </p>
            </div>
            <div className="bg-surface-container-lowest p-2 rounded-lg border border-outline-variant/20">
              <span className="text-[10px] text-secondary">Payment Terms</span>
              <p className="font-mono font-bold text-on-surface text-sm">
                {common_effective_weights.payment_terms ?? 0}%
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. Ranked Quotations Table */}
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xs overflow-hidden">
        <div className="p-4 border-b border-outline-variant/20 flex items-center justify-between">
          <h3 className="font-semibold text-sm text-on-surface">Ranked Quotations Comparison</h3>
          <span className="text-xs text-secondary">{rankings.length} Quotations</span>
        </div>

        {/* Desktop Table View */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-surface-container-low text-secondary text-[11px] font-semibold uppercase tracking-wider border-b border-outline-variant/30">
                <th className="py-3 px-4">Rank</th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">Total Amount</th>
                <th className="py-3 px-4">Delivery</th>
                <th className="py-3 px-4">Warranty</th>
                <th className="py-3 px-4">Payment Terms</th>
                <th className="py-3 px-4">Tech Compliance</th>
                <th className="py-3 px-4">Score</th>
                <th className="py-3 px-4">Outcome</th>
                <th className="py-3 px-4 text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20">
              {rankings.map((quote) => {
                const isWinner = quote.is_recommended;
                const isDisq = quote.is_disqualified;
                const isExpanded = expandedQuotationId === quote.quotation_id;

                return (
                  <tr
                    key={quote.quotation_id}
                    onClick={() => toggleExpand(quote.quotation_id)}
                    className={`transition-colors cursor-pointer ${
                      isWinner
                        ? 'bg-tertiary-fixed/10 hover:bg-tertiary-fixed/15'
                        : isDisq
                        ? 'bg-surface-container-low/30 hover:bg-surface-container-low/50 opacity-75'
                        : isExpanded
                        ? 'bg-surface-container-low'
                        : 'hover:bg-surface-container-low/40'
                    }`}
                  >
                    {/* Rank */}
                    <td className="py-3 px-4 font-mono font-bold">
                      {quote.rank ? (
                        <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs ${
                          quote.rank === 1 ? 'bg-primary text-on-primary' : 'bg-surface-container text-secondary'
                        }`}>
                          #{quote.rank}
                        </span>
                      ) : (
                        <span className="text-secondary">—</span>
                      )}
                    </td>

                    {/* Supplier */}
                    <td className="py-3 px-4 font-medium text-on-surface whitespace-nowrap">
                      <div>
                        <span className="font-semibold">{quote.supplier_name || 'Supplier'}</span>
                        <span className="block text-[10px] font-mono text-secondary">
                          {quote.quotation_id.slice(0, 8)}
                        </span>
                      </div>
                    </td>

                    {/* Total Amount */}
                    <td className="py-3 px-4 font-mono font-medium text-on-surface whitespace-nowrap">
                      {quote.total_amount !== null && quote.total_amount !== undefined ? (
                        <span>{quote.currency} {Number(quote.total_amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      ) : (
                        <span className="text-secondary italic">Not provided</span>
                      )}
                    </td>

                    {/* Delivery */}
                    <td className="py-3 px-4 text-secondary whitespace-nowrap">
                      {quote.delivery_days ? `${quote.delivery_days} days` : '—'}
                    </td>

                    {/* Warranty */}
                    <td className="py-3 px-4 text-secondary whitespace-nowrap">
                      {quotations_evaluated[quote.quotation_id]?.commercial_evaluation?.criteria?.warranty?.raw_value || '—'}
                    </td>

                    {/* Payment Terms */}
                    <td className="py-3 px-4 text-secondary whitespace-nowrap">
                      {quotations_evaluated[quote.quotation_id]?.commercial_evaluation?.criteria?.payment_terms?.raw_value || '—'}
                    </td>

                    {/* Tech Compliance */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      {quote.overall_status === 'compliant' ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
                          Compliant
                        </span>
                      ) : quote.overall_status === 'partially_compliant' ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/20">
                          Partially Compliant
                        </span>
                      ) : quote.overall_status === 'non_compliant' ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-error-container/40 text-error border border-error-container">
                          Non-Compliant
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-surface-container text-secondary">
                          {quote.overall_status || 'Not Evaluated'}
                        </span>
                      )}
                    </td>

                    {/* Weighted Score */}
                    <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">
                      {quote.weighted_score !== null ? (
                        <span className="text-primary">{quote.weighted_score.toFixed(1)}/100</span>
                      ) : (
                        <span className="text-secondary font-normal text-[11px]">
                          {comparison_status === 'single_bid' ? 'N/A (Single)' : '—'}
                        </span>
                      )}
                    </td>

                    {/* Outcome Badge */}
                    <td className="py-3 px-4 whitespace-nowrap">
                      {isWinner ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-tertiary-fixed text-on-tertiary-fixed">
                          <Award className="w-3 h-3" />
                          <span>Recommended</span>
                        </span>
                      ) : isDisq ? (
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-error-container/20 text-error">
                          Disqualified
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-surface-container text-secondary">
                          Eligible
                        </span>
                      )}
                    </td>

                    {/* Toggle / Inspect Action */}
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline">
                        <span>Inspect</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Stacked Cards View */}
        <div className="lg:hidden divide-y divide-outline-variant/20">
          {rankings.map((quote) => {
            const isWinner = quote.is_recommended;
            const isDisq = quote.is_disqualified;
            const isExpanded = expandedQuotationId === quote.quotation_id;

            return (
              <div
                key={quote.quotation_id}
                onClick={() => toggleExpand(quote.quotation_id)}
                className={`p-4 space-y-2 cursor-pointer ${
                  isWinner ? 'bg-tertiary-fixed/10' : isDisq ? 'bg-surface-container-low/30' : ''
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {quote.rank ? (
                      <span className="w-6 h-6 rounded-full bg-primary text-on-primary font-mono text-xs font-bold flex items-center justify-center">
                        #{quote.rank}
                      </span>
                    ) : null}
                    <h4 className="font-semibold text-on-surface text-sm">
                      {quote.supplier_name || 'Supplier'}
                    </h4>
                  </div>
                  <div>
                    {isWinner ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-tertiary-fixed text-on-tertiary-fixed">
                        Recommended
                      </span>
                    ) : isDisq ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-error-container/20 text-error">
                        Disqualified
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs text-secondary pt-1">
                  <div>
                    <span>Price: </span>
                    <strong className="text-on-surface font-mono">
                      {quote.total_amount !== null && quote.total_amount !== undefined ? `${quote.currency} ${Number(quote.total_amount).toLocaleString()}` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span>Delivery: </span>
                    <strong className="text-on-surface">{quote.delivery_days ? `${quote.delivery_days}d` : '—'}</strong>
                  </div>
                  <div>
                    <span>Score: </span>
                    <strong className="text-primary font-mono">
                      {quote.weighted_score !== null ? `${quote.weighted_score.toFixed(1)}/100` : '—'}
                    </strong>
                  </div>
                  <div>
                    <span>Compliance: </span>
                    <strong className="text-on-surface">{quote.overall_status}</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. Inspection Drawer / Detail Tabs for Selected Quotation */}
      {selectedRanking && selectedQuoteData && (() => {
        const activePo = existingPoByQuotationId[selectedRanking.quotation_id] || null;
        const poState = getPoEligibilityDisplayState(selectedRanking, activePo);

        return (
        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-outline-variant/20">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-secondary">
                Detailed Quotation Inspection
              </span>
              <h3 className="text-base font-semibold text-on-surface">
                {selectedRanking.supplier_name || 'Selected Supplier'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {onRequestGeneratePo && (
                <button
                  type="button"
                  onClick={() => onRequestGeneratePo(selectedRanking)}
                  disabled={!poState.canGenerate || isGeneratingPo}
                  title={poState.reason || 'Generate Purchase Order from this quotation'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span>
                    {activePo
                      ? `PO Generated: ${activePo.po_number}`
                      : 'Generate Purchase Order'}
                  </span>
                </button>
              )}

              {/* Sub-Tabs: Technical vs Commercial */}
              <div className="flex items-center gap-1.5 p-1 bg-surface-container-low rounded-xl">
                <button
                  type="button"
                  onClick={() => setDetailTab('technical')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    detailTab === 'technical'
                      ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  Technical Compliance
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('commercial')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    detailTab === 'commercial'
                      ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  Commercial Scoring
                </button>
              </div>
            </div>
          </div>

          {onRequestGeneratePo && !poState.canGenerate && poState.reason && (
            <div className="px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/20 text-[11px] text-secondary flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>PO generation unavailable: {poState.reason}</span>
            </div>
          )}

          {/* Active Detail View */}
          {detailTab === 'technical' ? (
            <TechnicalComplianceDetails
              compliance={technicalData}
              supplierName={selectedRanking.supplier_name}
            />
          ) : (
            <CommercialEvaluationDetails
              commercial={commercialData}
              supplierName={selectedRanking.supplier_name}
            />
          )}
        </div>
        );
      })()}
    </div>
  );
};
