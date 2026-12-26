import React, { useState } from 'react';
import {
  ArrowLeft,
  Factory,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  FileText,
  Check,
  Shield,
  Lock,
  History,
  Gavel,
  Info,
  CheckCheck,
  Zap,
  X,
  RefreshCw,
} from 'lucide-react';
import {
  ApprovalRequest,
  AppView,
  EligibleApprover,
  POApprovalHistoryResponse,
  PendingPOApprovalItem,
} from '../types/procurement';
import { POApprovalDashboardPanel } from './POApprovalDashboardPanel';

interface ApprovalDecisionViewProps {
  approvals: ApprovalRequest[];
  selectedApprovalId: string;
  onSelectApprovalId: (id: string) => void;
  onNavigate: (view: AppView, targetId?: string) => void;
  onApproveRequest: (approvalId: string, notes: string) => void;
  onRequestChanges: (approvalId: string, comment: string) => void;
  onRejectRequest: (approvalId: string, reason: string) => void;
  pendingPoApprovals?: PendingPOApprovalItem[];
  pendingPoLoading?: boolean;
  pendingPoError?: string | null;
  eligibleApprovers?: EligibleApprover[];
  onRefreshPendingPoApprovals?: () => Promise<void> | void;
  onApprovePo?: (poId: string, comments?: string) => Promise<void>;
  onRejectPo?: (poId: string, reason: string) => Promise<void>;
  onRequestChangesPo?: (poId: string, reason: string) => Promise<void>;
  onLoadPoHistory?: (poId: string) => Promise<POApprovalHistoryResponse>;
}

export const ApprovalDecisionView: React.FC<ApprovalDecisionViewProps> = ({
  approvals,
  selectedApprovalId,
  onSelectApprovalId,
  onNavigate,
  onApproveRequest,
  onRequestChanges,
  onRejectRequest,
  pendingPoApprovals = [],
  pendingPoLoading = false,
  pendingPoError = null,
  eligibleApprovers = [],
  onRefreshPendingPoApprovals,
  onApprovePo,
  onRejectPo,
  onRequestChangesPo,
  onLoadPoHistory,
}) => {
  const matchesSelectedPo = pendingPoApprovals.some(
    (item) =>
      item.purchase_order.id === selectedApprovalId || item.approval_id === selectedApprovalId
  );
  const [activeTab, setActiveTab] = useState<'po' | 'pr'>(
    matchesSelectedPo || pendingPoApprovals.length > 0 || approvals.length === 0 ? 'po' : 'pr'
  );
  const [showQueueList, setShowQueueList] = useState(false);
  const [notes, setNotes] = useState('');
  const [processing, setProcessing] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [actionDialog, setActionDialog] = useState<'changes' | 'reject' | null>(null);
  const [dialogInput, setDialogInput] = useState('');

  if (activeTab === 'po') {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Purchase Order &amp; Approval Decisions
            </h1>
            <p className="text-[14px] text-secondary">
              Authorize Purchase Orders, enforce separation of duties, or request vendor revisions.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 bg-surface-container-low p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('po')}
              className="px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-surface-container-lowest text-on-surface shadow-xs cursor-pointer"
            >
              PO Approvals ({pendingPoApprovals.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pr')}
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-secondary hover:text-on-surface cursor-pointer"
            >
              Requisition Approvals ({approvals.length})
            </button>
          </div>
        </div>

        <POApprovalDashboardPanel
          pendingItems={pendingPoApprovals}
          loading={pendingPoLoading}
          error={pendingPoError}
          selectedPoId={matchesSelectedPo ? selectedApprovalId : null}
          eligibleApprovers={eligibleApprovers}
          onRefresh={onRefreshPendingPoApprovals}
          onApprovePo={onApprovePo}
          onRejectPo={onRejectPo}
          onRequestChangesPo={onRequestChangesPo}
          onLoadHistory={onLoadPoHistory}
          onNavigateToPo={(poNumber) => onNavigate('purchase-orders', poNumber)}
        />
      </div>
    );
  }

  const approval =
    approvals.find(
      (a) => a.id === selectedApprovalId || a.prId === selectedApprovalId
    ) || approvals[0];

  if (!approval) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Executive Approval Decision
            </h1>
            <p className="text-[14px] text-secondary">
              Review requisition specifications, recommended bids, and authorize purchase orders.
            </p>
          </div>
          <div className="inline-flex items-center gap-1 bg-surface-container-low p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('po')}
              className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-secondary hover:text-on-surface cursor-pointer"
            >
              PO Approvals ({pendingPoApprovals.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pr')}
              className="px-3 py-1.5 rounded-lg text-[12px] font-semibold bg-surface-container-lowest text-on-surface shadow-xs cursor-pointer"
            >
              Requisition Approvals ({approvals.length})
            </button>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center max-w-2xl mx-auto shadow-xs">
          <div className="w-14 h-14 rounded-2xl bg-primary-fixed/40 text-primary flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-semibold text-on-surface">No Approval Requests in Queue</h3>
          <p className="text-sm text-secondary mt-2 max-w-md mx-auto">
            Purchase requests routed for executive authorization will appear here for audit, review, and electronic signature.
          </p>
          <div className="mt-6 flex flex-wrap gap-3 justify-center">
            <button
              type="button"
              onClick={() => onNavigate('purchase-requests')}
              className="px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer"
            >
              Back to Purchase Requests
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (showQueueList) {
    return (
      <div className="flex flex-col w-full space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Approval Queue
            </h1>
            <p className="text-[14px] text-secondary mt-0.5">
              Select a purchase approval request to review and authorize PO creation.
            </p>
          </div>
        </div>

        <div className="bg-surface-container-lowest rounded-xl shadow-sm divide-y divide-surface-container-low overflow-hidden">
          {approvals.map((item) => (
            <div
              key={item.id}
              className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface-container-low/40 transition-colors"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-[12px] font-semibold text-primary">
                    #{item.id}
                  </span>
                  <span className="text-secondary">·</span>
                  <span className="text-[15px] font-semibold text-on-surface">
                    {item.itemTitle}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      item.status === 'Approved & PO Authorized'
                        ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                        : item.status === 'Rejected'
                        ? 'bg-error-container text-on-error-container'
                        : 'bg-secondary-container text-on-secondary-container'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="text-[13px] text-secondary mt-1">
                  {item.prId} · {item.supplierName} · Proposed Total: $
                  {item.proposedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onSelectApprovalId(item.id);
                  setShowQueueList(false);
                }}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Review
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  const isFinalized = approval.status !== 'Waiting for Your Approval';

  const handleApproveClick = () => {
    if (isFinalized || processing) return;
    setProcessing(true);
    setTimeout(() => {
      onApproveRequest(approval.id, notes);
      setProcessing(false);
    }, 600);
  };

  const handleSubmitDialog = () => {
    if (!dialogInput.trim()) return;
    if (actionDialog === 'changes') {
      onRequestChanges(approval.id, dialogInput.trim());
    } else if (actionDialog === 'reject') {
      onRejectRequest(approval.id, dialogInput.trim());
    }
    setDialogInput('');
    setActionDialog(null);
  };

  return (
    <div className="flex flex-col w-full">
      {/* Top Command & Action Bar */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-[11px] text-secondary flex-wrap">
            <button
              type="button"
              onClick={() => setShowQueueList(true)}
              className="hover:text-primary transition-colors flex items-center gap-1 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Approvals</span>
            </button>
            <span className="text-outline-variant">/</span>
            <span className="font-semibold text-on-surface font-mono">{approval.prId}</span>
            <span className="w-1 h-1 rounded-full bg-outline-variant" />
            <span className="font-mono text-outline">{approval.createdAgo}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 mt-1">
            <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
              Purchase Approval Request #{approval.id}
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-semibold ${
                approval.status === 'Approved & PO Authorized'
                  ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                  : approval.status === 'Rejected'
                  ? 'bg-error-container text-on-error-container'
                  : 'bg-secondary-container text-on-secondary-container'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  approval.status === 'Rejected' ? 'bg-error' : 'bg-tertiary'
                }`}
              />
              {approval.status}
            </span>
          </div>
          <p className="text-[14px] leading-5 text-secondary">
            Review recommendation and authorize Purchase Order creation
          </p>
        </div>

        {/* Quick Meta Strip */}
        <div className="flex items-center gap-2 bg-surface-container-lowest p-1.5 rounded-xl shadow-sm flex-wrap">
          <div className="px-3 py-1.5 rounded-lg bg-surface-container-low text-left">
            <span className="text-[11px] text-secondary block">Authorized Budget</span>
            <span className="text-[13px] text-on-surface font-semibold font-mono tabular-nums">
              ${approval.authorizedBudget.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-tertiary-container/10 text-left">
            <span className="text-[11px] text-tertiary font-medium block">Proposed Total</span>
            <span className="text-[13px] text-tertiary font-bold font-mono tabular-nums">
              ${approval.proposedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed text-left">
            <span className="text-[11px] text-on-tertiary-fixed-variant font-medium block">
              Net Savings
            </span>
            <span className="text-[13px] font-bold font-mono tabular-nums">
              -${approval.netSavings.toLocaleString()} ({approval.savingsPercent}%)
            </span>
          </div>
        </div>
      </div>

      {/* Primary Review Layout (2 Columns) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7 cols) */}
        <div className="lg:col-span-7 flex flex-col gap-6">
          {/* Card 1: Purchase Requirement Summary */}
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-start justify-between pb-1">
              <div className="flex items-center gap-2">
                <Factory className="w-5 h-5 text-primary" />
                <h2 className="text-[15px] font-semibold text-on-surface">
                  Purchase Requirement Summary
                </h2>
              </div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-secondary px-2 py-0.5 rounded bg-surface-container-low">
                Requisition Item
              </span>
            </div>

            <div className="bg-surface-container-low/70 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-col">
                <span className="text-[13px] font-semibold text-on-surface">
                  {approval.itemTitle}
                </span>
                <span className="text-[11px] text-secondary mt-0.5">{approval.partSku}</span>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-right">
                  <span className="text-[11px] text-secondary block">Batch Volume</span>
                  <span className="text-[15px] text-on-surface font-semibold tabular-nums">
                    {approval.batchVolume}{' '}
                    <span className="text-[11px] text-secondary font-normal">units</span>
                  </span>
                </div>
                <div className="h-8 w-px bg-outline-variant/30" />
                <div className="text-right">
                  <span className="text-[11px] text-secondary block">Unit Target</span>
                  <span className="text-[15px] text-on-surface font-semibold font-mono tabular-nums">
                    ${approval.unitTarget.toFixed(2)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
              <div className="flex flex-col p-2.5 rounded-lg bg-surface-container-low">
                <span className="text-[11px] text-secondary">Requester</span>
                <span className="text-[13px] text-on-surface font-medium mt-0.5 truncate">
                  {approval.requester}
                </span>
                <span className="text-[11px] text-outline">{approval.requesterRole}</span>
              </div>
              <div className="flex flex-col p-2.5 rounded-lg bg-surface-container-low">
                <span className="text-[11px] text-secondary">Department</span>
                <span className="text-[13px] text-on-surface font-medium mt-0.5 truncate">
                  {approval.department}
                </span>
                <span className="text-[11px] text-outline">{approval.costCenter}</span>
              </div>
              <div className="flex flex-col p-2.5 rounded-lg bg-surface-container-low">
                <span className="text-[11px] text-secondary">Authorized Cap</span>
                <span className="text-[13px] text-on-surface font-semibold mt-0.5 font-mono tabular-nums">
                  ${approval.authorizedBudget.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-[11px] text-tertiary">Pre-cleared</span>
              </div>
              <div className="flex flex-col p-2.5 rounded-lg bg-surface-container-low">
                <span className="text-[11px] text-secondary">Required On-site</span>
                <span className="text-[13px] text-on-surface font-semibold mt-0.5">
                  {approval.requiredOnSite}
                </span>
                <span className="text-[11px] text-outline">{approval.targetBuffer}</span>
              </div>
            </div>
          </section>

          {/* Card 2: Recommended Supplier & Quotation */}
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-start justify-between pb-1 gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-tertiary" />
                <div className="flex flex-col">
                  <h2 className="text-[15px] font-semibold text-on-surface">
                    Recommended Supplier &amp; Quotation
                  </h2>
                  <span className="text-[11px] text-secondary">
                    Sourced from multi-bid evaluation ({approval.bids.length} quotes evaluated)
                  </span>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-tertiary-container text-on-tertiary-container text-[12px] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                {approval.matchScore}
              </span>
            </div>

            {/* Supplier Identity Hero Strip */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl bg-surface-container-low gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-xl bg-primary-container text-on-primary flex items-center justify-center text-[17px] font-bold shrink-0">
                  {approval.supplierInitials}
                </div>
                <div className="flex flex-col">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[15px] text-on-surface font-semibold">
                      {approval.supplierName}
                    </span>
                    <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                  </div>
                  <span className="text-[11px] text-secondary">{approval.supplierMeta}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-lowest text-on-surface-variant text-[12px] font-medium hover:bg-surface-container-high transition-colors shrink-0 cursor-pointer"
              >
                <FileText className="w-4 h-4 text-primary" />
                <span>{approval.quotePdfName}</span>
              </button>
            </div>

            {/* Financial & Terms Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-surface-container-low flex flex-col justify-between">
                <div>
                  <span className="text-[11px] text-secondary">Unit Quoted Cost</span>
                  <div className="flex items-baseline gap-1.5 mt-1">
                    <span className="text-[24px] leading-8 text-on-surface font-semibold font-mono tabular-nums">
                      ${approval.unitQuotedCost.toFixed(2)}
                    </span>
                    <span className="text-[11px] text-secondary">/ pc</span>
                  </div>
                </div>
                <span className="text-[11px] text-tertiary mt-2 tabular-nums">
                  Saved ${(approval.unitTarget - approval.unitQuotedCost).toFixed(2)}/unit vs. cap
                </span>
              </div>

              <div className="p-4 rounded-xl bg-surface-container-low flex flex-col justify-between">
                <div>
                  <span className="text-[11px] text-secondary">Contract Total</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-[24px] leading-8 text-tertiary font-bold font-mono tabular-nums">
                      ${approval.proposedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] text-secondary mt-2">
                  All duties &amp; shipping included
                </span>
              </div>

              <div className="p-4 rounded-xl bg-surface-container-low flex flex-col justify-between">
                <div>
                  <span className="text-[11px] text-secondary">Committed Delivery</span>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="text-[17px] leading-6 text-on-surface font-semibold">
                      {approval.committedDelivery}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] text-tertiary mt-2">
                  {approval.deliveryLeadNote}
                </span>
              </div>
            </div>

            {/* Technical Specification Matrix */}
            <div className="flex flex-col gap-2 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[13px] text-on-surface font-semibold">
                  Technical Specifications ({approval.specs.length}/{approval.specs.length} Satisfied)
                </span>
                <span className="text-[11px] text-tertiary font-semibold">
                  100% Parameter Match
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {approval.specs.map((spec) => (
                  <div
                    key={spec}
                    className="flex items-center gap-2 p-2 rounded-lg bg-surface-container-low"
                  >
                    <Check className="w-4 h-4 text-tertiary shrink-0" />
                    <span className="text-[13px] text-on-surface truncate">{spec}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Card 3: Risk & Compliance Assessment */}
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <Shield className="w-5 h-5 text-tertiary" />
                <h2 className="text-[15px] font-semibold text-on-surface">
                  Risk &amp; Compliance Assessment
                </h2>
              </div>
              <span className="text-[12px] font-semibold text-tertiary flex items-center gap-1">
                <Lock className="w-3.5 h-3.5" />
                Low Risk Tier
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {approval.riskAssessments.map((risk) => (
                <div
                  key={risk.title}
                  className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-container-low"
                >
                  {risk.tone === 'positive' ? (
                    <CheckCircle2 className="w-[18px] h-[18px] text-tertiary mt-0.5 shrink-0" />
                  ) : (
                    <History className="w-[18px] h-[18px] text-primary mt-0.5 shrink-0" />
                  )}
                  <div className="flex flex-col">
                    <span className="text-[13px] font-semibold text-on-surface">
                      {risk.title}
                    </span>
                    <span className="text-[13px] text-secondary mt-0.5">{risk.description}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Card 4: Quotation Comparison Matrix */}
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] text-on-surface font-semibold">
                Quotation Comparison Matrix
              </h3>
              <span className="text-[11px] text-secondary">
                {approval.bids.length} Bids Submitted
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px] font-mono tabular-nums">
                <thead>
                  <tr className="bg-surface-container-low text-secondary text-[12px] font-sans">
                    <th className="p-2.5 rounded-l-lg font-medium">Supplier</th>
                    <th className="p-2.5 font-medium">Unit Price</th>
                    <th className="p-2.5 font-medium">Total Cost</th>
                    <th className="p-2.5 font-medium">Lead Time</th>
                    <th className="p-2.5 rounded-r-lg font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-container-low/40">
                  {approval.bids.map((bid) => (
                    <tr
                      key={bid.supplier}
                      className={
                        bid.isRecommended
                          ? 'bg-surface-container-low/40 font-medium'
                          : 'text-secondary'
                      }
                    >
                      <td className="p-2.5 text-on-surface font-sans flex items-center gap-1.5">
                        {bid.isRecommended && (
                          <Check className="w-4 h-4 text-tertiary shrink-0" />
                        )}
                        <span>{bid.supplier}</span>
                      </td>
                      <td className="p-2.5 text-on-surface">${bid.unitPrice.toFixed(2)}</td>
                      <td
                        className={`p-2.5 ${
                          bid.isRecommended ? 'text-tertiary font-bold' : ''
                        }`}
                      >
                        ${bid.totalCost.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="p-2.5 text-on-surface">{bid.leadTime}</td>
                      <td className="p-2.5 text-right font-sans">
                        {bid.isRecommended ? (
                          <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed text-[11px] font-semibold">
                            {bid.status}
                          </span>
                        ) : (
                          <span
                            className={`text-[11px] ${
                              bid.isOverBudget ? 'text-error font-medium' : 'text-secondary'
                            }`}
                          >
                            {bid.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Sticky Decision Authorization Panel (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-6 lg:sticky lg:top-[80px]">
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-md flex flex-col gap-4">
            <div className="flex items-center justify-between pb-1">
              <div className="flex items-center gap-2">
                <Gavel className="w-5 h-5 text-tertiary" />
                <h2 className="text-[15px] font-semibold text-on-surface">
                  Record Approval Decision
                </h2>
              </div>
              <span className="w-2.5 h-2.5 rounded-full bg-tertiary" />
            </div>

            <div className="p-3 rounded-lg bg-surface-container-low flex items-start gap-2.5">
              <Info className="w-[18px] h-[18px] text-primary mt-0.5 shrink-0" />
              <p className="text-[13px] text-secondary leading-snug">
                {approval.status === 'Approved & PO Authorized' ? (
                  <>
                    Purchase Order{' '}
                    <span className="font-semibold text-on-surface font-mono">
                      #{approval.generatedPoNumber}
                    </span>{' '}
                    has been generated and dispatched to {approval.supplierName}.
                  </>
                ) : (
                  <>
                    Approving this request will automatically generate PO draft{' '}
                    <span className="font-semibold text-on-surface font-mono">
                      #{approval.generatedPoNumber}
                    </span>{' '}
                    for {approval.supplierName}.
                  </>
                )}
              </p>
            </div>

            {/* Approver Notes Input */}
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="approval-notes"
                className="text-[13px] text-on-surface font-semibold flex items-center justify-between"
              >
                <span>Approver Notes</span>
                <span className="text-[11px] text-secondary font-normal">Optional</span>
              </label>
              <textarea
                id="approval-notes"
                rows={3}
                disabled={isFinalized}
                value={isFinalized ? approval.approverNotes : notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Add optional approval comments or instructions for the supplier..."
                className="w-full p-2.5 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container transition-all resize-none disabled:opacity-75"
              />
            </div>

            {/* Primary & Secondary Action CTAs */}
            <div className="flex flex-col gap-2.5 pt-1">
              {approval.status === 'Approved & PO Authorized' ? (
                <button
                  type="button"
                  onClick={() => onNavigate('purchase-orders', approval.generatedPoNumber)}
                  className="w-full py-3 px-4 rounded-lg bg-tertiary text-on-primary text-[13px] font-semibold shadow-sm flex items-center justify-center gap-2 hover:bg-tertiary-container transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-[18px] h-[18px]" />
                  <span>Authorized &amp; PO Dispatched — View {approval.generatedPoNumber}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isFinalized || processing}
                    onClick={handleApproveClick}
                    className="w-full py-3 px-4 rounded-lg bg-tertiary-container hover:bg-tertiary text-on-primary text-[13px] font-semibold shadow-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {processing ? (
                      <>
                        <RefreshCw className="w-[18px] h-[18px] animate-spin" />
                        <span>Generating {approval.generatedPoNumber}...</span>
                      </>
                    ) : (
                      <>
                        <CheckCheck className="w-[18px] h-[18px]" />
                        <span>Approve &amp; Authorize PO</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-2.5 w-full">
                    <button
                      type="button"
                      disabled={isFinalized}
                      onClick={() => {
                        setDialogInput('');
                        setActionDialog('changes');
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-surface-container-low hover:bg-surface-container-high text-on-surface text-[13px] font-medium transition-colors text-center disabled:opacity-50 cursor-pointer"
                    >
                      Request Changes
                    </button>
                    <button
                      type="button"
                      disabled={isFinalized}
                      onClick={() => {
                        setDialogInput('');
                        setActionDialog('reject');
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-error-container/40 hover:bg-error-container text-error text-[13px] font-medium transition-colors text-center disabled:opacity-50 cursor-pointer"
                    >
                      Reject Request
                    </button>
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 pt-1 text-secondary">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[11px]">
                Mandatory human-in-the-loop review. Action will be permanently logged in audit trail.
              </span>
            </div>
          </section>

          {/* Card 4: Audit & Review Timeline */}
          <section className="bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between pb-1">
              <h3 className="text-[15px] font-semibold text-on-surface">
                Audit &amp; Review Timeline
              </h3>
              <span className="text-[11px] text-secondary">Chain of Custody</span>
            </div>

            <div className="relative pl-6 flex flex-col gap-4">
              <div className="absolute left-2 top-2 bottom-2 w-px bg-surface-container-high pointer-events-none" />
              {approval.timeline.map((step) => (
                <div key={step.id} className="relative flex flex-col">
                  <div
                    className={`absolute -left-[23px] top-0.5 w-4 h-4 rounded-full flex items-center justify-center ${
                      step.state === 'completed'
                        ? 'bg-primary text-on-primary'
                        : step.state === 'rejected'
                        ? 'bg-error text-on-error'
                        : 'bg-secondary-container text-on-secondary-container'
                    }`}
                  >
                    {step.state === 'completed' ? (
                      <Check className="w-2.5 h-2.5" />
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    )}
                  </div>
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-on-surface">
                        {step.title}
                      </span>
                      <span
                        className={`text-[11px] ${
                          step.state === 'current'
                            ? 'text-tertiary font-semibold'
                            : 'text-secondary'
                        }`}
                      >
                        {step.timestamp}
                      </span>
                    </div>
                    <span className="text-[13px] text-secondary mt-0.5">{step.description}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fast Context Summary Card */}
          <section className="bg-surface-container-low/70 rounded-xl p-4 flex items-center gap-4">
            <div className="w-10 h-10 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary shadow-sm shrink-0">
              <Zap className="w-5 h-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-[13px] text-on-surface font-semibold">
                15-Second Decision Protocol
              </span>
              <span className="text-[11px] text-secondary mt-0.5">
                Budget verified, specs matched, supplier rated A+. Zero policy deviations detected.
              </span>
            </div>
          </section>
        </div>
      </div>

      {/* Request Changes / Reject Modal */}
      {actionDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                {actionDialog === 'changes'
                  ? `Request Changes on #${approval.id}`
                  : `Reject Approval Request #${approval.id}`}
              </h3>
              <button
                type="button"
                onClick={() => setActionDialog(null)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[13px] text-secondary">
                {actionDialog === 'changes'
                  ? `Specify the required changes for ${approval.requester} and the procurement team:`
                  : 'Provide a clear audit rationale for rejecting this approval request:'}
              </p>
              <textarea
                rows={4}
                value={dialogInput}
                onChange={(e) => setDialogInput(e.target.value)}
                placeholder={
                  actionDialog === 'changes'
                    ? 'e.g. Confirm anodized finish thickness tolerance with supplier...'
                    : 'e.g. Budget deferred to Q1 capital expenditure cycle...'
                }
                className="w-full p-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container resize-none"
              />
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setActionDialog(null)}
                className="px-3 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface hover:bg-surface-container-high cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!dialogInput.trim()}
                onClick={handleSubmitDialog}
                className={`px-4 py-1.5 rounded-lg text-[13px] font-medium disabled:opacity-50 cursor-pointer ${
                  actionDialog === 'reject'
                    ? 'bg-error text-on-error hover:opacity-90'
                    : 'bg-primary-container text-on-primary hover:bg-primary'
                }`}
              >
                {actionDialog === 'changes' ? 'Submit Change Request' : 'Confirm Rejection'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quotation Document Preview Modal */}
      {pdfModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Quotation Document Preview"
        >
          <div className="w-full max-w-xl bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-primary" />
                <span className="text-[14px] font-semibold text-on-surface font-mono">
                  {approval.quotePdfName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-[13px]">
              <div className="flex items-start justify-between border-b border-surface-container-low pb-4">
                <div>
                  <h4 className="text-[16px] font-bold text-on-surface">
                    {approval.supplierName}
                  </h4>
                  <p className="text-secondary text-[12px] mt-0.5">{approval.supplierMeta}</p>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[12px] text-secondary">Quote Ref</div>
                  <div className="font-semibold text-on-surface">
                    {approval.quotePdfName.replace('.pdf', '')}
                  </div>
                </div>
              </div>
              <div className="bg-surface-container-low p-4 rounded-lg space-y-2">
                <div className="flex justify-between">
                  <span className="text-secondary">Item</span>
                  <span className="font-medium text-on-surface">{approval.itemTitle}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-secondary">Quantity</span>
                  <span className="font-mono text-on-surface">{approval.batchVolume} units</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-secondary">Unit Price</span>
                  <span className="font-mono text-on-surface">
                    ${approval.unitQuotedCost.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-outline-variant/30 font-semibold">
                  <span className="text-on-surface">Total Quote Value</span>
                  <span className="font-mono text-tertiary">
                    ${approval.proposedTotal.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-secondary block mb-1.5">
                  Included Specifications &amp; Terms
                </span>
                <ul className="space-y-1 text-on-surface-variant">
                  {approval.specs.map((s) => (
                    <li key={s} className="flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 text-tertiary" />
                      <span>{s}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end">
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
