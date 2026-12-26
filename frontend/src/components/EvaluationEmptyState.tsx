import React from 'react';
import {
  FileSpreadsheet,
  Calculator,
  UploadCloud,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';

interface EvaluationEmptyStateProps {
  totalQuotations: number;
  isEvaluating: boolean;
  onEvaluate: () => void;
  onOpenUploadModal?: () => void;
  onNavigatePrs: () => void;
}

export const EvaluationEmptyState: React.FC<EvaluationEmptyStateProps> = ({
  totalQuotations,
  isEvaluating,
  onEvaluate,
  onOpenUploadModal,
  onNavigatePrs,
}) => {
  if (totalQuotations > 0) {
    return (
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center max-w-2xl mx-auto shadow-xs space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-primary-fixed/40 text-primary flex items-center justify-center mx-auto">
          <Calculator className="w-7 h-7" />
        </div>
        <div>
          <h3 className="text-lg font-semibold text-on-surface">Quotations Ready for Evaluation</h3>
          <p className="text-xs text-secondary mt-1.5 max-w-md mx-auto leading-relaxed">
            {totalQuotations} supplier quotation{totalQuotations === 1 ? ' is' : 's are'} received for this purchase request.
            Run the deterministic evaluation engine to assess technical compliance, calculate commercial scores, and generate supplier rankings.
          </p>
        </div>

        <div className="pt-2 flex flex-wrap gap-3 justify-center">
          <button
            type="button"
            onClick={onEvaluate}
            disabled={isEvaluating}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-all cursor-pointer shadow-xs disabled:opacity-50"
          >
            {isEvaluating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Calculator className="w-4 h-4" />
            )}
            <span>{isEvaluating ? 'Evaluating Quotations...' : 'Evaluate Quotations Now'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center max-w-2xl mx-auto shadow-xs space-y-4">
      <div className="w-14 h-14 rounded-2xl bg-surface-container text-secondary flex items-center justify-center mx-auto">
        <FileSpreadsheet className="w-7 h-7" />
      </div>
      <div>
        <h3 className="text-lg font-semibold text-on-surface">No Quotations Received Yet</h3>
        <p className="text-xs text-secondary mt-1.5 max-w-md mx-auto leading-relaxed">
          Upload supplier quotations (.pdf or .xlsx) to enable automated AI document extraction, technical specification matching, and multi-vendor comparison.
        </p>
      </div>

      <div className="pt-2 flex flex-wrap gap-3 justify-center">
        {onOpenUploadModal && (
          <button
            type="button"
            onClick={onOpenUploadModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Upload Quotation</span>
          </button>
        )}
        <button
          type="button"
          onClick={onNavigatePrs}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-surface-container border border-outline-variant/40 text-on-surface text-xs font-semibold rounded-lg hover:bg-surface-container-high transition-colors cursor-pointer"
        >
          <span>View Purchase Requests</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
