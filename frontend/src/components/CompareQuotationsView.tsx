import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronRight,
  FileSpreadsheet,
  FileDown,
  SlidersHorizontal,
  RefreshCw,
  AlertCircle,
  X,
  Check,
  RotateCcw,
  ShoppingBag,
  Loader2,
} from 'lucide-react';
import {
  AppView,
  QuotationEvaluation,
  PurchaseRequest,
  Supplier,
  EvaluationResultResponse,
  EvaluationExplanationResponse,
  BackendQuotation,
  QuotationRankingItem,
  BackendPurchaseOrderResponse,
} from '../types/procurement';
import {
  evaluateQuotationsApi,
  generateEvaluationExplanationApi,
  generatePurchaseOrderApi,
  getQuotationsApi,
  listPurchaseOrdersApi,
} from '../lib/api-client';
import {
  buildScoringWeightsPayload,
  extractCachedAiExplanation,
  formatEvaluationApiError,
  reconstructEvaluationFromQuotations,
} from '../lib/evaluation-helpers';
import { EvaluationOverview } from './EvaluationOverview';
import { ActivePurchaseOrderSummary, QuotationRankingTable } from './QuotationRankingTable';
import { AIProcurementInsights } from './AIProcurementInsights';
import { EvaluationEmptyState } from './EvaluationEmptyState';

export interface POGenerationConfirmModalProps {
  open: boolean;
  quotationItem: QuotationRankingItem | null;
  purchaseRequestTitle?: string;
  notes: string;
  isGenerating: boolean;
  error: string | null;
  onChangeNotes: (val: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}

export const POGenerationConfirmModal: React.FC<POGenerationConfirmModalProps> = ({
  open,
  quotationItem,
  purchaseRequestTitle,
  notes,
  isGenerating,
  error,
  onChangeNotes,
  onClose,
  onConfirm,
}) => {
  if (!open || !quotationItem) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Confirm Purchase Order Generation"
    >
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xl max-w-md w-full p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-outline-variant/20 pb-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-primary" />
            <h3 className="text-base font-semibold text-on-surface">
              Generate Purchase Order
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isGenerating}
            className="text-secondary hover:text-on-surface p-1 rounded-lg disabled:opacity-50"
            aria-label="Close PO confirmation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-secondary leading-relaxed">
          Confirm creating a server-validated Purchase Order from the selected quotation. The PO
          will be created with <strong className="text-on-surface">Pending Approval</strong> status
          and will not notify the supplier until approved.
        </p>

        {error && (
          <div
            role="alert"
            className="p-3 bg-error-container/20 border border-error-container/50 rounded-xl text-xs text-error flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="bg-surface-container-low rounded-xl p-3.5 text-xs space-y-2 border border-outline-variant/20">
          {purchaseRequestTitle && (
            <div className="flex justify-between gap-2">
              <span className="text-secondary">Purchase Request:</span>
              <span className="font-medium text-on-surface text-right">{purchaseRequestTitle}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span className="text-secondary">Supplier:</span>
            <span className="font-semibold text-on-surface">
              {quotationItem.supplier_name || quotationItem.supplier_id}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-secondary">Authoritative Total:</span>
            <span className="font-mono font-bold text-primary">
              {quotationItem.currency}{' '}
              {quotationItem.total_amount !== null
                ? Number(quotationItem.total_amount).toLocaleString(undefined, {
                    minimumFractionDigits: 2,
                  })
                : 'N/A'}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-secondary">Delivery Lead Time:</span>
            <span className="font-medium text-on-surface">
              {quotationItem.delivery_days !== null ? `${quotationItem.delivery_days} days` : '—'}
            </span>
          </div>
        </div>

        <div className="text-xs">
          <label
            htmlFor="po-generation-notes"
            className="block font-semibold text-on-surface mb-1"
          >
            PO Notes (Optional)
          </label>
          <textarea
            id="po-generation-notes"
            rows={2}
            value={notes}
            onChange={(e) => onChangeNotes(e.target.value)}
            disabled={isGenerating}
            placeholder="Delivery instructions or award justification..."
            className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-outline-variant/20">
          <button
            type="button"
            onClick={onClose}
            disabled={isGenerating}
            className="px-3.5 py-2 text-xs font-medium text-secondary hover:text-on-surface rounded-lg cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isGenerating}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-primary text-on-primary rounded-lg hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-50"
          >
            {isGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShoppingBag className="w-3.5 h-3.5" />
            )}
            <span>{isGenerating ? 'Generating PO...' : 'Confirm & Generate PO'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export interface CompareQuotationsViewProps {
  evaluations?: QuotationEvaluation[];
  selectedPrId: string;
  onSelectPrId: (prId: string) => void;
  onNavigate: (view: AppView, targetId?: string) => void;
  onRouteToApproval: (prId: string, vendorId: string) => void;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onOpenUploadModal?: () => void;
  purchaseRequests?: PurchaseRequest[];
  suppliers?: Supplier[];
  refreshKey?: number;
  onPoGenerated?: (po: BackendPurchaseOrderResponse) => void;
}

export const CompareQuotationsView: React.FC<CompareQuotationsViewProps> = ({
  selectedPrId,
  onSelectPrId,
  onNavigate,
  onRouteToApproval,
  loading: parentLoading = false,
  error: parentError = null,
  onRefresh,
  onOpenUploadModal,
  purchaseRequests = [],
  suppliers = [],
  refreshKey = 0,
  onPoGenerated,
}) => {
  // State
  const [backendQuotes, setBackendQuotes] = useState<BackendQuotation[]>([]);
  const [evaluationResult, setEvaluationResult] = useState<EvaluationResultResponse | null>(null);
  const [aiExplanation, setAiExplanation] = useState<EvaluationExplanationResponse | null>(null);
  const [selectedQuotationId, setSelectedQuotationId] = useState<string | null>(null);
  const [isLoadingQuotes, setIsLoadingQuotes] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [isGeneratingExplanation, setIsGeneratingExplanation] = useState(false);
  const [explanationError, setExplanationError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // PO generation state (Phase 6.3.1)
  const [activePoByQuotation, setActivePoByQuotation] = useState<
    Record<string, ActivePurchaseOrderSummary>
  >({});
  const [poConfirmItem, setPoConfirmItem] = useState<QuotationRankingItem | null>(null);
  const [poNotes, setPoNotes] = useState('');
  const [isGeneratingPo, setIsGeneratingPo] = useState(false);
  const [poError, setPoError] = useState<string | null>(null);

  // Weights configuration modal
  const [weightsModalOpen, setWeightsModalOpen] = useState(false);
  const [weights, setWeights] = useState({
    price: 40,
    delivery: 30,
    warranty: 15,
    payment_terms: 15,
  });

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Map supplier ID -> supplier name for UI display
  const supplierNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    suppliers.forEach((s) => {
      if (s.id) map[s.id] = s.name;
    });
    return map;
  }, [suppliers]);

  // Find active purchase request object
  const currentPr = useMemo(() => {
    return purchaseRequests.find((pr) => pr.id === selectedPrId) || null;
  }, [purchaseRequests, selectedPrId]);

  // Enrich evaluation rankings with supplier names from org suppliers list
  const enrichEvaluationResult = useCallback(
    (result: EvaluationResultResponse): EvaluationResultResponse => {
      return {
        ...result,
        rankings: result.rankings.map((r) => ({
          ...r,
          supplier_name:
            r.supplier_name ||
            supplierNameMap[r.supplier_id] ||
            `Supplier (${r.supplier_id.slice(0, 8)})`,
        })),
      };
    },
    [supplierNameMap]
  );

  // Re-enrich if suppliers load after evaluationResult
  const displayEvaluationResult = useMemo(() => {
    if (!evaluationResult) return null;
    return enrichEvaluationResult(evaluationResult);
  }, [evaluationResult, enrichEvaluationResult]);

  // Load quotes and check for existing persisted evaluation data
  const loadPrData = useCallback(
    async (prId: string) => {
      if (!prId) return;
      setIsLoadingQuotes(true);
      setQuoteError(null);
      setEvalError(null);
      setExplanationError(null);

      try {
        const [quotes, pos] = await Promise.all([
          getQuotationsApi(prId),
          listPurchaseOrdersApi().catch(() => []),
        ]);
        setBackendQuotes(quotes);

        const poMap: Record<string, ActivePurchaseOrderSummary> = {};
        if (Array.isArray(pos)) {
          pos.forEach((po) => {
            if (po.quotation_id && po.status !== 'Cancelled') {
              poMap[po.quotation_id] = {
                id: po.id,
                po_number: po.po_number,
                approval_status: po.approval_status || 'approved',
              };
            }
          });
        }
        setActivePoByQuotation(poMap);

        const foundExplanation = extractCachedAiExplanation(quotes);
        setAiExplanation(foundExplanation);

        const reconstructed = reconstructEvaluationFromQuotations(
          prId,
          quotes,
          supplierNameMap
        );
        setEvaluationResult(reconstructed);
        setSelectedQuotationId(
          reconstructed?.recommended_quotation_id ||
            reconstructed?.rankings[0]?.quotation_id ||
            null
        );
      } catch (err: any) {
        console.error('Failed to load PR quotations:', err);
        setQuoteError(
          formatEvaluationApiError(err, 'Failed to load quotations for this purchase request.')
        );
      } finally {
        setIsLoadingQuotes(false);
      }
    },
    [supplierNameMap]
  );

  // Auto-select first PR if none selected
  useEffect(() => {
    if (!selectedPrId && purchaseRequests.length > 0) {
      onSelectPrId(purchaseRequests[0].id);
    }
  }, [selectedPrId, purchaseRequests, onSelectPrId]);

  // Fetch when selectedPrId or refreshKey changes
  useEffect(() => {
    if (selectedPrId) {
      loadPrData(selectedPrId);
    }
  }, [selectedPrId, refreshKey, loadPrData]);

  // Handle deterministic evaluation
  const handleEvaluate = async () => {
    if (!selectedPrId) return;

    setIsEvaluating(true);
    setEvalError(null);

    try {
      const weightPayload = buildScoringWeightsPayload(weights);

      const result = await evaluateQuotationsApi(selectedPrId, weightPayload);
      setEvaluationResult(result);
      setSelectedQuotationId(
        result.recommended_quotation_id || result.rankings[0]?.quotation_id || null
      );

      // Re-fetch quotes to ensure synchrony
      const refreshedQuotes = await getQuotationsApi(selectedPrId);
      setBackendQuotes(refreshedQuotes);

      // Preserve cached AI explanation only if still present after evaluation
      setAiExplanation(extractCachedAiExplanation(refreshedQuotes));
      setExplanationError(null);

      showToast('Quotations evaluated and ranked deterministically.');
    } catch (err: any) {
      console.error('Quotation evaluation error:', err);
      setEvalError(
        formatEvaluationApiError(
          err,
          'Failed to evaluate quotations. Please verify supplier quotations are uploaded.'
        )
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  // Handle Gemini explanation generation
  const handleGenerateExplanation = async () => {
    if (!selectedPrId) return;

    setIsGeneratingExplanation(true);
    setExplanationError(null);

    try {
      const explanation = await generateEvaluationExplanationApi(selectedPrId);
      setAiExplanation(explanation);
      showToast('AI procurement evaluation explanation generated by Gemini.');
    } catch (err: any) {
      console.error('Explanation generation error:', err);
      setExplanationError(
        formatEvaluationApiError(
          err,
          'Failed to generate AI explanation. Deterministic evaluation results remain valid.'
        )
      );
    } finally {
      setIsGeneratingExplanation(false);
    }
  };

  // Handle server-side PO generation
  const handleConfirmGeneratePo = async () => {
    if (!poConfirmItem || isGeneratingPo) return;
    setIsGeneratingPo(true);
    setPoError(null);

    try {
      const createdPo = await generatePurchaseOrderApi(
        poConfirmItem.quotation_id,
        poNotes
      );
      setActivePoByQuotation((prev) => ({
        ...prev,
        [poConfirmItem.quotation_id]: {
          id: createdPo.id,
          po_number: createdPo.po_number,
          approval_status: createdPo.approval_status,
        },
      }));
      setPoConfirmItem(null);
      setPoNotes('');
      showToast(`${createdPo.po_number} generated (Pending Approval).`);
      if (onPoGenerated) {
        onPoGenerated(createdPo);
      }
    } catch (err: any) {
      setPoError(
        formatEvaluationApiError(err, 'Failed to generate Purchase Order from quotation.')
      );
    } finally {
      setIsGeneratingPo(false);
    }
  };

  // Determine current comparison status
  const currentComparisonStatus = useMemo(() => {
    if (!displayEvaluationResult) return 'not_evaluated';
    return displayEvaluationResult.comparison_status;
  }, [displayEvaluationResult]);

  // Export Matrix CSV
  const handleExportCsv = () => {
    if (!displayEvaluationResult || displayEvaluationResult.rankings.length === 0) return;

    const headers = [
      'Rank',
      'Supplier',
      'Score',
      'Status',
      'Price',
      'Delivery',
      'Eligibility',
      'Recommended',
    ];
    const rows = displayEvaluationResult.rankings.map((r) => [
      r.rank !== null ? `#${r.rank}` : 'Unranked',
      r.supplier_name || r.supplier_id,
      r.weighted_score !== null ? `${r.weighted_score.toFixed(1)}/100` : 'N/A',
      r.overall_status,
      r.total_amount !== null ? `$${Number(r.total_amount).toLocaleString()} ${r.currency}` : 'N/A',
      r.delivery_days !== null ? `${r.delivery_days} days` : 'N/A',
      r.is_eligible_for_ranking ? 'Eligible' : 'Disqualified',
      r.is_recommended ? 'YES' : 'NO',
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quotation_evaluation_${selectedPrId.slice(0, 8)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported quotation evaluation matrix CSV.');
  };

  // Download Summary Text
  const handleDownloadReport = () => {
    if (!displayEvaluationResult) return;

    const lines = [
      `============================================================`,
      `PROCUREFLOW AI — QUOTATION EVALUATION REPORT`,
      `============================================================`,
      `Purchase Request ID: ${selectedPrId}`,
      `Item: ${currentPr?.title || 'Materials Procurement'}`,
      `Budget: $${(currentPr?.budget || 0).toLocaleString()}`,
      `Evaluation Timestamp: ${displayEvaluationResult.evaluated_at}`,
      `Comparison Status: ${displayEvaluationResult.comparison_status}`,
      `Total Quotations: ${displayEvaluationResult.total_quotations}`,
      `Eligible: ${displayEvaluationResult.eligible_quotations} | Disqualified: ${displayEvaluationResult.disqualified_quotations}`,
      `Recommended Quotation: ${displayEvaluationResult.recommended_quotation_id || 'None'}`,
      ``,
      `COMMON EFFECTIVE WEIGHTS:`,
      ...Object.entries(displayEvaluationResult.common_effective_weights).map(
        ([c, w]) => `  - ${c}: ${Number(w).toFixed(1)}%`
      ),
      ``,
      `RANKINGS:`,
      ...displayEvaluationResult.rankings.map(
        (r) =>
          `  ${r.rank !== null ? `#${r.rank}` : '[X]'} ${r.supplier_name || r.supplier_id} | Score: ${
            r.weighted_score !== null ? r.weighted_score.toFixed(1) : 'N/A'
          } | Status: ${r.overall_status} | $${
            r.total_amount !== null ? Number(r.total_amount).toLocaleString() : 0
          } ${r.currency}`
      ),
    ];

    if (aiExplanation) {
      lines.push(
        ``,
        `AI EXECUTIVE SUMMARY (${aiExplanation.model || 'Gemini'}):`,
        aiExplanation.executive_summary,
        ``,
        `AI COMPARISON INSIGHTS:`,
        ...aiExplanation.comparison_insights.map((ins) => `  - ${ins}`)
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `evaluation_report_${selectedPrId.slice(0, 8)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Downloaded evaluation summary report.');
  };

  // Loading state
  if (parentLoading || (isLoadingQuotes && backendQuotes.length === 0)) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Quotation Comparison & Evaluation
          </h1>
          <p className="text-[14px] text-secondary">
            Deterministic technical compliance matching, weighted scoring, and Gemini-powered insights.
          </p>
        </div>
        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-16 text-center max-w-2xl mx-auto shadow-xs flex flex-col items-center justify-center space-y-3">
          <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-semibold text-on-surface">Loading Quotations...</p>
          <p className="text-xs text-secondary">
            Fetching purchase request quotations and evaluation records from the database
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-full space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-inverse-surface text-inverse-on-surface text-xs font-semibold px-4 py-2.5 rounded-xl shadow-lg border border-outline-variant/20 flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="w-4 h-4 text-primary-container" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Breadcrumb and PR Selector Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-[12px] text-secondary">
          <button
            type="button"
            onClick={() => onNavigate('purchase-requests')}
            className="hover:text-on-surface transition-colors cursor-pointer"
          >
            Purchase Requests
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-outline" />
          {purchaseRequests.length > 0 ? (
            <select
              aria-label="Switch Purchase Request Evaluation"
              value={selectedPrId}
              onChange={(e) => onSelectPrId(e.target.value)}
              className="bg-surface-container border border-outline-variant/40 rounded-lg px-2.5 py-1 text-xs font-medium text-on-surface focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer max-w-[260px] truncate"
            >
              {purchaseRequests.map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.id.slice(0, 10)} — {pr.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-medium text-on-surface">{selectedPrId || 'No PR Selected'}</span>
          )}
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center gap-2">
          {displayEvaluationResult && (
            <>
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium transition-colors cursor-pointer"
                title="Export evaluation matrix as CSV"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-primary" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadReport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium transition-colors cursor-pointer"
                title="Download full evaluation summary report"
              >
                <FileDown className="w-3.5 h-3.5 text-secondary" />
                <span className="hidden sm:inline">Download Report</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setWeightsModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium transition-colors cursor-pointer"
            title="Configure commercial criteria weights"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-secondary" />
            <span className="hidden sm:inline">Weights</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (onRefresh) onRefresh();
              if (selectedPrId) loadPrData(selectedPrId);
            }}
            disabled={isLoadingQuotes}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            title="Refresh quotation data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoadingQuotes ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {/* Page Title & Context Header */}
      <div>
        <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
          Quotation Comparison & Evaluation
        </h1>
        <p className="text-[14px] text-secondary">
          {currentPr
            ? `Evaluating supplier bids for ${currentPr.title} (${currentPr.quantity} ${currentPr.unit} · Budget: $${currentPr.budget.toLocaleString()})`
            : 'AI-driven technical specification matching, multi-bid scoring, and risk assessment.'}
        </p>
      </div>

      {/* Top Error Alert if any */}
      {(parentError || quoteError || evalError) && (
        <div
          role="alert"
          className="p-4 bg-error-container/20 border border-error-container/50 rounded-xl text-xs text-error flex items-start gap-3"
        >
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="flex-1 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold">Evaluation Notice:</span>{' '}
              {evalError || quoteError || parentError}
            </div>
            {quoteError && selectedPrId && (
              <button
                type="button"
                onClick={() => loadPrData(selectedPrId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-error text-on-error text-[11px] font-semibold hover:opacity-90 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setEvalError(null);
              setQuoteError(null);
            }}
            className="text-error/70 hover:text-error"
            aria-label="Dismiss alert"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Evaluation Overview Header Component */}
      <EvaluationOverview
        purchaseRequest={currentPr}
        totalQuotations={backendQuotes.length}
        eligibleQuotations={displayEvaluationResult?.eligible_quotations ?? 0}
        disqualifiedQuotations={displayEvaluationResult?.disqualified_quotations ?? 0}
        comparisonStatus={currentComparisonStatus}
        evaluatedAt={displayEvaluationResult?.evaluated_at ?? null}
        isEvaluating={isEvaluating}
        isExplaining={isGeneratingExplanation}
        hasEvaluation={Boolean(displayEvaluationResult)}
        hasAiExplanation={Boolean(aiExplanation)}
        onEvaluate={handleEvaluate}
        onGenerateExplanation={handleGenerateExplanation}
        onOpenUploadModal={onOpenUploadModal}
      />

      {/* Main Content Area */}
      {!displayEvaluationResult ? (
        <EvaluationEmptyState
          totalQuotations={backendQuotes.length}
          isEvaluating={isEvaluating}
          onEvaluate={handleEvaluate}
          onOpenUploadModal={onOpenUploadModal}
          onNavigatePrs={() => onNavigate('purchase-requests')}
        />
      ) : (
        <div className="space-y-8">
          {/* Rankings Table & Supplier Comparison */}
          <section aria-labelledby="rankings-heading">
            <h2 id="rankings-heading" className="sr-only">
              Quotation Rankings and Compliance
            </h2>
            <QuotationRankingTable
              evaluationResult={displayEvaluationResult}
              selectedQuotationId={selectedQuotationId}
              onSelectQuotationId={setSelectedQuotationId}
              onContinueToApproval={(quotationId) => {
                onRouteToApproval(selectedPrId, quotationId);
              }}
              existingPoByQuotationId={activePoByQuotation}
              isGeneratingPo={isGeneratingPo}
              onRequestGeneratePo={(item) => {
                setPoError(null);
                setPoNotes('');
                setPoConfirmItem(item);
              }}
            />
          </section>

          {/* AI Procurement Insights Panel */}
          <section aria-labelledby="ai-insights-heading">
            <h2 id="ai-insights-heading" className="sr-only">
              AI Procurement Insights
            </h2>
            <AIProcurementInsights
              explanation={aiExplanation}
              loading={isGeneratingExplanation}
              error={explanationError}
              onGenerate={handleGenerateExplanation}
              hasEvaluation={Boolean(displayEvaluationResult)}
            />
          </section>
        </div>
      )}

      {/* PO Generation Confirmation Modal */}
      <POGenerationConfirmModal
        open={Boolean(poConfirmItem)}
        quotationItem={poConfirmItem}
        purchaseRequestTitle={currentPr?.title}
        notes={poNotes}
        isGenerating={isGeneratingPo}
        error={poError}
        onChangeNotes={setPoNotes}
        onClose={() => {
          if (!isGeneratingPo) {
            setPoConfirmItem(null);
            setPoError(null);
          }
        }}
        onConfirm={handleConfirmGeneratePo}
      />

      {/* Weights Configuration Modal */}
      {weightsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xl max-w-md w-full p-6 space-y-5 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-outline-variant/20 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                <h3 className="text-base font-semibold text-on-surface">
                  Commercial Criteria Weights
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setWeightsModalOpen(false)}
                className="text-secondary hover:text-on-surface p-1 rounded-lg"
                aria-label="Close weights modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-secondary leading-relaxed">
              Adjust the weight distribution applied across all eligible quotations. Total weights
              are automatically normalized to 100% by the scoring engine.
            </p>

            <div className="space-y-4">
              {[
                { key: 'price', label: 'Quoted Price', desc: 'Lower price yields higher score' },
                { key: 'delivery', label: 'Delivery Lead Time', desc: 'Faster delivery yields higher score' },
                { key: 'warranty', label: 'Warranty Period', desc: 'Longer warranty coverage yields higher score' },
                { key: 'payment_terms', label: 'Payment Terms', desc: 'Favorable Net credit terms yield higher score' },
              ].map((item) => (
                <div key={item.key} className="space-y-1">
                  <div className="flex justify-between text-xs font-semibold text-on-surface">
                    <span>{item.label}</span>
                    <span className="text-primary font-mono">
                      {weights[item.key as keyof typeof weights]}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={weights[item.key as keyof typeof weights]}
                    onChange={(e) =>
                      setWeights((prev) => ({
                        ...prev,
                        [item.key]: Number(e.target.value),
                      }))
                    }
                    className="w-full h-1.5 bg-surface-container rounded-lg appearance-none cursor-pointer accent-primary"
                  />
                  <p className="text-[11px] text-secondary">{item.desc}</p>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-outline-variant/20">
              <button
                type="button"
                onClick={() =>
                  setWeights({
                    price: 40,
                    delivery: 30,
                    warranty: 15,
                    payment_terms: 15,
                  })
                }
                className="inline-flex items-center gap-1.5 text-xs text-secondary hover:text-on-surface font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset Defaults</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWeightsModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-secondary hover:text-on-surface font-medium rounded-lg hover:bg-surface-container cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWeightsModalOpen(false);
                    handleEvaluate();
                  }}
                  className="px-4 py-1.5 text-xs font-semibold bg-primary text-on-primary rounded-lg hover:bg-primary-container transition-colors cursor-pointer"
                >
                  Save & Re-evaluate
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
