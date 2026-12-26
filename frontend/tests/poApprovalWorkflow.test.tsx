import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  ApiError,
  approvePoApi,
  assignPoApproverApi,
  getPoApprovalHistoryApi,
  listEligiblePoApproversApi,
  listPendingPoApprovalsApi,
  rejectPoApi,
  requestChangesPoApi,
  resubmitPoApi,
} from '../src/lib/api-client';
import { PurchaseOrdersView } from '../src/components/PurchaseOrdersView';
import { POApprovalDashboardPanel } from '../src/components/POApprovalDashboardPanel';
import { ApprovalDecisionView } from '../src/components/ApprovalDecisionView';
import {
  calculatePoLineItemsTotal,
  canAssignPoApprover,
  canResubmitPo,
  filterPurchaseOrdersByApprovalStatus,
  formatAuditActionLabel,
  getApprovalStatusBadgeMeta,
  getPoDecisionEligibility,
  mapBackendPoToUi,
} from '../src/utils/poApprovalUtils';
import {
  BackendPurchaseOrderResponse,
  EligibleApprover,
  PendingPOApprovalItem,
  PurchaseOrder,
} from '../src/types/procurement';

const SAMPLE_BACKEND_PO: BackendPurchaseOrderResponse = {
  id: 'po-100',
  organization_id: 'org-1',
  supplier_id: 'sup-1',
  purchase_request_id: 'pr-1',
  quotation_id: 'quot-1',
  rfq_id: 'rfq-1',
  po_number: 'PO-2026-0100',
  total_amount: '24500.00',
  currency: 'INR',
  delivery_days: 14,
  payment_terms: 'Net 30',
  notes: 'Urgent order',
  line_items: [
    {
      product_name: '1064nm Collimator Lens',
      quantity: 5,
      unit: 'units',
      unit_price: '4900.00',
      line_total: '24500.00',
    },
  ],
  status: 'Draft',
  approval_status: 'pending_approval',
  created_by: 'user-mgr',
  assigned_approver_id: 'user-approver-1',
  revision_number: 2,
  last_change_request_reason: 'Update payment terms to Net 45',
  supplier_dispatch_status: 'not_sent',
  supplier_name: 'Photon Precision Corp',
  purchase_request_title: 'CNC Laser Optics Assembly',
  rfq_number: 'RFQ-2026-0099',
  approval_id: 'appr-100',
};

const ELIGIBLE_APPROVERS: EligibleApprover[] = [
  { user_id: 'user-approver-1', role: 'approver', label: 'Approver (user-app)' },
  { user_id: 'user-admin', role: 'admin', label: 'Admin (user-adm)' },
];

const SAMPLE_PENDING_ITEM: PendingPOApprovalItem = {
  approval_id: 'appr-100',
  cycle_number: 2,
  decision: 'pending',
  assigned_to_user_id: 'user-approver-1',
  requested_by_user_id: 'user-mgr',
  comments: 'Revised terms per reviewer feedback',
  purchase_order: SAMPLE_BACKEND_PO,
  supplier_name: 'Photon Precision Corp',
  purchase_request_title: 'CNC Laser Optics Assembly',
  purchase_request_budget: '30000.00',
  rfq_number: 'RFQ-2026-0099',
  quotation_score: '91.50',
  quotation_rank: 1,
  quotation_compliance_status: 'compliant',
  technical_compliance_summary: { overall_status: 'compliant' },
  can_current_user_decide: true,
  blocked_reason: null,
};

describe('PO Approval Utilities & RBAC/SoD Rules', () => {
  test('maps backend PO response preserving Phase 6.3 fields and enforces RBAC/SoD rules', () => {
    const uiPo = mapBackendPoToUi(SAMPLE_BACKEND_PO);
    assert.equal(uiPo.createdBy, 'user-mgr');
    assert.equal(uiPo.assignedApproverId, 'user-approver-1');
    assert.equal(uiPo.revisionNumber, 2);
    assert.equal(uiPo.lastChangeRequestReason, 'Update payment terms to Net 45');
    assert.equal(uiPo.totalAmount, 24500);

    assert.equal(canAssignPoApprover('owner', 'pending_approval'), true);
    assert.equal(canAssignPoApprover('admin', 'pending_approval'), true);
    assert.equal(canAssignPoApprover('procurement_manager', 'pending_approval'), false);
    assert.equal(canAssignPoApprover('admin', 'approved'), false);

    assert.equal(canResubmitPo('procurement_manager', 'changes_requested'), true);
    assert.equal(canResubmitPo('approver', 'changes_requested'), false);
    assert.equal(canResubmitPo('procurement_manager', 'pending_approval'), false);

    // Creator blocked even if owner/admin (Separation of Duties)
    const sodBlocked = getPoDecisionEligibility({
      role: 'owner',
      currentUserId: 'user-mgr',
      poCreatedBy: 'user-mgr',
      assignedApproverId: 'user-mgr',
      approvalStatus: 'pending_approval',
    });
    assert.equal(sodBlocked.canDecide, false);
    assert.match(sodBlocked.blockedReason || '', /Separation of duties/i);

    // Assigned approver allowed
    const allowed = getPoDecisionEligibility({
      role: 'approver',
      currentUserId: 'user-approver-1',
      poCreatedBy: 'user-mgr',
      assignedApproverId: 'user-approver-1',
      approvalStatus: 'pending_approval',
    });
    assert.equal(allowed.canDecide, true);
    assert.equal(allowed.blockedReason, null);

    // Line-item recalculation & badges
    assert.equal(
      calculatePoLineItemsTotal([
        { product_name: 'Lens', quantity: 5, unit: 'units', unit_price: '4800.00' },
        { product_name: 'Mount', quantity: 2, unit: 'units', unit_price: 250 },
      ]),
      24500
    );
    assert.equal(getApprovalStatusBadgeMeta('changes_requested').label, 'Changes Requested');
    assert.equal(formatAuditActionLabel('po_resubmitted'), 'PO Revised & Resubmitted');
  });

  test('filters POs by approval status tabs', () => {
    const pos: PurchaseOrder[] = [
      { ...mapBackendPoToUi(SAMPLE_BACKEND_PO), poNumber: 'PO-1', approvalStatus: 'pending_approval' },
      { ...mapBackendPoToUi(SAMPLE_BACKEND_PO), poNumber: 'PO-2', approvalStatus: 'approved' },
      { ...mapBackendPoToUi(SAMPLE_BACKEND_PO), poNumber: 'PO-3', approvalStatus: 'changes_requested' },
      { ...mapBackendPoToUi(SAMPLE_BACKEND_PO), poNumber: 'PO-4', approvalStatus: 'rejected' },
    ];
    assert.equal(filterPurchaseOrdersByApprovalStatus(pos, 'all').length, 4);
    assert.equal(filterPurchaseOrdersByApprovalStatus(pos, 'pending_approval')[0].poNumber, 'PO-1');
    assert.equal(filterPurchaseOrdersByApprovalStatus(pos, 'approved')[0].poNumber, 'PO-2');
    assert.equal(filterPurchaseOrdersByApprovalStatus(pos, 'changes_requested')[0].poNumber, 'PO-3');
    assert.equal(filterPurchaseOrdersByApprovalStatus(pos, 'rejected')[0].poNumber, 'PO-4');
  });
});

describe('PO Approval API Client Helpers', () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = (globalThis as any).localStorage;
  let calls: Array<{ url: string; method?: string; body?: any }> = [];

  beforeEach(() => {
    calls = [];
    (globalThis as any).localStorage = {
      getItem: (k: string) => (k === 'procureflow_active_org_id' ? 'org-1' : null),
      setItem: () => {},
      removeItem: () => {},
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).localStorage = originalStorage;
  });

  test('dispatches Phase 6.3 endpoints with expected paths, methods, and bodies', async () => {
    globalThis.fetch = (async (url: string, init?: any) => {
      calls.push({ url, method: init?.method, body: init?.body });
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any;

    await listEligiblePoApproversApi('user-mgr');
    await listPendingPoApprovalsApi();
    await assignPoApproverApi('po-100', 'user-approver-1');
    await approvePoApi('po-100', 'Looks good');
    await rejectPoApi('po-100', 'Budget frozen');
    await requestChangesPoApi('po-100', 'Switch to Net 45');
    await resubmitPoApi('po-100', { delivery_days: 12, payment_terms: 'Net 45' });
    await getPoApprovalHistoryApi('po-100');

    assert.equal(calls.length, 8);
    assert.ok(calls[0].url.includes('/api/purchase-orders/approvers?exclude_user_id=user-mgr'));
    assert.ok(calls[1].url.endsWith('/api/approvals/pending'));
    assert.ok(calls[2].url.endsWith('/api/purchase-orders/po-100/assign-approver'));
    assert.equal(JSON.parse(calls[2].body).approver_user_id, 'user-approver-1');
    assert.ok(calls[3].url.endsWith('/api/purchase-orders/po-100/approve'));
    assert.ok(calls[4].url.endsWith('/api/purchase-orders/po-100/reject'));
    assert.equal(JSON.parse(calls[4].body).reason, 'Budget frozen');
    assert.ok(calls[5].url.endsWith('/api/purchase-orders/po-100/request-changes'));
    assert.ok(calls[6].url.endsWith('/api/purchase-orders/po-100/resubmit'));
    assert.equal(JSON.parse(calls[6].body).payment_terms, 'Net 45');
    assert.ok(calls[7].url.endsWith('/api/purchase-orders/po-100/approval-history'));
  });

  test('surfaces 403/409 ApiError details cleanly', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'Separation of duties violation' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      })) as any;

    await assert.rejects(
      () => approvePoApi('po-100'),
      (err: any) => err instanceof ApiError && err.status === 403 && /Separation of duties/i.test(err.message)
    );
  });
});

describe('PO & Approval Dashboard Views Rendering', () => {
  test('PurchaseOrdersView renders filter tabs and role-specific actions cleanly', () => {
    const pendingPo = mapBackendPoToUi(SAMPLE_BACKEND_PO);
    const changesPo: PurchaseOrder = {
      ...pendingPo,
      id: 'po-101',
      poNumber: 'PO-2026-0101',
      approvalStatus: 'changes_requested',
      lastChangeRequestReason: 'Lower unit price required',
    };
    const approvedPo: PurchaseOrder = {
      ...pendingPo,
      id: 'po-102',
      poNumber: 'PO-2026-0102',
      approvalStatus: 'approved',
      status: 'Issued',
    };

    // Admin view: sees Assign/Reassign and Mark Shipped on approved PO
    const adminHtml = renderToStaticMarkup(
      React.createElement(PurchaseOrdersView, {
        orders: [pendingPo, changesPo, approvedPo],
        currentUserId: 'user-admin',
        currentRole: 'admin',
        eligibleApprovers: ELIGIBLE_APPROVERS,
        onUpdatePoStatus: () => {},
      })
    );
    assert.ok(adminHtml.includes('All POs'));
    assert.ok(adminHtml.includes('Pending Approval'));
    assert.ok(adminHtml.includes('Changes Requested'));
    assert.ok(adminHtml.includes('Rev #2'));
    assert.ok(adminHtml.includes('Reassign'));
    assert.ok(adminHtml.includes('Revise &amp; Resubmit'));
    assert.ok(adminHtml.includes('Mark Shipped'));

    // Assigned approver view: sees Review & Decide, does not see Reassign or Resubmit
    const approverHtml = renderToStaticMarkup(
      React.createElement(PurchaseOrdersView, {
        orders: [pendingPo, changesPo],
        currentUserId: 'user-approver-1',
        currentRole: 'approver',
        eligibleApprovers: ELIGIBLE_APPROVERS,
        onReviewApproval: () => {},
        onUpdatePoStatus: () => {},
      })
    );
    assert.ok(approverHtml.includes('Review &amp; Decide'));
    assert.ok(!approverHtml.includes('Reassign'));
    assert.ok(!approverHtml.includes('Revise &amp; Resubmit'));
  });

  test('POApprovalDashboardPanel & ApprovalDecisionView render decision controls and SoD blocks', () => {
    // Eligible approver view
    const activeHtml = renderToStaticMarkup(
      React.createElement(ApprovalDecisionView, {
        approvals: [],
        selectedApprovalId: '',
        onSelectApprovalId: () => {},
        onNavigate: () => {},
        onApproveRequest: () => {},
        onRequestChanges: () => {},
        onRejectRequest: () => {},
        pendingPoApprovals: [SAMPLE_PENDING_ITEM],
        eligibleApprovers: ELIGIBLE_APPROVERS,
      })
    );
    assert.ok(activeHtml.includes('PO-2026-0100'));
    assert.ok(activeHtml.includes('Photon Precision Corp'));
    assert.ok(activeHtml.includes('RFQ-2026-0099'));
    assert.ok(activeHtml.includes('Rank #1'));
    assert.ok(activeHtml.includes('Approve PO'));
    assert.ok(activeHtml.includes('Request Changes'));
    assert.ok(activeHtml.includes('Reject'));
    assert.ok(!activeHtml.includes('disabled=""'));

    // Blocked creator / wrong approver view
    const blockedItem: PendingPOApprovalItem = {
      ...SAMPLE_PENDING_ITEM,
      can_current_user_decide: false,
      blocked_reason: 'Separation of duties: You cannot decide on a PO you created.',
    };
    const blockedHtml = renderToStaticMarkup(
      React.createElement(POApprovalDashboardPanel, {
        pendingItems: [blockedItem],
        eligibleApprovers: ELIGIBLE_APPROVERS,
      })
    );
    assert.ok(blockedHtml.includes('Separation of duties: You cannot decide on a PO you created.'));
    assert.ok(blockedHtml.includes('disabled=""'));
    assert.ok(blockedHtml.includes('Blocked / Read-Only'));

    // Error state
    const errHtml = renderToStaticMarkup(
      React.createElement(POApprovalDashboardPanel, {
        pendingItems: [],
        error: 'Network failure loading pending queue',
        onRefresh: () => {},
      })
    );
    assert.ok(errHtml.includes('Network failure loading pending queue'));
    assert.ok(errHtml.includes('Retry'));
  });
});
