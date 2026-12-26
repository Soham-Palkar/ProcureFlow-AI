import {
  BackendPurchaseOrderResponse,
  PurchaseOrder,
  POLineItemPayload,
} from '../types/procurement';

export type POApprovalFilter =
  | 'all'
  | 'pending_approval'
  | 'approved'
  | 'changes_requested'
  | 'rejected'
  | 'awaiting_dispatch'
  | 'dispatched'
  | 'awaiting_acknowledgement'
  | 'acknowledged'
  | 'in_transit'
  | 'delivered'
  | 'failed_dispatch'
  | 'cancelled';

export function mapBackendPoToUi(
  po: BackendPurchaseOrderResponse,
  fallbackSupplierName?: string,
  fallbackPrTitle?: string,
  fallbackQuantity?: string
): PurchaseOrder {
  const firstLine =
    Array.isArray(po.line_items) && po.line_items.length > 0 ? po.line_items[0] : null;
  const qtyText = firstLine
    ? `${firstLine.quantity ?? 1} ${firstLine.unit ?? 'units'}`
    : fallbackQuantity || '1 batch';

  return {
    id: po.id,
    poNumber: po.po_number,
    prId: po.purchase_request_id || 'PR-Direct',
    quotationId: po.quotation_id || null,
    rfqId: po.rfq_id || null,
    rfqNumber: po.rfq_number || null,
    supplierName: po.supplier_name || fallbackSupplierName || 'Authorized Supplier',
    itemSummary: po.purchase_request_title || fallbackPrTitle || 'Procured Materials',
    quantity: qtyText,
    totalAmount: Number(po.total_amount || 0),
    currency: po.currency || 'INR',
    deliveryDays: po.delivery_days ?? null,
    issuedDate: po.created_at ? new Date(po.created_at).toLocaleDateString() : 'Recently',
    expectedDelivery:
      po.delivery_days !== null && po.delivery_days !== undefined
        ? `In ${po.delivery_days} Days`
        : 'TBD',
    paymentTerms: po.payment_terms || 'Net 30 Days',
    status: (po.status as PurchaseOrder['status']) || 'Draft',
    approvalStatus: po.approval_status || 'pending_approval',
    approvedBy: po.approved_by || null,
    approvedAt: po.approved_at || null,
    createdBy: po.created_by || null,
    assignedApproverId: po.assigned_approver_id || null,
    revisionNumber: po.revision_number ?? 1,
    resubmittedAt: po.resubmitted_at || null,
    lastChangeRequestReason: po.last_change_request_reason || null,
    approvalId: po.approval_id || null,
    supplierDispatchStatus: po.supplier_dispatch_status || 'not_sent',
    sentToSupplierAt: po.sent_to_supplier_at || null,
    currentDocumentId: po.current_document_id || null,
    acknowledgementStatus: po.acknowledgement_status || 'not_sent',
    acknowledgedAt: po.acknowledged_at || null,
    shipmentStatus: po.shipment_status || 'not_shipped',
    deliveredAt: po.delivered_at || null,
    cancelledAt: po.cancelled_at || null,
    cancellationReason: po.cancellation_reason || null,
    lineItems: po.line_items || [],
    notes: po.notes || undefined,
  };
}

export function canAssignPoApprover(role?: string | null, approvalStatus?: string | null): boolean {
  if (approvalStatus !== 'pending_approval') return false;
  return role === 'owner' || role === 'admin';
}

export function canResubmitPo(role?: string | null, approvalStatus?: string | null): boolean {
  if (approvalStatus !== 'changes_requested') return false;
  return role === 'owner' || role === 'admin' || role === 'procurement_manager';
}

export function getPoDecisionEligibility(params: {
  role?: string | null;
  currentUserId?: string | null;
  poCreatedBy?: string | null;
  assignedApproverId?: string | null;
  approvalStatus?: string | null;
}): { canDecide: boolean; blockedReason: string | null } {
  const { role, currentUserId, poCreatedBy, assignedApproverId, approvalStatus } = params;
  if (approvalStatus !== 'pending_approval') {
    return { canDecide: false, blockedReason: `PO is already ${(approvalStatus || 'decided').replace(/_/g, ' ')}.` };
  }
  if (!role || !['owner', 'admin', 'approver'].includes(role)) {
    return { canDecide: false, blockedReason: 'Only owner, admin, or approver roles can decide on Purchase Orders.' };
  }
  if (poCreatedBy && currentUserId && poCreatedBy === currentUserId) {
    return { canDecide: false, blockedReason: 'Separation of duties: You cannot approve, reject, or request changes on a PO you created.' };
  }
  if (!assignedApproverId) {
    return { canDecide: false, blockedReason: 'No eligible approver assigned yet.' };
  }
  if (!currentUserId || assignedApproverId !== currentUserId) {
    return { canDecide: false, blockedReason: 'Assigned to another approver.' };
  }
  return { canDecide: true, blockedReason: null };
}

export function filterPurchaseOrdersByApprovalStatus(
  orders: PurchaseOrder[],
  filter: POApprovalFilter
): PurchaseOrder[] {
  switch (filter) {
    case 'all':
      return orders;
    case 'pending_approval':
    case 'approved':
    case 'changes_requested':
    case 'rejected':
      return orders.filter((po) => (po.approvalStatus || 'approved') === filter);
    case 'awaiting_dispatch':
      return orders.filter(
        (po) =>
          po.approvalStatus === 'approved' &&
          po.status === 'Issued' &&
          (po.supplierDispatchStatus || 'not_sent') === 'not_sent'
      );
    case 'dispatched':
      return orders.filter((po) => po.supplierDispatchStatus === 'sent');
    case 'awaiting_acknowledgement':
      return orders.filter(
        (po) =>
          po.supplierDispatchStatus === 'sent' &&
          (po.acknowledgementStatus || 'pending') === 'pending' &&
          po.status !== 'Cancelled'
      );
    case 'acknowledged':
      return orders.filter((po) => po.acknowledgementStatus === 'acknowledged');
    case 'in_transit':
      return orders.filter((po) => po.status === 'In Transit');
    case 'delivered':
      return orders.filter((po) => po.status === 'Delivered');
    case 'failed_dispatch':
      return orders.filter((po) => po.supplierDispatchStatus === 'failed');
    case 'cancelled':
      return orders.filter((po) => po.status === 'Cancelled');
    default:
      return orders;
  }
}

export function canExecutePoOperation(role?: string | null): boolean {
  return role === 'owner' || role === 'admin' || role === 'procurement_manager';
}

export function canGeneratePoPdf(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  return po.approvalStatus === 'approved' && ['Issued', 'In Transit', 'Delivered'].includes(po.status);
}

export function canDispatchPo(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  return (
    po.approvalStatus === 'approved' &&
    po.status === 'Issued' &&
    Boolean(po.currentDocumentId) &&
    (po.supplierDispatchStatus || 'not_sent') === 'not_sent'
  );
}

export function canRetryPoDispatch(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  return (
    po.approvalStatus === 'approved' &&
    po.status === 'Issued' &&
    po.supplierDispatchStatus === 'failed'
  );
}

export function canReconcilePoDispatch(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  return (
    po.approvalStatus === 'approved' &&
    po.status === 'Issued' &&
    (po.supplierDispatchStatus === 'reconciliation_required' ||
      po.supplierDispatchStatus === 'sending')
  );
}

export function canConfirmPoDelivery(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  if (po.approvalStatus !== 'approved') return false;
  if (po.status === 'Delivered' || po.status === 'Cancelled') return false;
  return po.status === 'In Transit' || (po.status === 'Issued' && po.supplierDispatchStatus === 'sent');
}

export function canCancelPo(role: string | null | undefined, po: PurchaseOrder): boolean {
  if (!po.id || !canExecutePoOperation(role)) return false;
  if (po.status === 'Delivered' || po.status === 'Cancelled') return false;
  if (po.status === 'In Transit') {
    return role === 'owner' || role === 'admin';
  }
  return true;
}

export function getDispatchStatusBadgeMeta(status?: string | null): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'sent':
      return { label: 'Sent to Supplier', classes: 'bg-blue-500/15 text-blue-800 border border-blue-500/30' };
    case 'sending':
    case 'pending':
      return { label: 'Dispatching', classes: 'bg-amber-500/15 text-amber-800 border border-amber-500/30' };
    case 'failed':
      return { label: 'Dispatch Failed', classes: 'bg-rose-500/15 text-rose-800 border border-rose-500/30' };
    case 'reconciliation_required':
      return { label: 'Needs Reconciliation', classes: 'bg-amber-500/20 text-amber-900 border border-amber-500/40' };
    default:
      return { label: 'Not Dispatched', classes: 'bg-surface-container text-secondary border border-outline-variant/30' };
  }
}

export function getAcknowledgementStatusBadgeMeta(status?: string | null): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'acknowledged':
      return { label: 'Acknowledged', classes: 'bg-emerald-500/15 text-emerald-800 border border-emerald-500/30' };
    case 'issue_raised':
      return { label: 'Issue Raised', classes: 'bg-rose-500/15 text-rose-800 border border-rose-500/30' };
    case 'pending':
      return { label: 'Awaiting Ack', classes: 'bg-amber-500/15 text-amber-800 border border-amber-500/30' };
    default:
      return { label: 'Not Sent', classes: 'bg-surface-container text-secondary border border-outline-variant/30' };
  }
}

export function calculatePoLineItemsTotal(items: POLineItemPayload[]): number {
  const sum = items.reduce((acc, item) => {
    const qty = Number(item.quantity) || 0;
    const price = Number(item.unit_price) || 0;
    return acc + Math.round(qty * price * 100) / 100;
  }, 0);
  return Math.round(sum * 100) / 100;
}

export function getApprovalStatusBadgeMeta(approvalStatus?: string | null): {
  label: string;
  classes: string;
} {
  switch (approvalStatus) {
    case 'pending_approval':
      return {
        label: 'Pending Approval',
        classes: 'bg-amber-500/15 text-amber-800 border border-amber-500/30',
      };
    case 'approved':
      return {
        label: 'Approved',
        classes: 'bg-emerald-500/15 text-emerald-800 border border-emerald-500/30',
      };
    case 'changes_requested':
      return {
        label: 'Changes Requested',
        classes: 'bg-orange-500/15 text-orange-800 border border-orange-500/30',
      };
    case 'rejected':
      return {
        label: 'Rejected',
        classes: 'bg-rose-500/15 text-rose-800 border border-rose-500/30',
      };
    default:
      return {
        label: (approvalStatus || 'Unknown').replace(/_/g, ' '),
        classes: 'bg-surface-container text-secondary border border-outline-variant/30',
      };
  }
}

export function formatAuditActionLabel(action: string): string {
  const labels: Record<string, string> = {
    po_generated: 'PO Generated',
    po_assigned: 'Approver Assigned',
    po_reassigned: 'Approver Reassigned',
    po_approved: 'PO Approved',
    po_rejected: 'PO Rejected',
    po_changes_requested: 'Changes Requested',
    po_resubmitted: 'PO Revised & Resubmitted',
    po_pdf_generated: 'Official PO PDF Generated',
    po_dispatch_started: 'Supplier Dispatch Started',
    po_dispatched: 'PO Dispatched to Supplier',
    po_dispatch_failed: 'Supplier Dispatch Failed',
    po_dispatch_reconciliation_required: 'Dispatch Reconciliation Required',
    po_dispatch_reconciled: 'Dispatch Outcome Reconciled',
    po_supplier_acknowledged: 'Supplier Accepted PO',
    po_supplier_issue_raised: 'Supplier Raised PO Issue',
    po_shipment_submitted: 'Supplier Submitted Shipment',
    po_marked_in_transit: 'PO Marked In Transit',
    po_delivery_reported: 'Supplier Reported Delivery',
    po_delivery_confirmed: 'Buyer Confirmed Delivery',
    po_cancelled: 'PO Cancelled',
  };
  return labels[action] || action.replace(/_/g, ' ');
}
