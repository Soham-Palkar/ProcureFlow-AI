import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileCheck2,
  History,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  EligibleApprover,
  POApprovalHistoryResponse,
  PendingPOApprovalItem,
} from '../types/procurement';
import {
  approvePoApi,
  getPoApprovalHistoryApi,
  rejectPoApi,
  requestChangesPoApi,
} from '../lib/api-client';
import { formatAuditActionLabel } from '../utils/poApprovalUtils';

interface POApprovalDashboardPanelProps {
  pendingItems: PendingPOApprovalItem[];
  loading?: boolean;
  error?: string | null;
  selectedPoId?: string | null;
  eligibleApprovers?: EligibleApprover[];
  onRefresh?: () => Promise<void> | void;
  onApprovePo?: (poId: string, comments?: string) => Promise<void>;
  onRejectPo?: (poId: string, reason: string) => Promise<void>;
  onRequestChangesPo?: (poId: string, reason: string) => Promise<void>;
  onLoadHistory?: (poId: string) => Promise<POApprovalHistoryResponse>;
  onNavigateToPo?: (poNumber: string) => void;
}

export const POApprovalDashboardPanel: React.FC<POApprovalDashboardPanelProps> = ({
  pendingItems,
  loading = false,
  error = null,
  selectedPoId = null,
  eligibleApprovers = [],
  onRefresh,
  onApprovePo,
  onRejectPo,
  onRequestChangesPo,
  onLoadHistory,
  onNavigateToPo,
}) => {
  const [activePoId, setActivePoId] = useState<string>(
    selectedPoId || pendingItems[0]?.purchase_order.id || ''
  );
  const [decisionMode, setDecisionMode] = useState<'approve' | 'reject' | 'changes' | null>(null);
  const [decisionInput, setDecisionInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyData, setHistoryData] = useState<POApprovalHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  useEffect(() => {
    if (selectedPoId && pendingItems.some((item) => item.purchase_order.id === selectedPoId)) {
      setActivePoId(selectedPoId);
    } else if (
      pendingItems.length > 0 &&
      !pendingItems.some((item) => item.purchase_order.id === activePoId)
    ) {
      setActivePoId(pendingItems[0].purchase_order.id);
    }
  }, [selectedPoId, pendingItems, activePoId]);

  const activeItem =
    pendingItems.find((item) => item.purchase_order.id === activePoId) || pendingItems[0] || null;

  const formatUserLabel = (userId?: string | null) => {
    if (!userId) return 'Unassigned';
    const match = eligibleApprovers.find((a) => a.user_id === userId);
    return match ? match.label : `User ${userId.slice(0, 8)}`;
  };

  const handleOpenDecision = (mode: 'approve' | 'reject' | 'changes') => {
    setDecisionMode(mode);
    setDecisionInput('');
    setActionError(null);
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItem || submitting) return;

    const poId = activeItem.purchase_order.id;
    const trimmed = decisionInput.trim();
    if ((decisionMode === 'reject' || decisionMode === 'changes') && trimmed.length < 3) {
      setActionError('Please enter a reason of at least 3 characters.');
      return;
    }

    setSubmitting(true);
    setActionError(null);
    try {
      if (decisionMode === 'approve') {
        await (onApprovePo ? onApprovePo(poId, trimmed || undefined) : approvePoApi(poId, trimmed || undefined));
      } else if (decisionMode === 'reject') {
        await (onRejectPo ? onRejectPo(poId, trimmed) : rejectPoApi(poId, trimmed));
      } else if (decisionMode === 'changes') {
        await (onRequestChangesPo
          ? onRequestChangesPo(poId, trimmed)
          : requestChangesPoApi(poId, trimmed));
      }
      setDecisionMode(null);
      setDecisionInput('');
      if (onRefresh) await onRefresh();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to record approval decision.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleHistory = async () => {
    if (!activeItem) return;
    if (historyOpen) {
      setHistoryOpen(false);
      return;
    }
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const loader = onLoadHistory || getPoApprovalHistoryApi;
      const res = await loader(activeItem.purchase_order.id);
      setHistoryData(res);
    } catch {
      setHistoryData(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  if (loading && pendingItems.length === 0) {
    return (
      <div className="bg-surface-container-lowest rounded-xl p-10 text-center shadow-xs">
        <p className="text-[14px] text-secondary">Loading pending Purchase Order approvals...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-rose-500/10 border border-rose-500/30 rounded-xl p-6 flex items-center justify-between gap-4">
        <div className="text-[13px] text-rose-900">{error}</div>
        {onRefresh && (
          <button
            type="button"
            onClick={() => onRefresh()}
            className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-[12px] font-semibold cursor-pointer"
          >
            Retry
          </button>
        )}
      </div>
    );
  }

  if (pendingItems.length === 0) {
    return (
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-10 text-center max-w-2xl mx-auto shadow-xs">
        <div className="w-14 h-14 rounded-2xl bg-primary-fixed/40 text-primary flex items-center justify-center mx-auto mb-4">
          <ShieldCheck className="w-7 h-7" />
        </div>
        <h3 className="text-lg font-semibold text-on-surface">No Pending Purchase Order Approvals</h3>
        <p className="text-sm text-secondary mt-2 max-w-md mx-auto">
          Purchase Orders generated from evaluated quotations or resubmitted after requested changes will appear here for approver decision.
        </p>
      </div>
    );
  }

  const po = activeItem.purchase_order;
  const lineItems = Array.isArray(po.line_items) ? po.line_items : [];
  const prBudget =
    activeItem.purchase_request_budget !== null && activeItem.purchase_request_budget !== undefined
      ? Number(activeItem.purchase_request_budget)
      : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Queue Sidebar */}
      <div className="lg:col-span-4 bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden">
        <div className="px-4 py-3 bg-surface-container-low flex items-center justify-between">
          <span className="text-[12px] font-semibold uppercase tracking-wider text-secondary">
            Pending PO Queue ({pendingItems.length})
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={() => onRefresh()}
              className="p-1 rounded hover:bg-surface-container text-secondary cursor-pointer"
              title="Refresh Queue"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="divide-y divide-surface-container-low">
          {pendingItems.map((item) => {
            const selected = item.purchase_order.id === po.id;
            return (
              <button
                key={item.approval_id}
                type="button"
                onClick={() => {
                  setActivePoId(item.purchase_order.id);
                  setHistoryOpen(false);
                  setHistoryData(null);
                }}
                className={`w-full text-left p-4 transition-colors cursor-pointer ${
                  selected ? 'bg-primary-fixed/30' : 'hover:bg-surface-container-low/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[13px] font-semibold text-primary">
                    {item.purchase_order.po_number}
                  </span>
                  <span className="text-[11px] font-mono text-secondary">
                    Cycle #{item.cycle_number}
                  </span>
                </div>
                <div className="text-[13px] font-semibold text-on-surface mt-0.5 truncate">
                  {item.supplier_name || item.purchase_order.supplier_name || 'Supplier'}
                </div>
                <div className="text-[12px] text-secondary truncate">
                  {item.purchase_request_title || item.purchase_order.purchase_request_title || 'Purchase Request'}
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px]">
                  <span className="font-mono font-semibold text-on-surface">
                    {item.purchase_order.currency} {Number(item.purchase_order.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                  {item.can_current_user_decide ? (
                    <span className="text-emerald-700 font-semibold">Action Required</span>
                  ) : (
                    <span className="text-amber-700 font-medium">Blocked / Read-Only</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right PO Detail & Decision Workbench */}
      <div className="lg:col-span-8 space-y-5">
        <div className="bg-surface-container-lowest rounded-xl p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-surface-container-low pb-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[20px] font-semibold text-on-surface font-mono">
                  {po.po_number}
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-800 border border-amber-500/30">
                  <Clock className="w-3 h-3" />
                  Pending Approval (Cycle #{activeItem.cycle_number})
                </span>
                {(po.revision_number ?? 1) > 1 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed text-primary">
                    Rev #{po.revision_number}
                  </span>
                )}
              </div>
              <p className="text-[13px] text-secondary mt-1">
                {activeItem.purchase_request_title || po.purchase_request_title || 'Linked Requisition'}
                {activeItem.rfq_number ? ` • ${activeItem.rfq_number}` : ''}
              </p>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-[11px] uppercase tracking-wider text-secondary">PO Total</div>
              <div className="text-[22px] font-mono font-bold text-primary">
                {po.currency} {Number(po.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </div>
              {prBudget !== null && (
                <div className="text-[12px] text-secondary">
                  PR Budget: {po.currency} {prBudget.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </div>
              )}
            </div>
          </div>

          {!activeItem.can_current_user_decide && activeItem.blocked_reason && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center gap-2.5 text-[13px] text-amber-900">
              <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700" />
              <span>{activeItem.blocked_reason}</span>
            </div>
          )}

          {/* Commercial, Supplier & Governance Metadata */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13px]">
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-[11px] uppercase text-secondary block">Supplier</span>
              <span className="font-semibold text-on-surface">
                {activeItem.supplier_name || po.supplier_name || 'Supplier'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-[11px] uppercase text-secondary block">Delivery &amp; Terms</span>
              <span className="font-medium text-on-surface">
                {po.delivery_days ? `${po.delivery_days} days` : 'Standard'} • {po.payment_terms || 'Standard'}
              </span>
            </div>
            <div className="p-3 rounded-lg bg-surface-container-low">
              <span className="text-[11px] uppercase text-secondary block">Assigned Approver</span>
              <span className="font-semibold text-on-surface">
                {formatUserLabel(activeItem.assigned_to_user_id || po.assigned_approver_id)}
              </span>
            </div>
          </div>

          {/* Quotation Evaluation & Technical Compliance Summary */}
          <div className="p-4 rounded-lg border border-outline-variant/30 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                <FileCheck2 className="w-4 h-4 text-primary" />
                <span>Evaluation &amp; Compliance Context</span>
              </div>
              <div className="flex items-center gap-3 text-[12px]">
                {activeItem.quotation_rank !== null && activeItem.quotation_rank !== undefined && (
                  <span className="px-2 py-0.5 rounded bg-primary-fixed text-primary font-semibold">
                    Rank #{activeItem.quotation_rank}
                  </span>
                )}
                {activeItem.quotation_score !== null && activeItem.quotation_score !== undefined && (
                  <span className="font-mono font-semibold text-on-surface">
                    Score: {Number(activeItem.quotation_score).toFixed(1)}
                  </span>
                )}
                {activeItem.quotation_compliance_status && (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-800 font-semibold capitalize">
                    {activeItem.quotation_compliance_status.replace(/_/g, ' ')}
                  </span>
                )}
              </div>
            </div>
            {activeItem.comments && (
              <p className="text-[12px] text-secondary">
                Submission Note: {activeItem.comments}
              </p>
            )}
          </div>

          {/* PO Line Items */}
          {lineItems.length > 0 && (
            <div>
              <h3 className="text-[12px] font-semibold uppercase tracking-wider text-secondary mb-2">
                PO Line Items ({lineItems.length})
              </h3>
              <div className="rounded-lg border border-outline-variant/30 overflow-hidden">
                <table className="w-full text-left text-[12px]">
                  <thead className="bg-surface-container-low text-secondary uppercase text-[10px]">
                    <tr>
                      <th className="py-2 px-3">Item</th>
                      <th className="py-2 px-3 text-right">Qty</th>
                      <th className="py-2 px-3 text-right">Unit Price</th>
                      <th className="py-2 px-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container-low">
                    {lineItems.map((li: any, idx: number) => (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-medium text-on-surface">
                          {li.product_name || 'Line Item'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          {li.quantity} {li.unit || 'units'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
                          {Number(li.unit_price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-semibold">
                          {Number(li.line_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Governance Actions */}
          <div className="pt-2 border-t border-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleHistory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-[12px] font-medium text-on-surface cursor-pointer"
              >
                <History className="w-3.5 h-3.5" />
                <span>{historyOpen ? 'Hide Timeline' : 'Approval History'}</span>
              </button>
              {onNavigateToPo && (
                <button
                  type="button"
                  onClick={() => onNavigateToPo(po.po_number)}
                  className="px-3 py-1.5 rounded-lg text-[12px] font-medium text-primary hover:bg-surface-container-low cursor-pointer"
                >
                  Open in PO Registry
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!activeItem.can_current_user_decide || submitting}
                onClick={() => handleOpenDecision('reject')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-rose-500/40 text-rose-700 hover:bg-rose-500/10 text-[13px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>Reject</span>
              </button>
              <button
                type="button"
                disabled={!activeItem.can_current_user_decide || submitting}
                onClick={() => handleOpenDecision('changes')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-orange-500/40 text-orange-800 hover:bg-orange-500/10 text-[13px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                <AlertTriangle className="w-4 h-4" />
                <span>Request Changes</span>
              </button>
              <button
                type="button"
                disabled={!activeItem.can_current_user_decide || submitting}
                onClick={() => handleOpenDecision('approve')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary hover:bg-primary-container text-[13px] font-semibold disabled:opacity-45 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Approve PO</span>
              </button>
            </div>
          </div>

          {historyOpen && (
            <div className="pt-3 border-t border-surface-container-low space-y-2 text-[12px]">
              <div className="font-semibold text-secondary uppercase tracking-wider text-[11px]">
                Approval &amp; Audit Timeline
              </div>
              {historyLoading && <p className="text-secondary">Loading history...</p>}
              {!historyLoading && historyData && (
                <div className="space-y-1.5">
                  {historyData.audit_events.map((ev) => (
                    <div key={ev.id} className="p-2.5 rounded bg-surface-container-low flex justify-between gap-3">
                      <div>
                        <span className="font-semibold text-on-surface">
                          {formatAuditActionLabel(ev.action)}
                        </span>
                        <span className="text-secondary ml-2">
                          ({ev.actor_role || 'system'})
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-secondary">
                        {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Confirmation / Reason Modal */}
      {decisionMode && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmDecision}
            className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                {decisionMode === 'approve'
                  ? `Confirm Approval — ${po.po_number}`
                  : decisionMode === 'reject'
                  ? `Reject PO — ${po.po_number}`
                  : `Request Changes — ${po.po_number}`}
              </h3>
              <button
                type="button"
                onClick={() => setDecisionMode(null)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[13px] text-secondary">
                {decisionMode === 'approve'
                  ? `Authorizing ${po.po_number} moves it to Approved & Issued for ${po.currency} ${Number(po.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}.`
                  : decisionMode === 'reject'
                  ? 'Provide a clear reason for rejecting this Purchase Order (mandatory).'
                  : 'Specify the required commercial or line-item revisions before resubmission (mandatory).'}
              </p>

              {actionError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">
                  {actionError}
                </div>
              )}

              <textarea
                rows={3}
                value={decisionInput}
                onChange={(e) => setDecisionInput(e.target.value)}
                required={decisionMode !== 'approve'}
                placeholder={
                  decisionMode === 'approve'
                    ? 'Optional approval comments...'
                    : 'Enter detailed reason (minimum 3 characters)...'
                }
                className="w-full p-3 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]"
              />
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setDecisionMode(null)}
                className="px-3.5 py-1.5 rounded-lg text-[13px] font-medium text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  (decisionMode !== 'approve' && decisionInput.trim().length < 3)
                }
                className={`px-4 py-1.5 rounded-lg text-[13px] font-semibold text-white disabled:opacity-45 cursor-pointer ${
                  decisionMode === 'reject'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : decisionMode === 'changes'
                    ? 'bg-orange-600 hover:bg-orange-700'
                    : 'bg-primary hover:bg-primary-container'
                }`}
              >
                {submitting
                  ? 'Submitting...'
                  : decisionMode === 'approve'
                  ? 'Confirm & Approve PO'
                  : decisionMode === 'reject'
                  ? 'Confirm Rejection'
                  : 'Submit Change Request'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
