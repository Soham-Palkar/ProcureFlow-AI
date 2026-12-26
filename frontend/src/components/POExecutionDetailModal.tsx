import React, { useState } from 'react';
import {
  CheckCircle2,
  FileDown,
  FileText,
  History,
  MailCheck,
  PackageCheck,
  RefreshCw,
  Send,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { POExecutionOverviewResponse, PurchaseOrder } from '../types/procurement';
import {
  canCancelPo,
  canConfirmPoDelivery,
  canDispatchPo,
  canGeneratePoPdf,
  canReconcilePoDispatch,
  canRetryPoDispatch,
  formatAuditActionLabel,
  getAcknowledgementStatusBadgeMeta,
  getApprovalStatusBadgeMeta,
  getDispatchStatusBadgeMeta,
} from '../utils/poApprovalUtils';

export type POExecutionTab =
  | 'overview'
  | 'document'
  | 'dispatch'
  | 'acknowledgement'
  | 'shipment'
  | 'timeline';

interface POExecutionDetailModalProps {
  po: PurchaseOrder;
  overview: POExecutionOverviewResponse | null;
  loading: boolean;
  error: string | null;
  currentRole?: string | null;
  busyAction: string | null;
  onClose: () => void;
  onRefresh: () => void;
  onGeneratePdf: () => void;
  onDownloadPdf: () => void;
  onRequestDispatch: (isRetry: boolean) => void;
  onRequestReconcile?: () => void;
  onRequestConfirmDelivery: () => void;
  onRequestCancelPo: () => void;
}

const TABS: Array<{ key: POExecutionTab; label: string }> = [
  { key: 'overview', label: 'Overview' },
  { key: 'document', label: 'PO Document' },
  { key: 'dispatch', label: 'Dispatch History' },
  { key: 'acknowledgement', label: 'Acknowledgement' },
  { key: 'shipment', label: 'Shipment & Delivery' },
  { key: 'timeline', label: 'Activity Timeline' },
];

export const POExecutionDetailModal: React.FC<POExecutionDetailModalProps> = ({
  po,
  overview,
  loading,
  error,
  currentRole = null,
  busyAction,
  onClose,
  onRefresh,
  onGeneratePdf,
  onDownloadPdf,
  onRequestDispatch,
  onRequestReconcile,
  onRequestConfirmDelivery,
  onRequestCancelPo,
}) => {
  const [activeTab, setActiveTab] = useState<POExecutionTab>('overview');

  const livePo = overview?.purchase_order;
  const approvalMeta = getApprovalStatusBadgeMeta(po.approvalStatus);
  const dispatchMeta = getDispatchStatusBadgeMeta(livePo?.supplier_dispatch_status || po.supplierDispatchStatus);
  const ackMeta = getAcknowledgementStatusBadgeMeta(livePo?.acknowledgement_status || po.acknowledgementStatus);

  const showGenPdf = canGeneratePoPdf(currentRole, po);
  const hasDoc = Boolean(po.currentDocumentId || (overview?.documents && overview.documents.length > 0));
  const showDispatch = canDispatchPo(currentRole, po);
  const showRetry = canRetryPoDispatch(currentRole, po);
  const showReconcile = canReconcilePoDispatch(currentRole, po);
  const showConfirmDelivery = canConfirmPoDelivery(currentRole, po);
  const showCancel = canCancelPo(currentRole, po);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-4xl bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 bg-surface-container-low flex items-center justify-between gap-4 shrink-0">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-[16px] font-semibold text-on-surface">
                {po.poNumber}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${approvalMeta.classes}`}>
                {approvalMeta.label}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${dispatchMeta.classes}`}>
                {dispatchMeta.label}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${ackMeta.classes}`}>
                {ackMeta.label}
              </span>
            </div>
            <p className="text-[12px] text-secondary mt-0.5">
              {po.supplierName} • {po.itemSummary} • Lifecycle: <strong>{po.status}</strong>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRefresh}
              className="p-1.5 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container cursor-pointer"
              title="Refresh execution data"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-secondary hover:text-on-surface cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="px-6 pt-2 border-b border-outline-variant/30 flex flex-wrap gap-1 shrink-0 bg-surface-container-low/50">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-2 text-[12px] font-medium border-b-2 transition-colors cursor-pointer ${
                activeTab === t.key
                  ? 'border-primary text-primary font-semibold'
                  : 'border-transparent text-secondary hover:text-on-surface'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4 text-[13px]">
          {loading && !overview && (
            <p className="text-secondary">Loading PO execution details...</p>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-800 text-[12px]">
              {error}
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] uppercase text-secondary block">Total Value</span>
                  <span className="font-mono font-semibold text-on-surface">
                    {po.currency || 'INR'} {po.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] uppercase text-secondary block">Revision</span>
                  <span className="font-semibold text-on-surface">#{po.revisionNumber ?? 1}</span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] uppercase text-secondary block">Expected Delivery</span>
                  <span className="font-medium text-on-surface">{po.expectedDelivery}</span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] uppercase text-secondary block">Payment Terms</span>
                  <span className="font-medium text-on-surface">{po.paymentTerms}</span>
                </div>
              </div>

              {po.cancellationReason && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-900">
                  <strong className="block text-[11px] uppercase">Cancellation Reason</strong>
                  {po.cancellationReason}
                </div>
              )}

              {Array.isArray(po.lineItems) && po.lineItems.length > 0 && (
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
                      {po.lineItems.map((li: any, idx: number) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 font-medium">{li.product_name || 'Line Item'}</td>
                          <td className="py-2 px-3 text-right font-mono">{li.quantity} {li.unit || 'units'}</td>
                          <td className="py-2 px-3 text-right font-mono">{Number(li.unit_price || 0).toFixed(2)}</td>
                          <td className="py-2 px-3 text-right font-mono font-semibold">{Number(li.line_total || 0).toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'document' && (
            <div className="space-y-3">
              {(!overview?.documents || overview.documents.length === 0) ? (
                <div className="p-6 rounded-lg bg-surface-container-low text-center space-y-2">
                  <FileText className="w-6 h-6 text-secondary mx-auto" />
                  <p className="font-semibold text-on-surface">No Official PO PDF Generated Yet</p>
                  <p className="text-[12px] text-secondary">
                    Generate the official supplier-facing PDF for the current approved revision before dispatching.
                  </p>
                </div>
              ) : (
                overview.documents.map((doc) => (
                  <div key={doc.id} className="p-4 rounded-lg bg-surface-container-low flex items-center justify-between gap-3">
                    <div>
                      <div className="font-mono font-semibold text-on-surface">{doc.file_name}</div>
                      <div className="text-[11px] text-secondary">
                        Revision #{doc.revision_number} • {(doc.file_size_bytes / 1024).toFixed(1)} KB • SHA-256: {doc.sha256_checksum.slice(0, 12)}…
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={onDownloadPdf}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-[12px] font-semibold cursor-pointer"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      <span>Download PDF</span>
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'dispatch' && (
            <div className="space-y-4">
              {(!overview?.dispatches || overview.dispatches.length === 0) ? (
                <div className="p-6 rounded-lg bg-surface-container-low text-center">
                  <p className="text-secondary">This Purchase Order has not been dispatched to the supplier yet.</p>
                </div>
              ) : (
                <>
                  {overview.dispatches.map((d) => (
                    <div key={d.id} className="p-4 rounded-lg bg-surface-container-low space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-on-surface">
                          Revision #{d.revision_number} • Recipient: {d.recipient_email}
                        </span>
                        <span className="text-[11px] font-semibold uppercase">{d.dispatch_status}</span>
                      </div>
                      <div className="text-[12px] text-secondary">
                        Attempts: {d.attempt_count} • Provider: {d.provider || 'N/A'}
                        {d.sent_at && ` • Provider Accepted: ${new Date(d.sent_at).toLocaleString()}`}
                      </div>
                      {d.error_message && (
                        <div className="text-[12px] text-rose-700 mt-1">
                          Failure ({d.failure_category || 'error'}): {d.error_message}
                        </div>
                      )}
                    </div>
                  ))}
                  {overview.dispatch_attempts.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[11px] uppercase font-semibold text-secondary">Attempt Log</h4>
                      {overview.dispatch_attempts.map((a) => (
                        <div key={a.id} className="p-2.5 rounded border border-outline-variant/30 flex justify-between text-[12px]">
                          <span>
                            Attempt #{a.attempt_number} ({a.provider}) → {a.status}
                            {a.error_message ? ` — ${a.error_message}` : ''}
                          </span>
                          <span className="font-mono text-[11px] text-secondary">
                            {a.attempted_at ? new Date(a.attempted_at).toLocaleString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === 'acknowledgement' && (
            <div className="space-y-3">
              {(!overview?.acknowledgements || overview.acknowledgements.length === 0) ? (
                <div className="p-6 rounded-lg bg-surface-container-low text-center">
                  <p className="text-secondary">Awaiting supplier acknowledgement via the secure supplier portal.</p>
                </div>
              ) : (
                overview.acknowledgements.map((ack) => (
                  <div key={ack.id} className="p-4 rounded-lg bg-surface-container-low space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold capitalize">
                        {ack.status.replace(/_/g, ' ')} (Revision #{ack.revision_number})
                      </span>
                      <span className="text-[11px] text-secondary font-mono">
                        {ack.acknowledged_at ? new Date(ack.acknowledged_at).toLocaleString() : ''}
                      </span>
                    </div>
                    {ack.supplier_reference && <div className="text-[12px]">Supplier Ref: {ack.supplier_reference}</div>}
                    {ack.reason && <div className="text-[12px] text-rose-800">Issue Reason: {ack.reason}</div>}
                    {ack.comments && <div className="text-[12px] text-secondary">Comments: {ack.comments}</div>}
                  </div>
                ))
              )}
            </div>
          )}

          {activeTab === 'shipment' && (
            <div className="space-y-4">
              {(!overview?.shipments || overview.shipments.length === 0) ? (
                <div className="p-6 rounded-lg bg-surface-container-low text-center">
                  <Truck className="w-6 h-6 text-secondary mx-auto mb-1" />
                  <p className="text-secondary">No shipment details submitted yet.</p>
                </div>
              ) : (
                overview.shipments.map((s) => (
                  <div key={s.id} className="p-4 rounded-lg bg-surface-container-low space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold">{s.carrier} — {s.tracking_number}</span>
                      <span className="text-[11px] font-semibold uppercase">{s.status.replace(/_/g, ' ')}</span>
                    </div>
                    <div className="text-[12px] text-secondary">
                      Ref: {s.shipment_reference}
                      {s.estimated_delivery_date && ` • ETA: ${new Date(s.estimated_delivery_date).toLocaleDateString()}`}
                      {s.supporting_document_name && ` • Doc: ${s.supporting_document_name}`}
                    </div>
                    {s.shipment_notes && <p className="text-[12px]">{s.shipment_notes}</p>}
                  </div>
                ))
              )}

              {overview?.delivery_confirmations && overview.delivery_confirmations.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] uppercase font-semibold text-secondary">Delivery Confirmations</h4>
                  {overview.delivery_confirmations.map((c) => (
                    <div key={c.id} className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 text-[12px]">
                      <div className="flex justify-between font-semibold">
                        <span className="capitalize">{c.source.replace(/_/g, ' ')}</span>
                        <span>{new Date(c.delivery_date).toLocaleDateString()}</span>
                      </div>
                      {c.received_quantity && <div>Received Qty: {c.received_quantity}</div>}
                      {c.notes && <div className="text-secondary">{c.notes}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'timeline' && (
            <div className="space-y-2">
              {(!overview?.audit_events || overview.audit_events.length === 0) ? (
                <p className="text-secondary">No lifecycle audit events recorded yet.</p>
              ) : (
                overview.audit_events.map((ev) => (
                  <div key={ev.id} className="p-3 rounded-lg border border-outline-variant/30 flex justify-between gap-3">
                    <div>
                      <div className="font-semibold text-on-surface">{formatAuditActionLabel(ev.action)}</div>
                      <div className="text-[11px] text-secondary">
                        Actor: {ev.actor_role || 'system'}
                        {ev.previous_status || ev.new_status ? ` • ${ev.previous_status || 'init'} → ${ev.new_status || 'same'}` : ''}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-secondary whitespace-nowrap">
                      {ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* Footer Execution Actions */}
        <div className="px-6 py-3 bg-surface-container-low flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            {showGenPdf && !hasDoc && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onGeneratePdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-on-surface text-[12px] font-semibold hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{busyAction === 'pdf' ? 'Generating PDF...' : 'Generate Official PDF'}</span>
              </button>
            )}
            {hasDoc && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container text-on-surface text-[12px] font-semibold hover:bg-surface-container-high cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>Download PDF</span>
              </button>
            )}
            {showDispatch && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => onRequestDispatch(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-[12px] font-semibold hover:bg-primary-container cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Dispatch to Supplier</span>
              </button>
            )}
            {showRetry && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => onRequestDispatch(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-[12px] font-semibold hover:bg-amber-700 cursor-pointer disabled:opacity-50"
              >
                <MailCheck className="w-3.5 h-3.5" />
                <span>Retry Failed Dispatch</span>
              </button>
            )}
            {showReconcile && onRequestReconcile && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onRequestReconcile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 text-white text-[12px] font-semibold hover:bg-amber-800 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reconcile Dispatch</span>
              </button>
            )}
            {showConfirmDelivery && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onRequestConfirmDelivery}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
              >
                <PackageCheck className="w-3.5 h-3.5" />
                <span>Confirm Delivery</span>
              </button>
            )}
            {showCancel && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={onRequestCancelPo}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-700 text-[12px] font-semibold hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Cancel PO</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-surface-container text-[12px] font-semibold text-on-surface cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
