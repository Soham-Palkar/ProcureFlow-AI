import React from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  HelpCircle,
  AlertCircle,
  FileText,
} from 'lucide-react';
import { TechnicalComplianceData, TechnicalSpecDetail } from '../types/procurement';

interface TechnicalComplianceDetailsProps {
  compliance: TechnicalComplianceData | null;
  supplierName?: string;
}

export const TechnicalComplianceDetails: React.FC<TechnicalComplianceDetailsProps> = ({
  compliance,
  supplierName,
}) => {
  if (!compliance) {
    return (
      <div className="p-8 text-center text-secondary text-xs">
        No technical compliance evaluation recorded for this quotation.
      </div>
    );
  }

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'compliant':
      case 'matched':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20">
            <CheckCircle2 className="w-3 h-3" />
            <span>Compliant</span>
          </span>
        );
      case 'partially_compliant':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/20">
            <AlertTriangle className="w-3 h-3" />
            <span>Partially Compliant</span>
          </span>
        );
      case 'non_compliant':
      case 'mismatched':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-error-container/40 text-error border border-error-container">
            <XCircle className="w-3 h-3" />
            <span>Mismatched</span>
          </span>
        );
      case 'missing':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-surface-container text-secondary border border-outline-variant/40">
            <AlertCircle className="w-3 h-3" />
            <span>Missing</span>
          </span>
        );
      case 'not_comparable':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-surface-container text-secondary">
            <HelpCircle className="w-3 h-3" />
            <span>Not Comparable</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-surface-container text-secondary">
            {status}
          </span>
        );
    }
  };

  const details: TechnicalSpecDetail[] = compliance.spec_details || [];

  return (
    <div className="space-y-4 text-xs">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-surface-container-low rounded-xl border border-outline-variant/20">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" />
          <span className="font-semibold text-on-surface">
            {supplierName ? `${supplierName} Technical Compliance` : 'Technical Compliance Assessment'}
          </span>
          {getStatusBadge(compliance.overall_status)}
        </div>
        <div className="flex items-center gap-3 text-secondary font-medium">
          <span>Match: <strong className="text-on-surface">{compliance.match_percentage}%</strong></span>
          <span>•</span>
          <span>Matched: <strong className="text-emerald-600">{compliance.matched}</strong>/{compliance.total_specs}</span>
          {compliance.mismatched > 0 && (
            <>
              <span>•</span>
              <span>Mismatched: <strong className="text-error">{compliance.mismatched}</strong></span>
            </>
          )}
          {compliance.missing > 0 && (
            <>
              <span>•</span>
              <span>Missing: <strong className="text-amber-600">{compliance.missing}</strong></span>
            </>
          )}
        </div>
      </div>

      {/* Disqualification Banner if applicable */}
      {compliance.is_disqualified && (
        <div className="p-3 bg-error-container/20 border border-error-container/50 rounded-xl flex items-start gap-2.5 text-error">
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Quotation Disqualified (Technical Gate)</p>
            <ul className="list-disc list-inside mt-1 space-y-0.5 text-[11px]">
              {compliance.disqualification_reasons.map((reason, idx) => (
                <li key={idx}>{reason}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* Warnings */}
      {compliance.warnings && compliance.warnings.length > 0 && (
        <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-xl flex items-start gap-2 text-amber-700 text-[11px]">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <div>
            {compliance.warnings.map((w, idx) => (
              <p key={idx}>{w}</p>
            ))}
          </div>
        </div>
      )}

      {/* Specs Details Table */}
      {details.length > 0 ? (
        <div className="overflow-x-auto rounded-xl border border-outline-variant/30">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low text-secondary text-[11px] font-semibold uppercase tracking-wider border-b border-outline-variant/30">
                <th className="py-2.5 px-3">Specification</th>
                <th className="py-2.5 px-3">Requested Baseline</th>
                <th className="py-2.5 px-3">Quoted Value</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Explanation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/20 bg-surface-container-lowest">
              {details.map((detail, idx) => (
                <tr key={idx} className="hover:bg-surface-container-low/40 transition-colors">
                  <td className="py-2.5 px-3 font-medium text-on-surface whitespace-nowrap">
                    <span className="flex items-center gap-1.5">
                      {detail.is_mandatory && (
                        <span className="px-1 py-0.2 rounded text-[10px] font-bold bg-error-container/30 text-error" title="Mandatory Requirement">
                          MANDATORY
                        </span>
                      )}
                      <span>{detail.specification}</span>
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-secondary">
                    {detail.requested !== null && detail.requested !== undefined ? String(detail.requested) : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-on-surface">
                    {detail.quoted !== null && detail.quoted !== undefined ? String(detail.quoted) : <span className="text-secondary italic">Not provided</span>}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {getStatusBadge(detail.status)}
                  </td>
                  <td className="py-2.5 px-3 text-secondary text-[11px]">
                    {detail.explanation}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4 text-center text-secondary text-xs bg-surface-container-low rounded-xl">
          No individual specification breakdown available.
        </div>
      )}
    </div>
  );
};
