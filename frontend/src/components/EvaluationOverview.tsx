import React from 'react';
import {
  Sparkles,
  Calculator,
  RefreshCw,
  CheckCircle2,
  XCircle,
  FileSpreadsheet,
  AlertTriangle,
  Clock,
  UploadCloud,
} from 'lucide-react';
import { PurchaseRequest } from '../types/procurement';

interface EvaluationOverviewProps {
  purchaseRequest: PurchaseRequest | null;
  totalQuotations: number;
  eligibleQuotations: number;
  disqualifiedQuotations: number;
  comparisonStatus: string | null;
  evaluatedAt: string | null;
  isEvaluating: boolean;
  isExplaining: boolean;
  hasEvaluation: boolean;
  hasAiExplanation: boolean;
  onEvaluate: () => void;
  onGenerateExplanation: () => void;
  onOpenUploadModal?: () => void;
}

export const EvaluationOverview: React.FC<EvaluationOverviewProps> = ({
  purchaseRequest,
  totalQuotations,
  eligibleQuotations,
  disqualifiedQuotations,
  comparisonStatus,
  evaluatedAt,
  isEvaluating,
  isExplaining,
  hasEvaluation,
  hasAiExplanation,
  onEvaluate,
  onGenerateExplanation,
  onOpenUploadModal,
}) => {
  const getStatusBadge = () => {
    if (!hasEvaluation || !comparisonStatus) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-surface-container text-secondary">
          <Clock className="w-3.5 h-3.5" />
          <span>Not Evaluated</span>
        </span>
      );
    }
    if (comparisonStatus === 'single_bid') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/20">
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>Single Bid (No Competition)</span>
        </span>
      );
    }
    if (comparisonStatus === 'no_eligible_quotations') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-error-container/40 text-error border border-error-container">
          <XCircle className="w-3.5 h-3.5" />
          <span>All Disqualified</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>Competitive Evaluation</span>
      </span>
    );
  };

  const formattedDate = evaluatedAt
    ? new Date(evaluatedAt).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-5 shadow-xs mb-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        {/* Left: PR Title & Info */}
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-lg font-semibold text-on-surface tracking-tight">
              {purchaseRequest?.title || 'Purchase Request Evaluation'}
            </h2>
            {getStatusBadge()}
          </div>
          <p className="text-xs text-secondary flex items-center gap-2 flex-wrap">
            <span>Ref: <span className="font-mono text-on-surface">{purchaseRequest?.id ? `#${purchaseRequest.id.slice(0, 8)}` : 'N/A'}</span></span>
            <span>•</span>
            <span>Category: <span className="text-on-surface font-medium">{purchaseRequest?.category || 'General'}</span></span>
            <span>•</span>
            <span>Quantity: <span className="text-on-surface font-medium">{purchaseRequest?.quantity || 1} {purchaseRequest?.unit || 'units'}</span></span>
            {purchaseRequest?.budget !== undefined && purchaseRequest?.budget > 0 && (
              <>
                <span>•</span>
                <span>Budget: <span className="font-mono font-medium text-on-surface">${purchaseRequest.budget.toLocaleString()}</span></span>
              </>
            )}
            {formattedDate && (
              <>
                <span>•</span>
                <span>Evaluated: <span className="text-on-surface">{formattedDate}</span></span>
              </>
            )}
          </p>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2.5 flex-wrap self-start lg:self-center">
          {onOpenUploadModal && (
            <button
              type="button"
              onClick={onOpenUploadModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-on-surface text-xs font-medium hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              <UploadCloud className="w-3.5 h-3.5 text-secondary" />
              <span>Upload Quotation</span>
            </button>
          )}

          {/* Evaluate Action */}
          <button
            type="button"
            onClick={onEvaluate}
            disabled={isEvaluating || totalQuotations === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
          >
            {isEvaluating ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Calculator className="w-3.5 h-3.5" />
            )}
            <span>{hasEvaluation ? 'Re-evaluate Quotations' : 'Evaluate Quotations'}</span>
          </button>

          {/* AI Explanation Action */}
          <button
            type="button"
            onClick={onGenerateExplanation}
            disabled={isExplaining || !hasEvaluation}
            title={!hasEvaluation ? 'Run quotation evaluation first' : undefined}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed text-xs font-semibold hover:bg-tertiary-fixed-dim transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
          >
            {isExplaining ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{hasAiExplanation ? 'Regenerate AI Insights' : 'Generate AI Insights'}</span>
          </button>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-4 border-t border-outline-variant/20">
        <div className="bg-surface-container-low rounded-xl p-2.5 text-center">
          <p className="text-[11px] text-secondary font-medium uppercase tracking-wider">Total Received</p>
          <p className="text-base font-semibold text-on-surface mt-0.5">{totalQuotations}</p>
        </div>

        <div className="bg-surface-container-low rounded-xl p-2.5 text-center">
          <p className="text-[11px] text-secondary font-medium uppercase tracking-wider">Eligible</p>
          <p className="text-base font-semibold text-emerald-600 mt-0.5">{eligibleQuotations}</p>
        </div>

        <div className="bg-surface-container-low rounded-xl p-2.5 text-center">
          <p className="text-[11px] text-secondary font-medium uppercase tracking-wider">Disqualified</p>
          <p className={`text-base font-semibold mt-0.5 ${disqualifiedQuotations > 0 ? 'text-error' : 'text-secondary'}`}>
            {disqualifiedQuotations}
          </p>
        </div>

        <div className="bg-surface-container-low rounded-xl p-2.5 text-center">
          <p className="text-[11px] text-secondary font-medium uppercase tracking-wider">Status</p>
          <p className="text-xs font-medium text-on-surface mt-1 truncate">
            {!hasEvaluation ? 'Pending Eval' : comparisonStatus === 'single_bid' ? 'Single Bid' : comparisonStatus === 'no_eligible_quotations' ? 'No Eligible' : 'Competitive'}
          </p>
        </div>
      </div>
    </div>
  );
};
