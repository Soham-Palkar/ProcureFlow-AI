import React, { useState } from 'react';
import {
  ChevronRight,
  Mail,
  ArrowRight,
  Sparkles,
  Award,
  ShieldCheck,
  TrendingDown,
  AlertTriangle,
  ListChecks,
  Info,
  CheckCircle2,
  XCircle,
  Banknote,
  Cpu,
  Truck,
  Shield,
  Receipt,
  Check,
  Ban,
  ArrowDown,
  Star,
  SlidersHorizontal,
  ChevronDown,
  X,
  FileDown,
  FileSpreadsheet,
  RefreshCw,
  Loader2,
  AlertCircle,
  UploadCloud,
} from 'lucide-react';
import { AppView, QuotationEvaluation } from '../types/procurement';

interface CompareQuotationsViewProps {
  evaluations: QuotationEvaluation[];
  selectedPrId: string;
  onSelectPrId: (prId: string) => void;
  onNavigate: (view: AppView, targetId?: string) => void;
  onRouteToApproval: (prId: string, vendorId: string) => void;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => void;
  onOpenUploadModal?: () => void;
}

export const CompareQuotationsView: React.FC<CompareQuotationsViewProps> = ({
  evaluations,
  selectedPrId,
  onSelectPrId,
  onNavigate,
  onRouteToApproval,
  loading = false,
  error = null,
  onRefresh,
  onOpenUploadModal,
}) => {
  const evaluation =
    evaluations?.find((ev) => ev.prId === selectedPrId) || evaluations?.[0];

  const [selectedVendorId, setSelectedVendorId] = useState<string>(
    evaluation?.recommendedVendorId || ''
  );
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [clarificationOpen, setClarificationOpen] = useState(false);
  const [clarificationMsg, setClarificationMsg] = useState(
    'Please confirm lead-time SLA for split shipments and Net 45 / Net 60 payment term flexibility.'
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [routing, setRouting] = useState(false);

  // Sync selectedVendorId if evaluation changes
  React.useEffect(() => {
    if (evaluation?.recommendedVendorId) {
      setSelectedVendorId(evaluation.recommendedVendorId);
    }
  }, [evaluation?.prId, evaluation?.recommendedVendorId]);

  if (loading && (!evaluations || evaluations.length === 0)) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Quotation Comparison
          </h1>
          <p className="text-[14px] text-secondary">
            AI-driven technical specification matching, multi-bid scoring, and risk assessment.
          </p>
        </div>

        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-16 text-center max-w-2xl mx-auto shadow-xs flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 text-primary animate-spin" />
          <p className="text-sm font-semibold text-on-surface">Loading Quotations...</p>
          <p className="text-xs text-secondary">Fetching latest evaluations and supplier offers from database</p>
        </div>
      </div>
    );
  }

  if (error && (!evaluations || evaluations.length === 0)) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Quotation Comparison
          </h1>
          <p className="text-[14px] text-secondary">
            AI-driven technical specification matching, multi-bid scoring, and risk assessment.
          </p>
        </div>

        <div className="bg-surface-container-lowest rounded-2xl border border-error-container/40 p-12 text-center max-w-2xl mx-auto shadow-xs space-y-4">
          <div className="w-12 h-12 rounded-xl bg-error-container/30 text-error flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-on-surface">Failed to Load Quotations</h3>
            <p className="text-xs text-secondary mt-1">{error}</p>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-2 px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!evaluation || !evaluation.vendors || evaluation.vendors.length === 0) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Quotation Comparison
            </h1>
            <p className="text-[14px] text-secondary">
              AI-driven technical specification matching, multi-bid scoring, and risk assessment.
            </p>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>

        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center max-w-2xl mx-auto shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-primary-fixed/40 text-primary flex items-center justify-center mx-auto mb-4">
            <FileSpreadsheet className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-semibold text-on-surface">No Quotations to Compare</h3>
          <p className="text-sm text-secondary mt-2 max-w-md mx-auto">
            Upload supplier quotations (.pdf or .xlsx) or create purchase requests to begin automated quotation extraction and multi-vendor technical comparison.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 justify-center">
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
              onClick={() => onNavigate('purchase-requests')}
              className="px-4 py-2 bg-surface-container border border-outline-variant/40 text-on-surface text-xs font-semibold rounded-lg hover:bg-surface-container-high transition-colors cursor-pointer"
            >
              View Purchase Requests
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeVendor =
    evaluation.vendors.find((v) => v.id === selectedVendorId) ||
    evaluation.vendors[0];

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3600);
  };

  const handleContinueApproval = () => {
    setRouting(true);
    showToast(
      `Routing selected quotation from ${activeVendor.supplierName} to Executive Approval...`
    );
    setTimeout(() => {
      setRouting(false);
      onRouteToApproval(evaluation.prId, activeVendor.id);
    }, 900);
  };

  const handleExportCsv = () => {
    const headers = [
      'Factor',
      ...evaluation.vendors.map((v) => `${v.supplierName} (${v.score} Pts)`),
    ];
    const rows = [
      [
        'Total Quoted Price',
        ...evaluation.vendors.map((v) => `$${v.totalPrice.toLocaleString()}`),
      ],
      [
        'Unit Price',
        ...evaluation.vendors.map((v) => `$${v.unitPrice.toFixed(2)}`),
      ],
      [
        'Technical Spec Match',
        ...evaluation.vendors.map((v) => v.specMatchTitle),
      ],
      [
        'Delivery Time',
        ...evaluation.vendors.map((v) => `${v.deliveryDays} Days (${v.deliveryDate})`),
      ],
      [
        'Quality & Compliance',
        ...evaluation.vendors.map((v) => v.complianceStatus),
      ],
      ['Warranty', ...evaluation.vendors.map((v) => v.warranty)],
      ['Payment Terms', ...evaluation.vendors.map((v) => v.paymentTerms)],
      ['Overall Status', ...evaluation.vendors.map((v) => v.overallStatus)],
    ];

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${evaluation.evalRef}_matrix.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exported ${evaluation.evalRef}_matrix.csv`);
  };

  const handleDownloadReport = () => {
    const reportText = [
      `PROCUREFLOW QUOTATION EVALUATION REPORT`,
      `Reference: ${evaluation.evalRef}`,
      `Purchase Request: ${evaluation.prId} - ${evaluation.itemName}`,
      `Allocated Budget: $${evaluation.allocatedBudget.toLocaleString()}`,
      `Recommended Supplier: ${activeVendor.supplierName} (${activeVendor.score}/100)`,
      ``,
      `VENDOR SCORES:`,
      ...evaluation.vendors.map(
        (v) =>
          `- ${v.supplierName}: $${v.totalPrice.toLocaleString()} | ${v.deliveryDays}d | ${v.specMatchTitle} | Score ${v.score}/100`
      ),
    ].join('\n');

    const blob = new Blob([reportText], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${evaluation.evalRef}_evaluation_summary.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Downloaded evaluation summary for ${evaluation.prId}`);
  };

  return (
    <div className="flex flex-col w-full">
      {/* Top Context Header Area */}
      <div className="flex flex-col gap-4 mb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-[12px] text-secondary">
            <button
              type="button"
              onClick={() => onNavigate('purchase-requests')}
              className="hover:text-on-surface transition-colors cursor-pointer"
            >
              Purchase Requests
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-outline" />
            {evaluations.length > 1 ? (
              <select
                aria-label="Switch Purchase Request Evaluation"
                value={evaluation.prId}
                onChange={(e) => {
                  onSelectPrId(e.target.value);
                  const next = evaluations.find((ev) => ev.prId === e.target.value);
                  if (next) setSelectedVendorId(next.recommendedVendorId);
                }}
                className="font-mono text-[13px] font-medium text-on-surface bg-surface-container-low px-2 py-0.5 rounded focus:outline-none focus:ring-1 focus:ring-primary-container cursor-pointer"
              >
                {evaluations.map((ev) => (
                  <option key={ev.prId} value={ev.prId}>
                    {ev.prId}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-mono text-[13px] font-medium text-on-surface">
                {evaluation.prId}
              </span>
            )}
            <ChevronRight className="w-3.5 h-3.5 text-outline" />
            <span className="text-on-surface font-semibold">Quotation Evaluation</span>
          </div>

          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-high text-on-secondary-container">
            <span className="w-1.5 h-1.5 rounded-full bg-primary-container" />
            <span className="text-[11px] uppercase tracking-wider font-semibold">
              {evaluation.stageLabel}
            </span>
          </div>
        </div>

        {/* Main Title & Decisive Actions Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-col">
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Compare Quotations
            </h1>
            <p className="text-[14px] leading-5 text-secondary mt-0.5">
              Review supplier offers for{' '}
              <span className="font-medium text-on-surface">{evaluation.itemName}</span> •{' '}
              {evaluation.quantityText} • Allocated Budget:{' '}
              <span className="font-mono font-semibold text-on-surface tabular-nums">
                ${evaluation.allocatedBudget.toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center flex-wrap">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Refresh quotations"
                className="h-9 px-3 rounded-lg bg-surface-container-lowest text-secondary hover:text-on-surface text-[13px] font-medium shadow-sm hover:bg-surface-container-low transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setClarificationOpen(true)}
              className="h-9 px-3.5 rounded-lg bg-surface-container-lowest text-on-surface text-[13px] font-medium shadow-sm hover:bg-surface-container-low transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Mail className="w-[17px] h-[17px] text-secondary" />
              <span>Request Clarification</span>
            </button>
            <button
              type="button"
              disabled={routing}
              onClick={handleContinueApproval}
              className="h-9 px-5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium shadow-sm hover:bg-primary transition-all flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-offset-2 disabled:opacity-75 whitespace-nowrap cursor-pointer"
            >
              <span>Continue to Approval</span>
              <ArrowRight className="w-[17px] h-[17px]" />
            </button>
          </div>
        </div>
      </div>

      {/* Recommended Offer Callout Panel */}
      <div className="rounded-xl bg-surface-container-lowest p-6 shadow-sm mb-8 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 pb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-tertiary-fixed flex items-center justify-center text-on-tertiary-fixed shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-[17px] font-semibold text-on-surface">
                Recommended Offer: {activeVendor.supplierName}
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed text-[11px] font-semibold flex items-center gap-1 tabular-nums">
                <Award className="w-3.5 h-3.5" />
                Top Score: {activeVendor.score}/100
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-secondary text-[11px] font-medium">
            <ShieldCheck className="w-4 h-4 text-outline" />
            <span>Multi-Factor Evaluation Summary</span>
          </div>
        </div>

        {/* 3 Actionable Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="flex flex-col p-4 rounded-lg bg-surface-container-low">
            <div className="flex items-center gap-1.5 mb-1.5 text-tertiary">
              <TrendingDown className="w-4 h-4" />
              <span className="text-[12px] font-semibold uppercase tracking-wider">
                Why Competitive
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-on-surface">
              {evaluation.recommendationSummary.whyCompetitive}
            </p>
          </div>

          <div className="flex flex-col p-4 rounded-lg bg-surface-container-low">
            <div className="flex items-center gap-1.5 mb-1.5 text-secondary">
              <AlertTriangle className="w-4 h-4" />
              <span className="text-[12px] font-semibold uppercase tracking-wider">
                Remaining Risk / Terms
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-on-surface">
              {evaluation.recommendationSummary.remainingRisk}
            </p>
          </div>

          <div className="flex flex-col p-4 rounded-lg bg-surface-container-low">
            <div className="flex items-center gap-1.5 mb-1.5 text-primary">
              <ListChecks className="w-4 h-4" />
              <span className="text-[12px] font-semibold uppercase tracking-wider">
                Action Before Proceeding
              </span>
            </div>
            <p className="text-[13px] leading-relaxed text-on-surface">
              {evaluation.recommendationSummary.actionBeforeProceeding}
            </p>
          </div>
        </div>

        <div className="mt-4 pt-2 flex flex-wrap items-center justify-between gap-2 text-secondary">
          <div className="flex items-center gap-1.5 text-[11px]">
            <Info className="w-3.5 h-3.5" />
            <span>
              Decision aid based on quotation documents — does not guarantee physical on-site quality inspection.
            </span>
          </div>
          <div className="font-mono text-[11px] text-outline">Ref: {evaluation.evalRef}</div>
        </div>
      </div>

      {/* Direct Side-by-Side 6-Factor Matrix */}
      <div className="w-full rounded-xl bg-surface-container-lowest shadow-sm overflow-hidden mb-6">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[780px]">
            <thead>
              <tr className="bg-surface-container-high/60">
                <th className="w-1/4 py-3.5 px-4 text-[12px] font-semibold uppercase tracking-wider text-secondary">
                  Factor / Criteria
                </th>
                {evaluation.vendors.map((vendor) => {
                  const isSelected = vendor.id === activeVendor.id;
                  return (
                    <th
                      key={vendor.id}
                      className={`w-1/4 py-3.5 px-4 ${
                        isSelected ? 'bg-surface-container-low/70' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-1">
                            <span className="text-[15px] font-semibold text-on-surface">
                              {vendor.supplierName}
                            </span>
                            {vendor.isRecommended && (
                              <CheckCircle2 className="w-4 h-4 text-tertiary shrink-0" />
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-medium ${
                              vendor.isDisqualified ? 'text-error' : 'text-secondary'
                            }`}
                          >
                            {vendor.subtitle}
                          </span>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold tabular-nums ${
                            vendor.isRecommended
                              ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                              : vendor.isDisqualified
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-surface-container text-on-surface-variant'
                          }`}
                        >
                          {vendor.score} Pts
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low/50">
              {/* Row 1: Total Quoted Price */}
              <tr className="hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <Banknote className="w-[18px] h-[18px] text-secondary" />
                    <span>Total Quoted Price</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6 tabular-nums">
                    Budget limit: ${evaluation.allocatedBudget.toLocaleString()}
                  </div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 ${
                      v.id === activeVendor.id ? 'bg-surface-container-low/40' : ''
                    }`}
                  >
                    <div className="flex flex-col">
                      <div className="flex items-baseline gap-1.5">
                        <span
                          className={`text-[15px] font-semibold font-mono tabular-nums ${
                            v.isDisqualified ? 'text-outline line-through' : 'text-on-surface'
                          }`}
                        >
                          ${v.totalPrice.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </span>
                        <span className="text-[11px] text-secondary tabular-nums">
                          (${v.unitPrice.toFixed(2)} / unit)
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold mt-1 ${
                          v.isDisqualified
                            ? 'text-error'
                            : v.isRecommended
                            ? 'text-tertiary'
                            : 'text-secondary'
                        }`}
                      >
                        {v.isDisqualified ? (
                          <Ban className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDown className="w-3.5 h-3.5" />
                        )}
                        {v.budgetDeltaText}
                      </span>
                    </div>
                  </td>
                ))}
              </tr>

              {/* Row 2: Technical Spec Match */}
              <tr className="bg-surface/50 hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-[18px] h-[18px] text-secondary" />
                    <span>Technical Spec Match</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6">4 mandatory engineering specs</div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 ${
                      !v.specMet
                        ? 'bg-error-container/20'
                        : v.id === activeVendor.id
                        ? 'bg-surface-container-low/40'
                        : ''
                    }`}
                  >
                    <div className="flex flex-col gap-1">
                      <div
                        className={`flex items-center gap-1.5 ${
                          v.specMet ? 'text-tertiary' : 'text-error'
                        }`}
                      >
                        {v.specMet ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span className="text-[13px] font-semibold">{v.specMatchTitle}</span>
                      </div>
                      <p
                        className={`text-[13px] ${
                          v.specMet ? 'text-on-surface-variant' : 'text-error font-medium'
                        }`}
                      >
                        {v.specMatchDetail}
                      </p>
                    </div>
                  </td>
                ))}
              </tr>

              {/* Row 3: Delivery Time */}
              <tr className="hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <Truck className="w-[18px] h-[18px] text-secondary" />
                    <span>Delivery Time</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6">Required prior to Nov 28</div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 ${
                      v.id === activeVendor.id ? 'bg-surface-container-low/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[13px] font-semibold tabular-nums ${
                          v.deliveryTag.startsWith('Late') ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {v.deliveryDays} Days
                      </span>
                      <span className="font-mono text-[12px] text-secondary">
                        ({v.deliveryDate})
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                          v.deliveryTag === 'Earliest'
                            ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                            : v.deliveryTag.startsWith('Late')
                            ? 'bg-error-container text-on-error-container'
                            : 'bg-surface-container text-secondary'
                        }`}
                      >
                        {v.deliveryTag}
                      </span>
                    </div>
                  </td>
                ))}
              </tr>

              {/* Row 4: Quality & Compliance */}
              <tr className="bg-surface/50 hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-[18px] h-[18px] text-secondary" />
                    <span>Quality &amp; Compliance</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6">Certificates &amp; Standards</div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 ${
                      v.id === activeVendor.id ? 'bg-surface-container-low/40' : ''
                    }`}
                  >
                    <div className="flex flex-col gap-0.5">
                      <div
                        className={`flex items-center gap-1.5 text-[13px] font-medium ${
                          v.complianceValid ? 'text-on-surface' : 'text-error'
                        }`}
                      >
                        {v.complianceValid ? (
                          <Check className="w-4 h-4 text-tertiary shrink-0" />
                        ) : (
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{v.complianceStatus}</span>
                      </div>
                      <span
                        className={`text-[11px] ${
                          v.complianceValid ? 'text-secondary' : 'text-error'
                        }`}
                      >
                        {v.complianceDetail}
                      </span>
                    </div>
                  </td>
                ))}
              </tr>

              {/* Row 5: Warranty */}
              <tr className="hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <Shield className="w-[18px] h-[18px] text-secondary" />
                    <span>Warranty</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6">Replacement coverage</div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 text-[13px] ${
                      v.id === activeVendor.id ? 'bg-surface-container-low/40' : ''
                    }`}
                  >
                    {v.hasStarWarranty ? (
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-primary">{v.warranty}</span>
                        <Star className="w-3.5 h-3.5 text-primary fill-primary" />
                      </div>
                    ) : (
                      <span className={v.isDisqualified ? 'text-secondary' : 'text-on-surface font-medium'}>
                        {v.warranty}
                      </span>
                    )}
                  </td>
                ))}
              </tr>

              {/* Row 6: Payment Terms */}
              <tr className="bg-surface/50 hover:bg-surface-container-low/30 transition-colors">
                <td className="p-4 text-[13px] font-medium text-on-surface">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-[18px] h-[18px] text-secondary" />
                    <span>Payment Terms</span>
                  </div>
                  <div className="text-[11px] text-outline ml-6">Policy target: Net 60</div>
                </td>
                {evaluation.vendors.map((v) => (
                  <td
                    key={v.id}
                    className={`p-4 ${
                      v.id === activeVendor.id ? 'bg-surface-container-low/40' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span
                        className={`text-[13px] font-medium ${
                          v.paymentInvalid ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {v.paymentTerms}
                      </span>
                      {v.paymentTag && (
                        <span className="px-1.5 py-0.5 rounded bg-secondary-container text-on-secondary-container text-[11px] font-semibold">
                          {v.paymentTag}
                        </span>
                      )}
                    </div>
                  </td>
                ))}
              </tr>

              {/* Row 7: Overall Evaluation Status & Selection */}
              <tr className="bg-surface-container-low/20">
                <td className="py-5 px-4 text-[13px] font-semibold text-on-surface">
                  Overall Evaluation Status
                </td>
                {evaluation.vendors.map((v) => {
                  const isSelected = v.id === activeVendor.id;
                  return (
                    <td
                      key={v.id}
                      className={`py-5 px-4 ${
                        isSelected ? 'bg-surface-container-low/50' : ''
                      }`}
                    >
                      <div className="flex flex-col gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[12px] font-semibold w-max ${
                            v.overallStatus === 'Recommended for Award'
                              ? 'bg-tertiary-fixed text-on-tertiary-fixed shadow-xs'
                              : v.overallStatus === 'Eligible Alternative'
                              ? 'bg-secondary-fixed text-on-secondary-fixed'
                              : 'bg-error-container text-on-error-container'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              v.overallStatus === 'Recommended for Award'
                                ? 'bg-tertiary'
                                : v.overallStatus === 'Eligible Alternative'
                                ? 'bg-secondary'
                                : 'bg-error'
                            }`}
                          />
                          {v.overallStatus}
                        </span>
                        <span
                          className={`text-[11px] ${
                            v.isDisqualified ? 'text-error font-medium' : 'text-secondary'
                          }`}
                        >
                          {v.overallCaption}
                        </span>
                        {!v.isDisqualified && (
                          <button
                            type="button"
                            onClick={() => setSelectedVendorId(v.id)}
                            className={`w-max mt-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-primary-container text-on-primary'
                                : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                            }`}
                          >
                            {isSelected ? 'Selected for Approval' : 'Select This Offer'}
                          </button>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsible Scoring Breakdown Drawer */}
      <div className="flex flex-col rounded-xl bg-surface-container-lowest shadow-sm p-4">
        <button
          type="button"
          onClick={() => setShowBreakdown((prev) => !prev)}
          className="w-full flex items-center justify-between text-left py-2 px-2 hover:bg-surface-container-low rounded-lg transition-colors group cursor-pointer"
        >
          <div className="flex items-center gap-3">
            <SlidersHorizontal className="w-5 h-5 text-primary shrink-0" />
            <div className="flex flex-col">
              <span className="text-[13px] font-semibold text-on-surface group-hover:text-primary transition-colors">
                View Evaluation Details &amp; Scoring Breakdown
              </span>
              <span className="text-[11px] text-secondary">
                Inspect weighted scoring matrices, engineering criteria coefficients, and system decision audit trail
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 text-secondary group-hover:text-on-surface transition-colors shrink-0">
            <span className="text-[11px] font-semibold">
              {showBreakdown ? 'Hide Breakdown' : 'Show Breakdown'}
            </span>
            <ChevronDown
              className={`w-[18px] h-[18px] transition-transform duration-200 ${
                showBreakdown ? 'rotate-180' : ''
              }`}
            />
          </div>
        </button>

        {showBreakdown && (
          <div className="flex flex-col gap-4 pt-4 mt-2 border-t border-surface-container-low">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {evaluation.weights.map((w) => (
                <div
                  key={w.label}
                  className="p-3 rounded-lg bg-surface-container-low flex flex-col"
                >
                  <span className="text-[11px] text-secondary uppercase font-semibold">
                    {w.label}
                  </span>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-[15px] font-semibold font-mono text-on-surface tabular-nums">
                      {w.weight}
                    </span>
                    <span className="text-[11px] font-medium text-tertiary">{w.tag}</span>
                  </div>
                  <span className="text-[11px] text-outline mt-0.5">{w.detail}</span>
                </div>
              ))}
            </div>

            <div className="rounded-lg bg-surface-container-high/40 p-3 text-secondary text-[12px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-tertiary" />
                <span>
                  Verification ID:{' '}
                  <span className="text-on-surface font-mono font-medium">
                    9a48-f2b1-proc-2024
                  </span>{' '}
                  • Quorum validated across 3 RFQ submissions
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleDownloadReport}
                  className="inline-flex items-center gap-1 text-primary font-semibold hover:underline cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>Download Evaluation Summary</span>
                </button>
                <span className="text-outline">•</span>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="text-primary font-semibold hover:underline cursor-pointer"
                >
                  Export CSV Matrix
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Clarification Modal */}
      {clarificationOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Request Clarification"
        >
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                Request Vendor Clarification
              </h3>
              <button
                type="button"
                onClick={() => setClarificationOpen(false)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div className="text-[12px] text-secondary">
                Recipient:{' '}
                <span className="font-semibold text-on-surface">
                  {activeVendor.supplierName}
                </span>
              </div>
              <textarea
                rows={4}
                value={clarificationMsg}
                onChange={(e) => setClarificationMsg(e.target.value)}
                className="w-full p-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container resize-none"
              />
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClarificationOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface hover:bg-surface-container-high cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setClarificationOpen(false);
                  showToast(`Clarification inquiry dispatched to ${activeVendor.supplierName}.`);
                }}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary cursor-pointer"
              >
                Send Inquiry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 bg-inverse-surface text-inverse-on-surface px-4 py-3 rounded-lg shadow-xl flex items-center gap-2.5 z-50">
          <CheckCircle2 className="w-5 h-5 text-tertiary-fixed shrink-0" />
          <span className="text-[13px] font-medium">{toastMessage}</span>
        </div>
      )}
    </div>
  );
};
