import React, { useMemo, useState } from 'react';
import {
  ShoppingBag,
  Truck,
  CheckCircle2,
  FileDown,
  Eye,
  X,
  Clock,
  UserCheck,
  History,
  RotateCcw,
  AlertTriangle,
  ShieldAlert,
  Ban,
  Send,
  FileText,
  PackageCheck,
  MailCheck,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  EligibleApprover,
  POApprovalHistoryResponse,
  POConfirmDeliveryPayload,
  POExecutionOverviewResponse,
  POLineItemPayload,
  POResubmitPayload,
  PurchaseOrder,
} from '../types/procurement';
import {
  assignPoApproverApi,
  cancelPoApi,
  confirmPoDeliveryApi,
  dispatchPoApi,
  downloadPoPdfBlobApi,
  generatePoPdfApi,
  getPoApprovalHistoryApi,
  getPoExecutionOverviewApi,
  reconcilePoDispatchApi,
  resubmitPoApi,
  retryPoDispatchApi,
} from '../lib/api-client';
import {
  POApprovalFilter,
  calculatePoLineItemsTotal,
  canAssignPoApprover,
  canConfirmPoDelivery,
  canDispatchPo,
  canGeneratePoPdf,
  canReconcilePoDispatch,
  canResubmitPo,
  canRetryPoDispatch,
  filterPurchaseOrdersByApprovalStatus,
  formatAuditActionLabel,
  getAcknowledgementStatusBadgeMeta,
  getApprovalStatusBadgeMeta,
  getDispatchStatusBadgeMeta,
  getPoDecisionEligibility,
} from '../utils/poApprovalUtils';
import { POExecutionDetailModal } from './POExecutionDetailModal';

interface PurchaseOrdersViewProps {
  orders: PurchaseOrder[];
  highlightedPo?: string;
  onUpdatePoStatus: (poNumber: string, status: PurchaseOrder['status']) => void;
  currentUserId?: string | null;
  currentRole?: string | null;
  eligibleApprovers?: EligibleApprover[];
  onRefreshOrders?: () => Promise<void> | void;
  onReviewApproval?: (po: PurchaseOrder) => void;
  onNotify?: (message: string) => void;
  onLoadApprovalHistory?: (poId: string) => Promise<POApprovalHistoryResponse>;
  onAssignApprover?: (poId: string, approverUserId: string) => Promise<any>;
  onResubmitPo?: (poId: string, payload: POResubmitPayload) => Promise<any>;
  onLoadExecutionOverview?: (poId: string) => Promise<POExecutionOverviewResponse>;
}

const FILTER_TABS: Array<{ key: POApprovalFilter; label: string }> = [
  { key: 'all', label: 'All POs' },
  { key: 'pending_approval', label: 'Pending Approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'changes_requested', label: 'Changes Requested' },
  { key: 'awaiting_dispatch', label: 'Awaiting Dispatch' },
  { key: 'dispatched', label: 'Dispatched' },
  { key: 'awaiting_acknowledgement', label: 'Awaiting Ack' },
  { key: 'acknowledged', label: 'Acknowledged' },
  { key: 'in_transit', label: 'In Transit' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'failed_dispatch', label: 'Failed Dispatch' },
  { key: 'cancelled', label: 'Cancelled' },
];

export const PurchaseOrdersView: React.FC<PurchaseOrdersViewProps> = ({
  orders,
  highlightedPo,
  onUpdatePoStatus,
  currentUserId = null,
  currentRole = null,
  eligibleApprovers = [],
  onRefreshOrders,
  onReviewApproval,
  onNotify,
  onLoadApprovalHistory,
  onAssignApprover,
  onResubmitPo,
  onLoadExecutionOverview,
}) => {
  const [statusFilter, setStatusFilter] = useState<POApprovalFilter>('all');
  const [inspectPo, setInspectPo] = useState<PurchaseOrder | null>(null);

  // Assign / Reassign Approver modal state
  const [assignTargetPo, setAssignTargetPo] = useState<PurchaseOrder | null>(null);
  const [selectedApproverId, setSelectedApproverId] = useState<string>('');
  const [assignLoading, setAssignLoading] = useState(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  // Resubmit PO modal state
  const [resubmitTargetPo, setResubmitTargetPo] = useState<PurchaseOrder | null>(null);
  const [resubmitDeliveryDays, setResubmitDeliveryDays] = useState<string>('');
  const [resubmitPaymentTerms, setResubmitPaymentTerms] = useState<string>('');
  const [resubmitNotes, setResubmitNotes] = useState<string>('');
  const [resubmitReasonNote, setResubmitReasonNote] = useState<string>('');
  const [resubmitApproverId, setResubmitApproverId] = useState<string>('');
  const [resubmitLineItems, setResubmitLineItems] = useState<POLineItemPayload[]>([]);
  const [resubmitLoading, setResubmitLoading] = useState(false);
  const [resubmitError, setResubmitError] = useState<string | null>(null);

  // Approval History timeline modal state
  const [historyPo, setHistoryPo] = useState<PurchaseOrder | null>(null);
  const [historyData, setHistoryData] = useState<POApprovalHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  // Phase 6.4 Execution Detail Modal + Action Modals
  const [execPo, setExecPo] = useState<PurchaseOrder | null>(null);
  const [execOverview, setExecOverview] = useState<POExecutionOverviewResponse | null>(null);
  const [execLoading, setExecLoading] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [dispatchConfirmState, setDispatchConfirmState] = useState<{
    po: PurchaseOrder;
    isRetry: boolean;
  } | null>(null);
  const [dispatchError, setDispatchError] = useState<string | null>(null);

  const [deliveryModalPo, setDeliveryModalPo] = useState<PurchaseOrder | null>(null);
  const [deliveryDate, setDeliveryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deliveryQty, setDeliveryQty] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  const [cancelModalPo, setCancelModalPo] = useState<PurchaseOrder | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelInTransitOverride, setCancelInTransitOverride] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [reconcileModalPo, setReconcileModalPo] = useState<PurchaseOrder | null>(null);
  const [reconcileOutcome, setReconcileOutcome] = useState<'confirm_sent' | 'confirm_failed'>('confirm_failed');
  const [reconcileMessageId, setReconcileMessageId] = useState('');
  const [reconcileNotes, setReconcileNotes] = useState('');
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  const filterCounts = useMemo(() => {
    const map = {} as Record<POApprovalFilter, number>;
    for (const tab of FILTER_TABS) {
      map[tab.key] = filterPurchaseOrdersByApprovalStatus(orders, tab.key).length;
    }
    return map;
  }, [orders]);

  const filteredOrders = useMemo(
    () => filterPurchaseOrdersByApprovalStatus(orders, statusFilter),
    [orders, statusFilter]
  );

  const approverLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of eligibleApprovers) {
      map.set(a.user_id, a.label);
    }
    return map;
  }, [eligibleApprovers]);

  const formatUserLabel = (userId?: string | null) => {
    if (!userId) return 'Unassigned';
    return approverLabelMap.get(userId) || `User ${userId.slice(0, 8)}`;
  };

  const notifyUser = (msg: string) => {
    if (onNotify) onNotify(msg);
  };

  const handleDownloadTextFallback = (po: PurchaseOrder) => {
    const content = [
      `PROCUREFLOW AI — PURCHASE ORDER SUMMARY`,
      `PO Number: ${po.poNumber}`,
      `Revision: ${po.revisionNumber ?? 1}`,
      `Linked Requisition: ${po.prId}`,
      `Supplier: ${po.supplierName}`,
      `Item: ${po.itemSummary} (${po.quantity})`,
      `Total Amount: ${po.currency || 'INR'} ${po.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      `Payment Terms: ${po.paymentTerms}`,
      `Approval Status: ${po.approvalStatus || 'approved'}`,
      `Lifecycle Status: ${po.status}`,
      `Issued Date: ${po.issuedDate}`,
      `Expected Delivery: ${po.expectedDelivery}`,
      po.notes ? `Notes: ${po.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${po.poNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadExecutionOverview = async (po: PurchaseOrder) => {
    setExecPo(po);
    setExecError(null);
    if (!po.id) {
      setExecError('Execution details require a persisted backend Purchase Order.');
      return;
    }
    setExecLoading(true);
    try {
      const loader = onLoadExecutionOverview || getPoExecutionOverviewApi;
      const res = await loader(po.id);
      setExecOverview(res);
    } catch (err: any) {
      setExecError(err?.message || 'Failed to load PO execution details.');
    } finally {
      setExecLoading(false);
    }
  };

  const handleGeneratePdf = async (po: PurchaseOrder) => {
    if (!po.id) return;
    setBusyAction('pdf');
    try {
      await generatePoPdfApi(po.id);
      notifyUser(`Official PDF generated for ${po.poNumber}.`);
      if (onRefreshOrders) await onRefreshOrders();
      if (execPo?.id === po.id) await loadExecutionOverview(po);
    } catch (err: any) {
      notifyUser(err?.message || 'Failed to generate PO PDF.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileModalPo?.id) return;
    setBusyAction('reconcile');
    setReconcileError(null);
    try {
      await reconcilePoDispatchApi(reconcileModalPo.id, {
        outcome: reconcileOutcome,
        ...(reconcileMessageId.trim() ? { provider_message_id: reconcileMessageId.trim() } : {}),
        notes: reconcileNotes.trim(),
      });
      notifyUser(`Dispatch reconciled for ${reconcileModalPo.poNumber}.`);
      setReconcileModalPo(null);
      if (onRefreshOrders) await onRefreshOrders();
      if (execPo?.id === reconcileModalPo.id) await loadExecutionOverview(reconcileModalPo);
    } catch (err: any) {
      setReconcileError(err?.message || 'Failed to reconcile dispatch.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadOfficialPdf = async (po: PurchaseOrder) => {
    if (!po.id) {
      handleDownloadTextFallback(po);
      return;
    }
    setBusyAction('download');
    try {
      const { blob, filename } = await downloadPoPdfBlobApi(po.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      notifyUser(err?.message || 'Official PDF not yet generated. Falling back to text summary.');
      handleDownloadTextFallback(po);
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDispatch = async () => {
    const poId = dispatchConfirmState?.po.id;
    if (!dispatchConfirmState || !poId) return;
    const { po, isRetry } = dispatchConfirmState;
    setBusyAction('dispatch');
    setDispatchError(null);
    try {
      const res = isRetry ? await retryPoDispatchApi(poId) : await dispatchPoApi(poId);
      if (res.dispatch.dispatch_status === 'sent') {
        notifyUser(`${po.poNumber} dispatched to ${res.dispatch.recipient_email}.`);
        setDispatchConfirmState(null);
      } else {
        setDispatchError(
          res.dispatch.error_message || `Dispatch failed (${res.dispatch.failure_category || 'provider_error'}).`
        );
      }
      if (onRefreshOrders) await onRefreshOrders();
      if (execPo?.id === po.id) await loadExecutionOverview(po);
    } catch (err: any) {
      setDispatchError(err?.message || 'Failed to dispatch Purchase Order.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDeliverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryModalPo?.id) return;
    setBusyAction('delivery');
    setDeliveryError(null);
    try {
      const payload: POConfirmDeliveryPayload = {
        ...(deliveryDate ? { delivery_date: new Date(deliveryDate).toISOString() } : {}),
        ...(deliveryQty.trim() ? { received_quantity: deliveryQty.trim() } : {}),
        ...(deliveryNotes.trim() ? { notes: deliveryNotes.trim() } : {}),
      };
      await confirmPoDeliveryApi(deliveryModalPo.id, payload);
      notifyUser(`${deliveryModalPo.poNumber} marked as Delivered.`);
      setDeliveryModalPo(null);
      setDeliveryQty('');
      setDeliveryNotes('');
      if (onRefreshOrders) await onRefreshOrders();
      if (execPo?.id === deliveryModalPo.id) await loadExecutionOverview(deliveryModalPo);
    } catch (err: any) {
      setDeliveryError(err?.message || 'Failed to confirm PO delivery.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmCancelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalPo?.id) return;
    setBusyAction('cancel');
    setCancelError(null);
    try {
      await cancelPoApi(cancelModalPo.id, {
        reason: cancelReason.trim(),
        override_in_transit: cancelInTransitOverride,
      });
      notifyUser(`${cancelModalPo.poNumber} has been Cancelled.`);
      setCancelModalPo(null);
      setCancelReason('');
      setCancelInTransitOverride(false);
      if (onRefreshOrders) await onRefreshOrders();
      if (execPo?.id === cancelModalPo.id) await loadExecutionOverview(cancelModalPo);
    } catch (err: any) {
      setCancelError(err?.message || 'Failed to cancel Purchase Order.');
    } finally {
      setBusyAction(null);
    }
  };

  const openAssignModal = (po: PurchaseOrder) => {
    const validCandidates = eligibleApprovers.filter((a) => a.user_id !== po.createdBy);
    setAssignTargetPo(po);
    setSelectedApproverId(
      (po.assignedApproverId && validCandidates.some((c) => c.user_id === po.assignedApproverId)
        ? po.assignedApproverId
        : validCandidates[0]?.user_id) || ''
    );
    setAssignError(null);
  };

  const handleConfirmAssign = async () => {
    if (!assignTargetPo?.id || !selectedApproverId) return;
    setAssignLoading(true);
    setAssignError(null);
    try {
      const executor = onAssignApprover || assignPoApproverApi;
      await executor(assignTargetPo.id, selectedApproverId);
      setAssignTargetPo(null);
      if (onRefreshOrders) await onRefreshOrders();
      notifyUser(`Approver updated for ${assignTargetPo.poNumber}.`);
    } catch (err: any) {
      setAssignError(err?.message || 'Failed to assign approver.');
    } finally {
      setAssignLoading(false);
    }
  };

  const openResubmitModal = (po: PurchaseOrder) => {
    setResubmitTargetPo(po);
    setResubmitDeliveryDays(po.deliveryDays !== null && po.deliveryDays !== undefined ? String(po.deliveryDays) : '');
    setResubmitPaymentTerms(po.paymentTerms || '');
    setResubmitNotes(po.notes || '');
    setResubmitReasonNote('');
    const validCandidates = eligibleApprovers.filter((a) => a.user_id !== po.createdBy);
    setResubmitApproverId(
      (po.assignedApproverId && validCandidates.some((c) => c.user_id === po.assignedApproverId)
        ? po.assignedApproverId
        : validCandidates[0]?.user_id) || ''
    );
    const mappedLines: POLineItemPayload[] = Array.isArray(po.lineItems)
      ? po.lineItems.map((item: any) => ({
          product_name: String(item.product_name || po.itemSummary || 'Item'),
          quantity: Math.max(1, Number(item.quantity || 1)),
          unit: String(item.unit || 'units'),
          unit_price: Number(item.unit_price || 0),
          currency: String(item.currency || po.currency || 'INR'),
          specifications: typeof item.specifications === 'object' && item.specifications ? item.specifications : {},
        }))
      : [];
    setResubmitLineItems(mappedLines);
    setResubmitError(null);
  };

  const handleConfirmResubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmitTargetPo?.id) return;
    setResubmitLoading(true);
    setResubmitError(null);
    try {
      const payload: POResubmitPayload = {
        ...(resubmitDeliveryDays.trim() ? { delivery_days: Number(resubmitDeliveryDays) } : {}),
        ...(resubmitPaymentTerms.trim() ? { payment_terms: resubmitPaymentTerms.trim() } : {}),
        notes: resubmitNotes.trim(),
        ...(resubmitReasonNote.trim() ? { resubmission_notes: resubmitReasonNote.trim() } : {}),
        ...(resubmitApproverId ? { approver_user_id: resubmitApproverId } : {}),
        ...(resubmitLineItems.length > 0 ? { line_items: resubmitLineItems } : {}),
      };
      const executor = onResubmitPo || resubmitPoApi;
      await executor(resubmitTargetPo.id, payload);
      setResubmitTargetPo(null);
      if (onRefreshOrders) await onRefreshOrders();
      notifyUser(`${resubmitTargetPo.poNumber} revised and resubmitted for approval.`);
    } catch (err: any) {
      setResubmitError(err?.message || 'Failed to resubmit Purchase Order.');
    } finally {
      setResubmitLoading(false);
    }
  };

  const openHistoryModal = async (po: PurchaseOrder) => {
    setHistoryPo(po);
    setHistoryData(null);
    setHistoryError(null);
    if (!po.id) {
      setHistoryError('Approval history is only available for backend-persisted Purchase Orders.');
      return;
    }
    setHistoryLoading(true);
    try {
      const loader = onLoadApprovalHistory || getPoApprovalHistoryApi;
      const res = await loader(po.id);
      setHistoryData(res);
    } catch (err: any) {
      setHistoryError(err?.message || 'Failed to load approval history.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const renderApprovalBadge = (po: PurchaseOrder) => {
    const meta = getApprovalStatusBadgeMeta(po.approvalStatus || 'approved');
    return (
      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.classes}`}>
        {po.approvalStatus === 'pending_approval' && <Clock className="w-3 h-3" />}
        {po.approvalStatus === 'approved' && <CheckCircle2 className="w-3 h-3" />}
        {po.approvalStatus === 'changes_requested' && <AlertTriangle className="w-3 h-3" />}
        {po.approvalStatus === 'rejected' && <Ban className="w-3 h-3" />}
        <span>{meta.label}</span>
      </span>
    );
  };

  return (
    <div className="flex flex-col w-full space-y-5">
      <div className="flex flex-col gap-3">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Purchase Orders
          </h1>
          <p className="text-[14px] text-secondary">
            Track approvals, official PO documents, supplier dispatch, acknowledgements, shipments, and delivery closure.
          </p>
        </div>

        {/* Lifecycle & Approval Filters */}
        <div className="flex flex-wrap items-center gap-1.5 bg-surface-container-low p-1.5 rounded-xl">
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            const count = filterCounts[tab.key] ?? 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-surface-container-lowest text-on-surface shadow-xs font-semibold'
                    : 'text-secondary hover:text-on-surface'
                }`}
              >
                {tab.label}
                <span className="ml-1 text-[10.5px] opacity-75">({count})</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-surface-container-low text-[11px] text-secondary uppercase tracking-wider h-10">
                <th className="pl-4 pr-2 font-semibold">PO Number</th>
                <th className="px-2 font-semibold">Supplier &amp; Order</th>
                <th className="px-2 font-semibold text-right">Total</th>
                <th className="px-2 font-semibold">Approval &amp; Dispatch</th>
                <th className="px-2 font-semibold">Ack &amp; Shipment</th>
                <th className="px-2 font-semibold">Lifecycle</th>
                <th className="pl-2 pr-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low/60">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <div className="w-12 h-12 rounded-xl bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-3">
                      <ShoppingBag className="w-6 h-6" />
                    </div>
                    <p className="text-[14px] font-semibold text-on-surface">
                      {orders.length === 0
                        ? 'No purchase orders issued yet'
                        : 'No purchase orders match this filter'}
                    </p>
                    <p className="text-[13px] text-secondary mt-1 max-w-sm mx-auto">
                      Approved Purchase Orders can generate official PDFs, dispatch to suppliers, and track delivery.
                    </p>
                  </td>
                </tr>
              ) : (
                filteredOrders.map((po) => {
                  const isHighlighted = po.poNumber === highlightedPo;
                  const assignAllowed = Boolean(po.id) && canAssignPoApprover(currentRole, po.approvalStatus);
                  const resubmitAllowed = Boolean(po.id) && canResubmitPo(currentRole, po.approvalStatus);
                  const decisionCheck = getPoDecisionEligibility({
                    role: currentRole,
                    currentUserId,
                    poCreatedBy: po.createdBy,
                    assignedApproverId: po.assignedApproverId,
                    approvalStatus: po.approvalStatus,
                  });

                  const showGenPdf = canGeneratePoPdf(currentRole, po) && !po.currentDocumentId;
                  const showDispatch = canDispatchPo(currentRole, po);
                  const showRetry = canRetryPoDispatch(currentRole, po);
                  const showReconcile = canReconcilePoDispatch(currentRole, po);
                  const showConfirmDelivery = canConfirmPoDelivery(currentRole, po);

                  const dispatchMeta = getDispatchStatusBadgeMeta(po.supplierDispatchStatus);
                  const ackMeta = getAcknowledgementStatusBadgeMeta(po.acknowledgementStatus);

                  return (
                    <tr
                      key={po.id || po.poNumber}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-tertiary-fixed/25'
                          : 'hover:bg-surface-container-low/50'
                      }`}
                    >
                      <td className="py-3.5 pl-4 pr-2 whitespace-nowrap">
                        <div className="flex flex-col">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[13px] font-semibold text-primary">
                              {po.poNumber}
                            </span>
                            {(po.revisionNumber ?? 1) > 1 && (
                              <span className="px-1.5 py-0.2 rounded bg-primary-fixed/60 text-primary text-[10px] font-semibold">
                                Rev #{po.revisionNumber}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-secondary font-mono">
                            {po.rfqNumber || po.prId}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-2">
                        <div className="text-[13px] font-semibold text-on-surface">
                          {po.supplierName}
                        </div>
                        <div className="text-[12px] text-secondary">
                          {po.itemSummary} ({po.quantity})
                        </div>
                        {po.approvalStatus === 'changes_requested' && po.lastChangeRequestReason && (
                          <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-orange-500/10 text-orange-800 text-[11px] max-w-xs truncate">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>Change note: {po.lastChangeRequestReason}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-2 text-[13px] font-mono font-semibold text-on-surface text-right tabular-nums whitespace-nowrap">
                        {po.currency ? `${po.currency} ` : '$'}
                        {po.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                        <div className="text-[11px] font-sans font-normal text-secondary">
                          {po.expectedDelivery}
                        </div>
                      </td>

                      <td className="py-3.5 px-2 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          {renderApprovalBadge(po)}
                          {po.approvalStatus === 'approved' && (
                            <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${dispatchMeta.classes}`}>
                              {dispatchMeta.label}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-2 whitespace-nowrap">
                        <div className="flex flex-col gap-1 items-start">
                          <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${ackMeta.classes}`}>
                            {ackMeta.label}
                          </span>
                          <span className="text-[11px] text-secondary capitalize">
                            Ship: {(po.shipmentStatus || 'not_shipped').replace(/_/g, ' ')}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                            po.status === 'Delivered'
                              ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                              : po.status === 'In Transit'
                              ? 'bg-primary-fixed text-on-primary-fixed'
                              : po.status === 'Cancelled'
                              ? 'bg-rose-500/15 text-rose-800'
                              : po.status === 'Draft'
                              ? 'bg-surface-container-high text-secondary'
                              : 'bg-secondary-container text-on-secondary-container'
                          }`}
                        >
                          {po.status === 'Delivered' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : po.status === 'In Transit' ? (
                            <Truck className="w-3.5 h-3.5" />
                          ) : po.status === 'Cancelled' ? (
                            <XCircle className="w-3.5 h-3.5" />
                          ) : (
                            <ShoppingBag className="w-3.5 h-3.5" />
                          )}
                          {po.status}
                        </span>
                      </td>

                      <td className="py-3.5 pl-2 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {assignAllowed && (
                            <button
                              type="button"
                              onClick={() => openAssignModal(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-medium text-on-surface cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5 text-primary" />
                              <span>{po.assignedApproverId ? 'Reassign' : 'Assign'}</span>
                            </button>
                          )}

                          {po.approvalStatus === 'pending_approval' &&
                            decisionCheck.canDecide &&
                            onReviewApproval && (
                              <button
                                type="button"
                                onClick={() => onReviewApproval(po)}
                                className="px-2.5 py-1 rounded bg-primary text-on-primary hover:bg-primary-container text-[12px] font-semibold cursor-pointer"
                              >
                                Review &amp; Decide
                              </button>
                            )}

                          {resubmitAllowed && (
                            <button
                              type="button"
                              onClick={() => openResubmitModal(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-orange-600 text-white hover:bg-orange-700 text-[12px] font-semibold cursor-pointer"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Revise &amp; Resubmit</span>
                            </button>
                          )}

                          {showGenPdf && (
                            <button
                              type="button"
                              disabled={busyAction === 'pdf'}
                              onClick={() => handleGeneratePdf(po)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-semibold text-on-surface cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5 text-primary" />
                              <span>Generate PDF</span>
                            </button>
                          )}

                          {showDispatch && (
                            <button
                              type="button"
                              onClick={() => {
                                setDispatchError(null);
                                setDispatchConfirmState({ po, isRetry: false });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-primary text-on-primary hover:bg-primary-container text-[12px] font-semibold cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              <span>Dispatch</span>
                            </button>
                          )}

                          {showRetry && (
                            <button
                              type="button"
                              onClick={() => {
                                setDispatchError(null);
                                setDispatchConfirmState({ po, isRetry: true });
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 text-white hover:bg-amber-700 text-[12px] font-semibold cursor-pointer"
                            >
                              <MailCheck className="w-3.5 h-3.5" />
                              <span>Retry Dispatch</span>
                            </button>
                          )}

                          {showReconcile && (
                            <button
                              type="button"
                              onClick={() => {
                                setReconcileError(null);
                                setReconcileOutcome('confirm_failed');
                                setReconcileMessageId('');
                                setReconcileNotes('');
                                setReconcileModalPo(po);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-700 text-white hover:bg-amber-800 text-[12px] font-semibold cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              <span>Reconcile Dispatch</span>
                            </button>
                          )}

                          {showConfirmDelivery && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeliveryError(null);
                                setDeliveryModalPo(po);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white hover:bg-emerald-700 text-[12px] font-semibold cursor-pointer"
                            >
                              <PackageCheck className="w-3.5 h-3.5" />
                              <span>Confirm Delivery</span>
                            </button>
                          )}

                          {po.status === 'Issued' && po.approvalStatus === 'approved' && (
                            <button
                              type="button"
                              onClick={() => onUpdatePoStatus(po.poNumber, 'In Transit')}
                              className="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-medium text-primary cursor-pointer"
                            >
                              Mark Shipped
                            </button>
                          )}

                          {po.id && (
                            <button
                              type="button"
                              aria-label={`Manage ${po.poNumber}`}
                              onClick={() => loadExecutionOverview(po)}
                              className="p-1.5 rounded text-secondary hover:text-primary hover:bg-surface-container-low cursor-pointer"
                              title="PO Execution, PDF, Dispatch & Shipment"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}

                          {!po.id && (
                            <button
                              type="button"
                              aria-label={`Inspect ${po.poNumber}`}
                              onClick={() => setInspectPo(po)}
                              className="p-1.5 rounded text-secondary hover:text-on-surface hover:bg-surface-container-low cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                          )}

                          {po.id && (
                            <button
                              type="button"
                              aria-label={`History ${po.poNumber}`}
                              onClick={() => openHistoryModal(po)}
                              className="p-1.5 rounded text-secondary hover:text-primary hover:bg-surface-container-low cursor-pointer"
                              title="Approval & Audit History"
                            >
                              <History className="w-4 h-4" />
                            </button>
                          )}

                          <button
                            type="button"
                            aria-label={`Download ${po.poNumber}`}
                            onClick={() =>
                              po.currentDocumentId
                                ? handleDownloadOfficialPdf(po)
                                : handleDownloadTextFallback(po)
                            }
                            className="p-1.5 rounded text-secondary hover:text-primary hover:bg-surface-container-low cursor-pointer"
                            title={po.currentDocumentId ? 'Download Official PO PDF' : 'Download Summary'}
                          >
                            <FileDown className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phase 6.4 PO Execution 6-Tab Detail Modal */}
      {execPo && (
        <POExecutionDetailModal
          po={execPo}
          overview={execOverview}
          loading={execLoading}
          error={execError}
          currentRole={currentRole}
          busyAction={busyAction}
          onClose={() => {
            setExecPo(null);
            setExecOverview(null);
          }}
          onRefresh={() => loadExecutionOverview(execPo)}
          onGeneratePdf={() => handleGeneratePdf(execPo)}
          onDownloadPdf={() => handleDownloadOfficialPdf(execPo)}
          onRequestDispatch={(isRetry) => {
            setDispatchError(null);
            setDispatchConfirmState({ po: execPo, isRetry });
          }}
          onRequestReconcile={() => {
            setReconcileError(null);
            setReconcileOutcome('confirm_failed');
            setReconcileMessageId('');
            setReconcileNotes('');
            setReconcileModalPo(execPo);
          }}
          onRequestConfirmDelivery={() => {
            setDeliveryError(null);
            setDeliveryModalPo(execPo);
          }}
          onRequestCancelPo={() => {
            setCancelError(null);
            setCancelReason('');
            setCancelInTransitOverride(false);
            setCancelModalPo(execPo);
          }}
        />
      )}

      {/* Dispatch / Retry Confirmation Modal */}
      {dispatchConfirmState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                {dispatchConfirmState.isRetry ? 'Retry Supplier Dispatch' : 'Dispatch PO to Supplier'} — {dispatchConfirmState.po.poNumber}
              </h3>
              <button type="button" onClick={() => setDispatchConfirmState(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-[13px]">
              <p className="text-secondary">
                Sends the approved PO PDF and a dedicated secure acknowledgement link to <strong>{dispatchConfirmState.po.supplierName}</strong> via the configured backend email provider.
              </p>
              {dispatchError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">
                  {dispatchError}
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button
                type="button"
                disabled={busyAction === 'dispatch'}
                onClick={() => setDispatchConfirmState(null)}
                className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyAction === 'dispatch'}
                onClick={handleConfirmDispatch}
                className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'dispatch'
                  ? 'Sending...'
                  : dispatchConfirmState.isRetry
                  ? 'Retry Email Dispatch'
                  : 'Confirm & Dispatch PO'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delivery Modal */}
      {deliveryModalPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmDeliverySubmit} className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                Confirm Goods Delivery — {deliveryModalPo.poNumber}
              </h3>
              <button type="button" onClick={() => setDeliveryModalPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-[13px]">
              {deliveryError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">
                  {deliveryError}
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold mb-1">Delivery Date</label>
                <input
                  type="date"
                  required
                  value={deliveryDate}
                  onChange={(e) => setDeliveryDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Received Quantity (optional)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={deliveryQty}
                  onChange={(e) => setDeliveryQty(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Inspection / Receipt Notes</label>
                <textarea
                  rows={2}
                  value={deliveryNotes}
                  onChange={(e) => setDeliveryNotes(e.target.value)}
                  className="w-full p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button type="button" onClick={() => setDeliveryModalPo(null)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'delivery'}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'delivery' ? 'Confirming...' : 'Confirm Delivery'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel PO Modal */}
      {cancelModalPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmCancelSubmit} className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-rose-800">
                Cancel Purchase Order — {cancelModalPo.poNumber}
              </h3>
              <button type="button" onClick={() => setCancelModalPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-[13px]">
              {cancelError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">
                  {cancelError}
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold mb-1">Cancellation Reason *</label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Provide an audit-ready cancellation reason..."
                  className="w-full p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40"
                />
              </div>
              {cancelModalPo.status === 'In Transit' && (
                <label className="flex items-start gap-2 text-[12px] text-rose-900 bg-rose-500/10 p-2.5 rounded-lg">
                  <input
                    type="checkbox"
                    checked={cancelInTransitOverride}
                    onChange={(e) => setCancelInTransitOverride(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Confirm controlled exception to cancel an <strong>In Transit</strong> Purchase Order (owner/admin only).
                  </span>
                </label>
              )}
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button type="button" onClick={() => setCancelModalPo(null)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary">
                Keep PO
              </button>
              <button
                type="submit"
                disabled={
                  busyAction === 'cancel' ||
                  cancelReason.trim().length < 3 ||
                  (cancelModalPo.status === 'In Transit' && !cancelInTransitOverride)
                }
                className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'cancel' ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Dispatch Reconciliation Modal */}
      {reconcileModalPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmReconcileSubmit} className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                Reconcile Stalled Dispatch — {reconcileModalPo.poNumber}
              </h3>
              <button type="button" onClick={() => setReconcileModalPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-[13px]">
              <p className="text-secondary">
                Verify your email provider logs before choosing an outcome. Never resend blindly if the provider already accepted the message.
              </p>
              {reconcileError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">
                  {reconcileError}
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold mb-1">Verified Provider Outcome</label>
                <select
                  value={reconcileOutcome}
                  onChange={(e) => setReconcileOutcome(e.target.value as 'confirm_sent' | 'confirm_failed')}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40"
                >
                  <option value="confirm_failed">Confirm Not Sent (unlock Retry safely)</option>
                  <option value="confirm_sent">Confirm Sent (mark dispatched &amp; activate link)</option>
                </select>
              </div>
              {reconcileOutcome === 'confirm_sent' && (
                <div>
                  <label className="block text-[12px] font-semibold mb-1">Provider Message ID (optional)</label>
                  <input
                    type="text"
                    value={reconcileMessageId}
                    onChange={(e) => setReconcileMessageId(e.target.value)}
                    placeholder="e.g. re_94a8f1..."
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40"
                  />
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold mb-1">Reconciliation Audit Notes *</label>
                <textarea
                  rows={2}
                  required
                  minLength={3}
                  value={reconcileNotes}
                  onChange={(e) => setReconcileNotes(e.target.value)}
                  placeholder="Checked Resend/SMTP logs..."
                  className="w-full p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button type="button" onClick={() => setReconcileModalPo(null)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyAction === 'reconcile' || reconcileNotes.trim().length < 3}
                className="px-4 py-1.5 rounded-lg bg-amber-700 text-white text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {busyAction === 'reconcile' ? 'Saving...' : 'Save Reconciliation'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fallback Inspect Modal for non-persisted rows */}
      {inspectPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <span className="font-mono text-[15px] font-semibold text-on-surface">{inspectPo.poNumber}</span>
              <button type="button" onClick={() => setInspectPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-[13px]">
              <div className="flex justify-between"><span className="text-secondary">Supplier</span><span className="font-semibold">{inspectPo.supplierName}</span></div>
              <div className="flex justify-between"><span className="text-secondary">Item</span><span>{inspectPo.itemSummary}</span></div>
              <div className="flex justify-between"><span className="text-secondary">Assigned Approver</span><span>{formatUserLabel(inspectPo.assignedApproverId)}</span></div>
              <div className="flex justify-between"><span className="text-secondary">Total</span><span className="font-mono font-semibold">{inspectPo.currency} {inspectPo.totalAmount.toFixed(2)}</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Assign / Reassign Approver Modal */}
      {assignTargetPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-on-surface">
                Assign Approver — {assignTargetPo.poNumber}
              </h3>
              <button type="button" onClick={() => setAssignTargetPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-[13px] text-secondary">
                Select an eligible organization approver (approver, admin, or owner). Separation of duties excludes the PO creator.
              </p>
              {assignError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">{assignError}</div>
              )}
              <div>
                <label className="block text-[12px] font-semibold text-on-surface mb-1.5">Eligible Approver</label>
                <select
                  value={selectedApproverId}
                  onChange={(e) => setSelectedApproverId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px] text-on-surface"
                >
                  {eligibleApprovers
                    .filter((a) => a.user_id !== assignTargetPo.createdBy)
                    .map((a) => (
                      <option key={a.user_id} value={a.user_id}>
                        {a.label}
                      </option>
                    ))}
                </select>
                {eligibleApprovers.filter((a) => a.user_id !== assignTargetPo.createdBy).length === 0 && (
                  <p className="text-[12px] text-rose-700 mt-1.5 flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    No eligible non-creator approvers found in this organization.
                  </p>
                )}
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button type="button" disabled={assignLoading} onClick={() => setAssignTargetPo(null)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary">
                Cancel
              </button>
              <button
                type="button"
                disabled={assignLoading || !selectedApproverId}
                onClick={handleConfirmAssign}
                className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {assignLoading ? 'Saving...' : 'Confirm Assignment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Revise & Resubmit Modal */}
      {resubmitTargetPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <form onSubmit={handleConfirmResubmit} className="w-full max-w-2xl bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Revise &amp; Resubmit — {resubmitTargetPo.poNumber}</h3>
                <p className="text-[12px] text-secondary">Updates PO terms/line items for a new approval cycle (original quotation remains immutable).</p>
              </div>
              <button type="button" onClick={() => setResubmitTargetPo(null)} className="p-1 text-secondary">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              {resubmitTargetPo.lastChangeRequestReason && (
                <div className="p-3 rounded-lg bg-orange-500/10 border border-orange-500/25 text-[12px] text-orange-900">
                  <strong className="block mb-0.5">Approver Change Request:</strong>
                  {resubmitTargetPo.lastChangeRequestReason}
                </div>
              )}
              {resubmitError && (
                <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-[12px] text-rose-800">{resubmitError}</div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-semibold mb-1">Delivery Days</label>
                  <input type="number" min={1} value={resubmitDeliveryDays} onChange={(e) => setResubmitDeliveryDays(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]" />
                </div>
                <div>
                  <label className="block text-[12px] font-semibold mb-1">Payment Terms</label>
                  <input type="text" value={resubmitPaymentTerms} onChange={(e) => setResubmitPaymentTerms(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]" />
                </div>
              </div>
              {resubmitLineItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold">PO Line Items</span>
                    <span className="text-[12px] font-mono font-semibold text-primary">
                      Revised Total: {resubmitTargetPo.currency || 'INR'} {calculatePoLineItemsTotal(resubmitLineItems).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                  {resubmitLineItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 bg-surface-container-low/70 p-2 rounded-lg">
                      <input type="text" value={item.product_name} onChange={(e) => { const n = [...resubmitLineItems]; n[idx] = { ...n[idx], product_name: e.target.value }; setResubmitLineItems(n); }} className="col-span-5 h-8 px-2 rounded bg-surface-container-lowest border border-outline-variant/40 text-[12px]" required />
                      <input type="number" min={1} value={item.quantity} onChange={(e) => { const n = [...resubmitLineItems]; n[idx] = { ...n[idx], quantity: Math.max(1, Number(e.target.value)) }; setResubmitLineItems(n); }} className="col-span-3 h-8 px-2 rounded bg-surface-container-lowest border border-outline-variant/40 text-[12px]" required />
                      <input type="number" min={0.01} step="0.01" value={item.unit_price} onChange={(e) => { const n = [...resubmitLineItems]; n[idx] = { ...n[idx], unit_price: e.target.value }; setResubmitLineItems(n); }} className="col-span-4 h-8 px-2 rounded bg-surface-container-lowest border border-outline-variant/40 text-[12px]" required />
                    </div>
                  ))}
                </div>
              )}
              <div>
                <label className="block text-[12px] font-semibold mb-1">Approver for Next Cycle</label>
                <select value={resubmitApproverId} onChange={(e) => setResubmitApproverId(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]">
                  <option value="">Keep eligible assigned approver</option>
                  {eligibleApprovers.filter((a) => a.user_id !== resubmitTargetPo.createdBy).map((a) => (
                    <option key={a.user_id} value={a.user_id}>{a.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">PO Notes</label>
                <textarea rows={2} value={resubmitNotes} onChange={(e) => setResubmitNotes(e.target.value)} className="w-full p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]" />
              </div>
              <div>
                <label className="block text-[12px] font-semibold mb-1">Summary of Revisions</label>
                <textarea rows={2} value={resubmitReasonNote} onChange={(e) => setResubmitReasonNote(e.target.value)} className="w-full p-2.5 rounded-lg bg-surface-container-low border border-outline-variant/40 text-[13px]" />
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2 shrink-0">
              <button type="button" disabled={resubmitLoading} onClick={() => setResubmitTargetPo(null)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-secondary">Cancel</button>
              <button type="submit" disabled={resubmitLoading} className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold disabled:opacity-50 cursor-pointer">
                {resubmitLoading ? 'Resubmitting...' : 'Resubmit for Approval'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Chronological Approval History & Audit Timeline Modal */}
      {historyPo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs" role="dialog" aria-modal="true">
          <div className="w-full max-w-2xl bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-[15px] font-semibold text-on-surface">Approval &amp; Audit Timeline — {historyPo.poNumber}</h3>
                <p className="text-[12px] text-secondary">All review cycles, dispatches, acknowledgements, and lifecycle events.</p>
              </div>
              <button type="button" onClick={() => setHistoryPo(null)} className="p-1 text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 overflow-y-auto space-y-5 text-[13px]">
              {historyLoading && <p className="text-secondary">Loading approval timeline...</p>}
              {historyError && <div className="p-3 rounded-lg bg-rose-500/10 text-rose-800 text-[12px]">{historyError}</div>}
              {historyData && (
                <>
                  <div>
                    <h4 className="text-[12px] font-semibold uppercase tracking-wider text-secondary mb-2">
                      Approval Cycles ({historyData.approval_cycles.length})
                    </h4>
                    <div className="space-y-2">
                      {historyData.approval_cycles.map((c) => (
                        <div key={c.id} className="p-3 rounded-lg bg-surface-container-low flex flex-col gap-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">Cycle #{c.cycle_number}</span>
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-container-lowest capitalize">
                              {(c.decision || 'pending').replace(/_/g, ' ')}
                            </span>
                          </div>
                          <div className="text-[12px] text-secondary">
                            Assigned: {formatUserLabel(c.assigned_to_user_id)}
                            {c.decided_at && ` • Decided ${new Date(c.decided_at).toLocaleString()}`}
                          </div>
                          {c.comments && <p className="text-[12px] mt-1">{c.comments}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-[12px] font-semibold uppercase tracking-wider text-secondary mb-2">
                      Procurement Audit Trail ({historyData.audit_events.length})
                    </h4>
                    <div className="space-y-2">
                      {historyData.audit_events.map((ev) => (
                        <div key={ev.id} className="p-3 rounded-lg border border-outline-variant/30 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold">{formatAuditActionLabel(ev.action)}</span>
                            <span className="text-[11px] text-secondary font-mono">{ev.created_at ? new Date(ev.created_at).toLocaleString() : ''}</span>
                          </div>
                          <div className="text-[12px] text-secondary">
                            Actor: {ev.actor_role || 'system'}
                            {ev.previous_status || ev.new_status ? ` • ${ev.previous_status || 'init'} → ${ev.new_status || 'same'}` : ''}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end shrink-0">
              <button type="button" onClick={() => setHistoryPo(null)} className="px-4 py-1.5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold cursor-pointer">Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
