import React from 'react';
import {
  Sparkles,
  Award,
  AlertTriangle,
  CheckCircle2,
  ListChecks,
  Scale,
  ShieldAlert,
  Info,
  RefreshCw,
  Clock,
} from 'lucide-react';
import { EvaluationExplanationResponse } from '../types/procurement';

interface AIProcurementInsightsProps {
  explanation: EvaluationExplanationResponse | null;
  loading: boolean;
  error: string | null;
  onGenerate: () => void;
  hasEvaluation: boolean;
}

export const AIProcurementInsights: React.FC<AIProcurementInsightsProps> = ({
  explanation,
  loading,
  error,
  onGenerate,
  hasEvaluation,
}) => {
  if (loading) {
    return (
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-8 shadow-xs">
        <div className="flex flex-col items-center justify-center space-y-3 py-6">
          <RefreshCw className="w-7 h-7 text-primary animate-spin" />
          <p className="text-sm font-semibold text-on-surface">Generating AI Procurement Insights...</p>
          <p className="text-xs text-secondary max-w-md text-center">
            Gemini is analyzing the deterministic evaluation results, comparing technical requirements, and summarizing commercial trade-offs.
          </p>
        </div>
      </div>
    );
  }

  if (error && !explanation) {
    return (
      <div className="bg-surface-container-lowest rounded-2xl border border-error-container/40 p-6 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-error">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <h3 className="font-semibold text-sm">Failed to Generate AI Insights</h3>
        </div>
        <p className="text-xs text-secondary">{error}</p>
        <button
          type="button"
          onClick={onGenerate}
          disabled={!hasEvaluation}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry AI Insights</span>
        </button>
      </div>
    );
  }

  if (!explanation) {
    return (
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-6 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-tertiary-fixed/30 text-tertiary flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-on-surface">AI Procurement Insights</h3>
            <p className="text-xs text-secondary mt-0.5">
              Generate an executive summary, supplier trade-off analysis, and procurement considerations using Gemini 2.5 Flash.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onGenerate}
          disabled={!hasEvaluation}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-tertiary-fixed text-on-tertiary-fixed text-xs font-semibold rounded-lg hover:bg-tertiary-fixed-dim transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed shadow-xs"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Generate Insights</span>
        </button>
      </div>
    );
  }

  const {
    executive_summary,
    recommended_quotation_explanation,
    comparison_insights,
    technical_findings,
    commercial_tradeoffs,
    risks_and_missing_information,
    procurement_considerations,
    limitations,
    generated_at,
    model,
    comparison_status,
  } = explanation;

  const formattedDate = generated_at
    ? new Date(generated_at).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : null;

  return (
    <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-6 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-outline-variant/20">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-tertiary-fixed/40 text-tertiary flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-on-surface tracking-tight">AI Procurement Insights</h3>
            <p className="text-[11px] text-secondary">
              Objective narrative synthesized strictly from deterministic evaluation data.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-[11px] text-secondary">
            {model && (
              <span className="font-mono px-2 py-0.5 rounded bg-surface-container-low text-on-surface">
                {model}
              </span>
            )}
            {formattedDate && (
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-outline" />
                <span>{formattedDate}</span>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onGenerate}
            disabled={loading}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-secondary hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
            title="Regenerate explanation"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Regenerate</span>
          </button>
        </div>
      </div>

      {/* 1. Executive Summary */}
      <div className="space-y-1.5">
        <h4 className="text-xs font-bold uppercase tracking-wider text-secondary flex items-center gap-1.5">
          <Info className="w-3.5 h-3.5 text-primary" />
          <span>Executive Summary</span>
        </h4>
        <p className="text-xs leading-relaxed text-on-surface bg-surface-container-low/60 rounded-xl p-3.5 border border-outline-variant/20">
          {executive_summary}
        </p>
      </div>

      {/* 2. Recommended Quotation Explanation (Only if winner exists) */}
      {recommended_quotation_explanation && (
        <div className="p-4 rounded-xl bg-tertiary-fixed/15 border border-tertiary-fixed/30 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Award className="w-4 h-4 text-tertiary" />
              <h4 className="text-xs font-bold text-on-surface">
                Recommendation: {recommended_quotation_explanation.supplier_name || 'Top Ranked Supplier'}
              </h4>
            </div>
            {recommended_quotation_explanation.weighted_score !== null &&
              recommended_quotation_explanation.weighted_score !== undefined && (
              <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed">
                Rank #{recommended_quotation_explanation.rank} • Score: {recommended_quotation_explanation.weighted_score.toFixed(1)}/100
              </span>
            )}
          </div>
          <p className="text-xs leading-relaxed text-on-surface">
            {recommended_quotation_explanation.explanation}
          </p>
        </div>
      )}

      {/* Grid of Sections: 3. Insights, 4. Tech, 5. Commercial, 6. Risks, 7. Considerations, 8. Limitations */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {/* 3. Comparison Insights */}
        {comparison_insights && comparison_insights.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <Scale className="w-3.5 h-3.5 text-primary" />
              <span>Supplier Comparison Insights</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {comparison_insights.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 4. Technical Findings */}
        {technical_findings && technical_findings.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Technical Compliance Findings</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {technical_findings.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 5. Commercial Trade-offs */}
        {commercial_tradeoffs && commercial_tradeoffs.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <Scale className="w-3.5 h-3.5 text-amber-600" />
              <span>Commercial Trade-offs</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {commercial_tradeoffs.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 6. Risks & Missing Information */}
        {risks_and_missing_information && risks_and_missing_information.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <ShieldAlert className="w-3.5 h-3.5 text-error" />
              <span>Risks & Missing Information</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {risks_and_missing_information.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 7. Procurement Considerations */}
        {procurement_considerations && procurement_considerations.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <ListChecks className="w-3.5 h-3.5 text-primary" />
              <span>Procurement Manager Considerations</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {procurement_considerations.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 8. Limitations */}
        {limitations && limitations.length > 0 && (
          <div className="p-3.5 rounded-xl bg-surface-container-low/50 border border-outline-variant/20 space-y-2">
            <h4 className="font-semibold text-on-surface flex items-center gap-1.5 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 text-secondary" />
              <span>Evaluation Limitations</span>
            </h4>
            <ul className="list-disc list-inside space-y-1 text-secondary text-[11px] leading-relaxed">
              {limitations.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="pt-2 text-[10px] text-secondary text-right italic">
        Note: AI insights explain deterministic evaluation results and do not replace procurement manager approval.
      </div>
    </div>
  );
};
