import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BellRing,
  CheckCircle2,
  Clock,
  Eye,
  FileSpreadsheet,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Send,
  XCircle,
} from 'lucide-react';
import {
  addRfqInvitationsApi,
  closeRfqApi,
  getRfqApi,
  listRfqsApi,
  publishRfqApi,
  remindRfqInvitationApi,
} from '../lib/api-client';
import { computeInvitationProgress } from '../lib/rfq-portal-helpers';
import {
  AppView,
  PurchaseRequest,
  RFQDetailRecord,
  RFQInvitation,
  RFQRecord,
  Supplier,
} from '../types/procurement';
import { CreateRFQModal } from './CreateRFQModal';

export interface RFQsViewProps {
  purchaseRequests: PurchaseRequest[];
  suppliers: Supplier[];
  onNavigate: (view: AppView, targetId?: string) => void;
  onRefreshTenantData?: () => void;
}

export function getInvitationStatusBadge(status: string) {
  switch (status) {
    case 'submitted':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 border border-emerald-500/20">
          <CheckCircle2 className="w-3 h-3" />
          <span>Submitted</span>
        </span>
      );
    case 'viewed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-700 border border-blue-500/20">
          <Eye className="w-3 h-3" />
          <span>Viewed</span>
        </span>
      );
    case 'sent':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-fixed/40 text-primary">
          <Mail className="w-3 h-3" />
          <span>Sent</span>
        </span>
      );
    case 'delivery_failed':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-error-container/30 text-error border border-error-container">
          <AlertCircle className="w-3 h-3" />
          <span>Delivery Failed</span>
        </span>
      );
    case 'declined':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-container text-secondary">
          <XCircle className="w-3 h-3" />
          <span>Declined</span>
        </span>
      );
    case 'expired':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/10 text-amber-700">
          <Clock className="w-3 h-3" />
          <span>Expired</span>
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-container text-secondary">
          <span>{status}</span>
        </span>
      );
  }
}

export const RFQInvitationsPanel: React.FC<{
  rfq: RFQDetailRecord;
  remindingId: string | null;
  onRemind: (invitationId: string) => void;
}> = ({ rfq, remindingId, onRemind }) => {
  const progress = computeInvitationProgress(rfq.invitations || []);
  const canRemindRfq = rfq.status === 'published';

  return (
    <div className="space-y-4">
      {/* Response Progress Bar */}
      <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/20 space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-on-surface">
            Supplier Response Progress ({progress.submitted} of {progress.total} Submitted)
          </span>
          <div className="flex items-center gap-3 text-[11px] text-secondary">
            <span>Viewed: {progress.viewed}</span>
            <span>Sent: {progress.sent}</span>
            {progress.failed > 0 && (
              <span className="text-error font-semibold">Failed: {progress.failed}</span>
            )}
            <span>Declined: {progress.declined}</span>
          </div>
        </div>
        <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
          <div
            className="h-full bg-emerald-600 transition-all"
            style={{
              width: `${progress.total > 0 ? Math.round((progress.submitted / progress.total) * 100) : 0}%`,
            }}
          />
        </div>
      </div>

      {/* Invitations Table */}
      <div className="overflow-x-auto rounded-xl border border-outline-variant/30">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-surface-container-low text-secondary text-[11px] font-semibold uppercase tracking-wider border-b border-outline-variant/30">
              <th className="py-2.5 px-3">Supplier</th>
              <th className="py-2.5 px-3">Status</th>
              <th className="py-2.5 px-3">Email Delivery</th>
              <th className="py-2.5 px-3">Reminders</th>
              <th className="py-2.5 px-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-variant/20 bg-surface-container-lowest">
            {rfq.invitations.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-secondary">
                  No approved suppliers invited yet.
                </td>
              </tr>
            ) : (
              rfq.invitations.map((inv: RFQInvitation) => {
                const canRemindInv =
                  canRemindRfq &&
                  !['submitted', 'declined', 'expired', 'revoked'].includes(inv.status);

                return (
                  <tr key={inv.id} className="hover:bg-surface-container-low/40">
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-on-surface block">
                        {inv.supplier_name || 'Approved Supplier'}
                      </span>
                      <span className="text-[11px] text-secondary">{inv.supplier_email}</span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {getInvitationStatusBadge(inv.status)}
                    </td>
                    <td className="py-2.5 px-3 text-[11px]">
                      {inv.last_email_status === 'failed' ? (
                        <span className="text-error block max-w-[220px]" title={inv.last_email_error || ''}>
                          Failed: {inv.last_email_error || 'Delivery error'}
                        </span>
                      ) : inv.last_email_status === 'sent' ? (
                        <span className="text-emerald-700">Delivered</span>
                      ) : (
                        <span className="text-secondary">Not dispatched</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-secondary whitespace-nowrap">
                      {inv.reminder_count || 0}
                      {inv.last_reminded_at && (
                        <span className="block text-[10px]">
                          {new Date(inv.last_reminded_at).toLocaleDateString()}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      {canRemindInv && (
                        <button
                          type="button"
                          onClick={() => onRemind(inv.id)}
                          disabled={remindingId === inv.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-container border border-outline-variant/40 text-on-surface hover:bg-surface-container-high text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <BellRing className="w-3 h-3 text-primary" />
                          <span>
                            {remindingId === inv.id
                              ? 'Sending...'
                              : inv.last_email_status === 'failed'
                              ? 'Retry Email'
                              : 'Send Reminder'}
                          </span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const RFQsView: React.FC<RFQsViewProps> = ({
  purchaseRequests,
  suppliers,
  onNavigate,
  onRefreshTenantData,
}) => {
  const [rfqs, setRfqs] = useState<RFQRecord[]>([]);
  const [selectedRfq, setSelectedRfq] = useState<RFQDetailRecord | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [addSupplierId, setAddSupplierId] = useState('');

  const loadRfqs = useCallback(async (keepSelectedId?: string) => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await listRfqsApi();
      setRfqs(res.items || []);
      const targetId = keepSelectedId || res.items?.[0]?.id;
      if (targetId) {
        setLoadingDetail(true);
        const detail = await getRfqApi(targetId);
        setSelectedRfq(detail);
      } else {
        setSelectedRfq(null);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load RFQs.');
    } finally {
      setLoadingList(false);
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    loadRfqs();
  }, [loadRfqs]);

  const handleSelectRfq = async (id: string) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await getRfqApi(id);
      setSelectedRfq(detail);
    } catch (err: any) {
      setError(err?.message || 'Failed to load RFQ details.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handlePublish = async (rfqId: string) => {
    setActionLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await publishRfqApi(rfqId);
      setSelectedRfq(res.rfq);
      setNotice(
        `${res.rfq.rfq_number} published: ${res.emails_sent} sent, ${res.emails_failed} failed.`
      );
      await loadRfqs(rfqId);
      if (onRefreshTenantData) onRefreshTenantData();
    } catch (err: any) {
      setError(err?.message || 'Failed to publish RFQ.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemind = async (invitationId: string) => {
    if (!selectedRfq) return;
    setRemindingId(invitationId);
    setError(null);
    setNotice(null);
    try {
      const res = await remindRfqInvitationApi(selectedRfq.id, invitationId);
      setNotice(
        res.email_sent
          ? `Reminder sent to ${res.invitation.supplier_name || res.invitation.supplier_email}.`
          : `Reminder failed: ${res.error}`
      );
      await handleSelectRfq(selectedRfq.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to send reminder.');
    } finally {
      setRemindingId(null);
    }
  };

  const handleCloseRfq = async (rfqId: string) => {
    setActionLoading(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await closeRfqApi(rfqId, 'Closed by procurement manager');
      setSelectedRfq(updated);
      setNotice(`${updated.rfq_number} closed.`);
      await loadRfqs(rfqId);
    } catch (err: any) {
      setError(err?.message || 'Failed to close RFQ.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleAddApprovedSupplier = async () => {
    if (!selectedRfq || !addSupplierId) return;
    setActionLoading(true);
    setError(null);
    try {
      await addRfqInvitationsApi(selectedRfq.id, [addSupplierId]);
      setAddSupplierId('');
      await handleSelectRfq(selectedRfq.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to invite supplier.');
    } finally {
      setActionLoading(false);
    }
  };

  const availableApprovedSuppliers = suppliers.filter(
    (s) =>
      (s.status || '').toLowerCase() === 'approved' &&
      Boolean(s.contactEmail && s.contactEmail.includes('@')) &&
      !(selectedRfq?.invitations || []).some((inv) => inv.supplier_id === s.id)
  );

  return (
    <div className="flex flex-col w-full space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Requests for Quotation (RFQs)
          </h1>
          <p className="text-[14px] text-secondary">
            Distribute RFQs to approved suppliers, monitor portal responses, and send reminders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadRfqs(selectedRfq?.id)}
            disabled={loadingList}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container-lowest border border-outline-variant/30 text-secondary hover:text-on-surface text-xs font-medium cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            disabled={purchaseRequests.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New RFQ</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-error-container/20 border border-error-container/50 text-error text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {rfqs.length === 0 && !loadingList ? (
        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center max-w-xl mx-auto space-y-3">
          <Send className="w-8 h-8 text-primary mx-auto" />
          <h3 className="text-base font-semibold text-on-surface">No RFQs Created Yet</h3>
          <p className="text-xs text-secondary">
            Create an RFQ from an approved Purchase Request to invite qualified suppliers.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left RFQ List */}
          <div className="lg:col-span-4 space-y-2">
            {rfqs.map((r) => {
              const isSelected = selectedRfq?.id === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleSelectRfq(r.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-surface-container-lowest border-primary shadow-xs'
                      : 'bg-surface-container-lowest border-outline-variant/30 hover:bg-surface-container-low/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-primary">
                      {r.rfq_number}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-surface-container text-on-surface uppercase">
                      {r.status}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-on-surface mt-1 truncate">{r.title}</h3>
                  <div className="flex items-center justify-between text-[11px] text-secondary mt-2">
                    <span>{r.invitation_count} invited</span>
                    <span>Due {new Date(r.submission_deadline).toLocaleDateString()}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right RFQ Detail */}
          <div className="lg:col-span-8">
            {loadingDetail || !selectedRfq ? (
              <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-12 text-center text-xs text-secondary">
                Loading RFQ details...
              </div>
            ) : (
              <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-6 shadow-xs space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-outline-variant/20 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-primary">
                        {selectedRfq.rfq_number}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container uppercase">
                        {selectedRfq.status}
                      </span>
                    </div>
                    <h2 className="text-lg font-semibold text-on-surface mt-1">
                      {selectedRfq.title}
                    </h2>
                    <p className="text-xs text-secondary mt-0.5">
                      Qty: {selectedRfq.quantity} {selectedRfq.unit || 'units'} · Deadline:{' '}
                      {new Date(selectedRfq.submission_deadline).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedRfq.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handlePublish(selectedRfq.id)}
                        disabled={actionLoading || selectedRfq.invitations.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Publish RFQ</span>
                      </button>
                    )}

                    {['draft', 'published'].includes(selectedRfq.status) && (
                      <button
                        type="button"
                        onClick={() => handleCloseRfq(selectedRfq.id)}
                        disabled={actionLoading}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container border border-outline-variant/40 text-on-surface text-xs font-semibold hover:bg-surface-container-high cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Close RFQ</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onNavigate('quotations', selectedRfq.purchase_request_id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tertiary-fixed text-on-tertiary-fixed text-xs font-semibold cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      <span>Compare Quotations</span>
                    </button>
                  </div>
                </div>

                {/* Add approved supplier while draft */}
                {selectedRfq.status === 'draft' && (
                  <div className="flex flex-wrap items-center gap-2 bg-surface-container-low p-3 rounded-xl border border-outline-variant/20 text-xs">
                    <select
                      value={addSupplierId}
                      onChange={(e) => setAddSupplierId(e.target.value)}
                      className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-surface-container-lowest border border-outline-variant/40 text-on-surface"
                    >
                      <option value="">Select approved supplier to invite...</option>
                      {availableApprovedSuppliers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.contactEmail})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleAddApprovedSupplier}
                      disabled={!addSupplierId || actionLoading}
                      className="px-3.5 py-1.5 rounded-lg bg-primary text-on-primary font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Add Supplier
                    </button>
                  </div>
                )}

                <RFQInvitationsPanel
                  rfq={selectedRfq}
                  remindingId={remindingId}
                  onRemind={handleRemind}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <CreateRFQModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        purchaseRequests={purchaseRequests}
        suppliers={suppliers}
        onCreated={(rfq, msg) => {
          if (msg) setNotice(msg);
          loadRfqs(rfq.id);
          if (onRefreshTenantData) onRefreshTenantData();
        }}
      />
    </div>
  );
};
