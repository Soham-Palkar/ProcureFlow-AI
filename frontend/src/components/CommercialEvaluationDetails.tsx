import React from 'react';
import {
  Banknote,
  Truck,
  Shield,
  CreditCard,
  AlertTriangle,
  Info,
  CheckCircle2,
} from 'lucide-react';
import { CommercialEvaluationData } from '../types/procurement';

interface CommercialEvaluationDetailsProps {
  commercial: CommercialEvaluationData | null;
  supplierName?: string;
}

export const CommercialEvaluationDetails: React.FC<CommercialEvaluationDetailsProps> = ({
  commercial,
  supplierName,
}) => {
  if (!commercial) {
    return (
      <div className="p-8 text-center text-secondary text-xs">
        No commercial evaluation recorded for this quotation.
      </div>
    );
  }

  const { criteria, effective_weights, common_excluded_criteria, weighted_score, status } = commercial;

  const CRITERIA_CONFIG = [
    {
      key: 'price',
      label: 'Price Competitiveness',
      icon: Banknote,
      color: 'text-emerald-600',
      bg: 'bg-emerald-500/10',
    },
    {
      key: 'delivery',
      label: 'Delivery Lead Time',
      icon: Truck,
      color: 'text-blue-600',
      bg: 'bg-blue-500/10',
    },
    {
      key: 'warranty',
      label: 'Warranty Coverage',
      icon: Shield,
      color: 'text-purple-600',
      bg: 'bg-purple-500/10',
    },
    {
      key: 'payment_terms',
      label: 'Payment Terms',
      icon: CreditCard,
      color: 'text-amber-600',
      bg: 'bg-amber-500/10',
    },
  ];

  return (
    <div className="space-y-4 text-xs">
      {/* Excluded criteria warnings */}
      {common_excluded_criteria && Object.keys(common_excluded_criteria).length > 0 && (
        <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-amber-800 text-xs">
          <div className="flex items-center gap-1.5 font-semibold mb-1">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span>Common Excluded Criteria & Weight Renormalization</span>
          </div>
          <p className="text-[11px] text-amber-700">
            To ensure strictly fair comparison across all quotations, criteria with missing or incomparable data across eligible bids were excluded from the comparison.
            The remaining active criteria were renormalized to sum to 100%.
          </p>
          <ul className="list-disc list-inside mt-1.5 space-y-0.5 text-[11px]">
            {Object.entries(common_excluded_criteria).map(([crit, reason]) => (
              <li key={crit}>
                <strong className="capitalize">{crit.replace('_', ' ')}:</strong> {reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 4 Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {CRITERIA_CONFIG.map(({ key, label, icon: Icon, color, bg }) => {
          const crit = criteria?.[key];
          const isIncluded = crit?.included;
          const score = crit?.score;
          const effWeight = effective_weights?.[key] ?? 0;

          return (
            <div
              key={key}
              className={`p-3.5 rounded-xl border transition-colors ${
                isIncluded
                  ? 'bg-surface-container-lowest border-outline-variant/30'
                  : 'bg-surface-container-low/50 border-outline-variant/20 opacity-80'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className={`w-7 h-7 rounded-lg ${bg} ${color} flex items-center justify-center`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-on-surface">{label}</h4>
                    <span className="text-[10px] text-secondary">
                      Effective Weight: <strong className="text-on-surface">{effWeight}%</strong>
                    </span>
                  </div>
                </div>

                <div className="text-right">
                  {isIncluded && score !== null && score !== undefined ? (
                    <span className="font-mono text-sm font-bold text-on-surface">
                      {score.toFixed(1)}/100
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-surface-container text-secondary">
                      Excluded
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1 pt-1.5 border-t border-outline-variant/20 text-[11px]">
                <div className="flex justify-between text-secondary">
                  <span>Raw Value:</span>
                  <span className="font-mono text-on-surface font-medium">
                    {crit?.raw_value !== null && crit?.raw_value !== undefined ? String(crit.raw_value) : '—'}
                  </span>
                </div>

                {crit?.normalized_value && (
                  <div className="flex justify-between text-secondary">
                    <span>Normalized:</span>
                    <span className="font-mono text-on-surface">{String(crit.normalized_value)}</span>
                  </div>
                )}

                <p className="text-[10px] text-secondary mt-1 italic">
                  {crit?.reason || 'Evaluation policy applied.'}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Weighted Score Summary */}
      <div className="p-3 bg-surface-container-low rounded-xl border border-outline-variant/20 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-secondary">
          <Info className="w-4 h-4 text-primary" />
          <span>
            {status === 'single_bid'
              ? 'Single Bid: Comparative weighted scoring not applicable without competing bids.'
              : status === 'ineligible'
              ? 'Quotation is technically disqualified; excluded from weighted ranking.'
              : 'Deterministic formula: Weighted Score = Sum(Criterion Score × Effective Weight / 100)'}
          </span>
        </div>
        {weighted_score !== null && weighted_score !== undefined && (
          <div className="flex items-center gap-1.5">
            <span className="text-secondary font-medium">Weighted Score:</span>
            <span className="font-mono text-sm font-bold text-primary">
              {weighted_score.toFixed(2)} / 100
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
