import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  acknowledgeSupplierPoApi,
  cancelPoApi,
  confirmPoDeliveryApi,
  dispatchPoApi,
  generatePoPdfApi,
  getPoExecutionOverviewApi,
  getSupplierPoPortalApi,
  raiseIssueSupplierPoApi,
  retryPoDispatchApi,
} from '../src/lib/api-client';
import { PurchaseOrdersView } from '../src/components/PurchaseOrdersView';
import { POExecutionDetailModal } from '../src/components/POExecutionDetailModal';
import {
  SupplierPOPortalView,
  validateSupplierShipmentForm,
} from '../src/pages/SupplierPOPortalPage';
import {
  canCancelPo,
  canConfirmPoDelivery,
  canDispatchPo,
  canGeneratePoPdf,
  canRetryPoDispatch,
  filterPurchaseOrdersByApprovalStatus,
  formatAuditActionLabel,
  getDispatchStatusBadgeMeta,
  mapBackendPoToUi,
} from '../src/utils/poApprovalUtils';
import {
  BackendPurchaseOrderResponse,
  POExecutionOverviewResponse,
  PurchaseOrder,
  SupplierPortalPOResponse,
} from '../src/types/procurement';

const ISSUED_APPROVED_PO: BackendPurchaseOrderResponse = {
  id: 'po-exec-1',
  organization_id: 'org-1',
  supplier_id: 'sup-1',
  purchase_request_id: 'pr-1',
  po_number: 'PO-2026-0640',
  total_amount: '42000.00',
  currency: 'INR',
  delivery_days: 10,
  payment_terms: 'Net 30',
  line_items: [
    {
      product_name: '2.5kW AC Servo Drive',
      quantity: 4,
      unit: 'units',
      unit_price: '10500.00',
      line_total: '42000.00',
    },
  ],
  status: 'Issued',
  approval_status: 'approved',
  revision_number: 1,
  supplier_dispatch_status: 'not_sent',
  current_document_id: 'doc-1',
  acknowledgement_status: 'not_sent',
  shipment_status: 'not_shipped',
  supplier_name: 'Vanguard Motion Systems',
  purchase_request_title: 'Industrial Servo Drives',
};

const SAMPLE_EXECUTION_OVERVIEW: POExecutionOverviewResponse = {
  purchase_order: { ...ISSUED_APPROVED_PO, supplier_dispatch_status: 'failed' },
  documents: [
    {
      id: 'doc-1',
      purchase_order_id: 'po-exec-1',
      revision_number: 1,
      document_type: 'official_po_pdf',
      file_name: 'PO-2026-0640-rev1.pdf',
      content_type: 'application/pdf',
      file_size_bytes: 18432,
      sha256_checksum: 'abcdef1234567890',
    },
  ],
  dispatches: [
    {
      id: 'disp-1',
      purchase_order_id: 'po-exec-1',
      revision_number: 1,
      recipient_email: 'rfq-desk@vanguard.example',
      dispatch_status: 'failed',
      attempt_count: 1,
      provider: 'disabled',
      failure_category: 'provider_disabled',
      error_message: 'Email provider is disabled.',
    },
  ],
  dispatch_attempts: [
    {
      id: 'att-1',
      dispatch_id: 'disp-1',
      purchase_order_id: 'po-exec-1',
      attempt_number: 1,
      revision_number: 1,
      recipient_email: 'rfq-desk@vanguard.example',
      provider: 'disabled',
      status: 'failed',
      failure_category: 'provider_disabled',
      error_message: 'Email provider is disabled.',
    },
  ],
  acknowledgements: [],
  shipments: [],
  delivery_confirmations: [],
  audit_events: [
    {
      id: 'ev-1',
      actor_role: 'procurement_manager',
      action: 'po_pdf_generated',
      previous_status: 'Issued',
      new_status: 'Issued',
      details: {},
    },
    {
      id: 'ev-2',
      actor_role: 'procurement_manager',
      action: 'po_dispatch_failed',
      previous_status: 'sending',
      new_status: 'failed',
      details: {},
    },
  ],
};

const SAMPLE_PORTAL_PO: SupplierPortalPOResponse = {
  organization_name: 'Acme Precision Manufacturing',
  supplier_name: 'Vanguard Motion Systems',
  po_number: 'PO-2026-0640',
  revision_number: 1,
  order_title: 'Industrial Servo Drives',
  currency: 'INR',
  total_amount: '42000.00',
  delivery_days: 10,
  payment_terms: 'Net 30',
  line_items: ISSUED_APPROVED_PO.line_items,
  lifecycle_status: 'Issued',
  acknowledgement_status: 'pending',
  shipment_status: 'not_shipped',
  pdf_available: true,
  pdf_filename: 'PO-2026-0640-rev1.pdf',
  current_acknowledgement: null,
  shipments: [],
  delivery_confirmations: [],
  can_acknowledge: true,
  can_submit_shipment: true,
  can_report_delivery: false,
};

describe('Phase 6.4 — PO Execution Utilities, Filters & Public Routing', () => {
  test('public /supplier/po/:token route is registered outside ProtectedRoute', () => {
    const appSource = fs.readFileSync(path.join(process.cwd(), 'src', 'App.tsx'), 'utf-8');
    assert.ok(appSource.includes('<Route path="/supplier/po/:token" element={<SupplierPOPortalPage />} />'));
  });

  test('enforces lifecycle filters, RBAC action visibility, and Phase 6.4 audit labels', () => {
    const awaitingDispatch = mapBackendPoToUi(ISSUED_APPROVED_PO);
    const failedDispatch: PurchaseOrder = { ...awaitingDispatch, id: 'po-2', poNumber: 'PO-2', supplierDispatchStatus: 'failed' };
    const inTransitAck: PurchaseOrder = { ...awaitingDispatch, id: 'po-3', poNumber: 'PO-3', status: 'In Transit', supplierDispatchStatus: 'sent', acknowledgementStatus: 'acknowledged', shipmentStatus: 'in_transit' };
    const delivered: PurchaseOrder = { ...inTransitAck, id: 'po-4', poNumber: 'PO-4', status: 'Delivered', shipmentStatus: 'delivered' };
    const cancelled: PurchaseOrder = { ...awaitingDispatch, id: 'po-5', poNumber: 'PO-5', status: 'Cancelled' };

    const all = [awaitingDispatch, failedDispatch, inTransitAck, delivered, cancelled];
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'awaiting_dispatch').length, 1);
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'failed_dispatch')[0].poNumber, 'PO-2');
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'in_transit')[0].poNumber, 'PO-3');
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'acknowledged')[0].poNumber, 'PO-3');
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'delivered')[0].poNumber, 'PO-4');
    assert.equal(filterPurchaseOrdersByApprovalStatus(all, 'cancelled')[0].poNumber, 'PO-5');

    assert.equal(canGeneratePoPdf('procurement_manager', awaitingDispatch), true);
    assert.equal(canGeneratePoPdf('viewer', awaitingDispatch), false);
    assert.equal(canDispatchPo('procurement_manager', { ...awaitingDispatch, currentDocumentId: 'doc-1' }), true);
    assert.equal(canDispatchPo('procurement_manager', { ...awaitingDispatch, currentDocumentId: null }), false);
    assert.equal(canRetryPoDispatch('procurement_manager', failedDispatch), true);
    assert.equal(canConfirmPoDelivery('procurement_manager', inTransitAck), true);
    assert.equal(canConfirmPoDelivery('procurement_manager', delivered), false);
    assert.equal(canCancelPo('procurement_manager', inTransitAck), false);
    assert.equal(canCancelPo('owner', inTransitAck), true);
    assert.equal(canCancelPo('owner', delivered), false);

    assert.equal(getDispatchStatusBadgeMeta('failed').label, 'Dispatch Failed');
    assert.equal(formatAuditActionLabel('po_supplier_acknowledged'), 'Supplier Accepted PO');
  });

  test('validates supplier shipment form and supporting attachments', () => {
    assert.match(
      validateSupplierShipmentForm({ shipmentRef: 'S', carrier: 'DHL', trackingNumber: '123' }) || '',
      /Shipment reference/i
    );
    const badFile = { name: 'virus.exe', size: 100 } as File;
    assert.match(
      validateSupplierShipmentForm({ shipmentRef: 'SHP-1', carrier: 'DHL', trackingNumber: '123', file: badFile }) || '',
      /PDF, PNG, JPG/i
    );
    assert.equal(
      validateSupplierShipmentForm({ shipmentRef: 'SHP-1', carrier: 'DHL', trackingNumber: '123' }),
      null
    );
  });
});

describe('Phase 6.4 — API Client Helpers (Authenticated & Public Portal)', () => {
  const originalFetch = globalThis.fetch;
  const originalStorage = (globalThis as any).localStorage;
  let captured: Array<{ url: string; headers: any; method?: string }> = [];

  beforeEach(() => {
    captured = [];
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

  test('sends authenticated execution calls and strips buyer headers on supplier portal calls', async () => {
    globalThis.fetch = (async (url: string, init?: any) => {
      captured.push({ url, headers: init?.headers || {}, method: init?.method });
      return new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as any;

    await generatePoPdfApi('po-1');
    await dispatchPoApi('po-1');
    await retryPoDispatchApi('po-1');
    await confirmPoDeliveryApi('po-1', { received_quantity: 4 });
    await cancelPoApi('po-1', { reason: 'Order superseded' });
    await getPoExecutionOverviewApi('po-1');

    // Public portal calls
    await getSupplierPoPortalApi('raw-tok-123');
    await acknowledgeSupplierPoApi('raw-tok-123', { supplier_reference: 'SO-9' });
    await raiseIssueSupplierPoApi('raw-tok-123', { reason: 'Wrong lead time' });

    assert.equal(captured.length, 9);
    assert.equal(captured[0].headers['X-Organization-ID'], 'org-1');
    assert.ok(captured[0].url.endsWith('/api/purchase-orders/po-1/generate-pdf'));
    assert.ok(captured[2].url.endsWith('/api/purchase-orders/po-1/dispatch/retry'));

    // Public calls MUST NOT leak X-Organization-ID or Authorization
    for (const pubCall of captured.slice(6)) {
      assert.equal(pubCall.headers['X-Organization-ID'], undefined);
      assert.equal(pubCall.headers['Authorization'], undefined);
    }
    assert.ok(captured[6].url.includes('/api/supplier/po/raw-tok-123'));
  });
});

describe('Phase 6.4 — UI Views & Supplier Portal Rendering', () => {
  test('PurchaseOrdersView and POExecutionDetailModal render execution actions, filters & failure history', () => {
    const po = mapBackendPoToUi({ ...ISSUED_APPROVED_PO, supplier_dispatch_status: 'failed' });
    const listHtml = renderToStaticMarkup(
      React.createElement(PurchaseOrdersView, {
        orders: [po],
        currentRole: 'procurement_manager',
        currentUserId: 'mgr-1',
        onUpdatePoStatus: () => {},
      })
    );
    assert.ok(listHtml.includes('Awaiting Dispatch'));
    assert.ok(listHtml.includes('Failed Dispatch'));
    assert.ok(listHtml.includes('Retry Dispatch'));

    const modalHtml = renderToStaticMarkup(
      React.createElement(POExecutionDetailModal, {
        po,
        overview: SAMPLE_EXECUTION_OVERVIEW,
        loading: false,
        error: null,
        currentRole: 'procurement_manager',
        busyAction: null,
        onClose: () => {},
        onRefresh: () => {},
        onGeneratePdf: () => {},
        onDownloadPdf: () => {},
        onRequestDispatch: () => {},
        onRequestConfirmDelivery: () => {},
        onRequestCancelPo: () => {},
      })
    );
    assert.ok(modalHtml.includes('PO-2026-0640'));
    assert.ok(modalHtml.includes('Dispatch History'));
    assert.ok(modalHtml.includes('Retry Failed Dispatch'));
    assert.ok(modalHtml.includes('Cancel PO'));
  });

  test('SupplierPOPortalView renders active order, expired/invalid states, and acknowledgement actions', () => {
    const activeHtml = renderToStaticMarkup(
      React.createElement(SupplierPOPortalView, {
        loading: false,
        errorStatus: null,
        errorMessage: null,
        po: SAMPLE_PORTAL_PO,
        submittingAction: false,
        actionFeedback: null,
        actionError: null,
        supplierRef: '',
        ackComments: '',
        issueModalOpen: false,
        issueReason: '',
        shipmentRef: '',
        carrier: '',
        trackingNumber: '',
        estimatedDeliveryDate: '',
        shipmentNotes: '',
        shipmentFile: null,
        deliveryDate: '2026-12-03',
        receivedQuantity: '',
        deliveryNotes: '',
        deliveryFile: null,
        onDownloadPdf: () => {},
        onChangeSupplierRef: () => {},
        onChangeAckComments: () => {},
        onAcceptPo: () => {},
        onOpenIssueModal: () => {},
        onCloseIssueModal: () => {},
        onChangeIssueReason: () => {},
        onSubmitIssue: () => {},
        onChangeShipmentRef: () => {},
        onChangeCarrier: () => {},
        onChangeTrackingNumber: () => {},
        onChangeEstimatedDeliveryDate: () => {},
        onChangeShipmentNotes: () => {},
        onSelectShipmentFile: () => {},
        onSubmitShipment: () => {},
        onChangeDeliveryDate: () => {},
        onChangeReceivedQuantity: () => {},
        onChangeDeliveryNotes: () => {},
        onSelectDeliveryFile: () => {},
        onSubmitDeliveryReport: () => {},
      })
    );
    assert.ok(activeHtml.includes('PO-2026-0640'));
    assert.ok(activeHtml.includes('Acme Precision Manufacturing'));
    assert.ok(activeHtml.includes('Download Official PO PDF'));
    assert.ok(activeHtml.includes('Accept Purchase Order'));
    assert.ok(activeHtml.includes('Raise Issue / Request Clarification'));
    assert.ok(activeHtml.includes('Submit Shipment Dispatch'));

    const expiredHtml = renderToStaticMarkup(
      React.createElement(SupplierPOPortalView, {
        loading: false,
        errorStatus: 410,
        errorMessage: 'This Purchase Order portal link has expired.',
        po: null,
        submittingAction: false,
        actionFeedback: null,
        actionError: null,
        supplierRef: '',
        ackComments: '',
        issueModalOpen: false,
        issueReason: '',
        shipmentRef: '',
        carrier: '',
        trackingNumber: '',
        estimatedDeliveryDate: '',
        shipmentNotes: '',
        shipmentFile: null,
        deliveryDate: '',
        receivedQuantity: '',
        deliveryNotes: '',
        deliveryFile: null,
        onDownloadPdf: () => {},
        onChangeSupplierRef: () => {},
        onChangeAckComments: () => {},
        onAcceptPo: () => {},
        onOpenIssueModal: () => {},
        onCloseIssueModal: () => {},
        onChangeIssueReason: () => {},
        onSubmitIssue: () => {},
        onChangeShipmentRef: () => {},
        onChangeCarrier: () => {},
        onChangeTrackingNumber: () => {},
        onChangeEstimatedDeliveryDate: () => {},
        onChangeShipmentNotes: () => {},
        onSelectShipmentFile: () => {},
        onSubmitShipment: () => {},
        onChangeDeliveryDate: () => {},
        onChangeReceivedQuantity: () => {},
        onChangeDeliveryNotes: () => {},
        onSelectDeliveryFile: () => {},
        onSubmitDeliveryReport: () => {},
      })
    );
    assert.ok(expiredHtml.includes('Purchase Order Link Unavailable'));
    assert.ok(expiredHtml.includes('This Purchase Order portal link has expired.'));
  });
});
