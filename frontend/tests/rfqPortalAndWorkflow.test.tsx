import test, { describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  ApiError,
  getSupplierPortalRfqApi,
  publishRfqApi,
  remindRfqInvitationApi,
  submitSupplierPortalQuotationApi,
} from '../src/lib/api-client';
import {
  computeInvitationProgress,
  MAX_PORTAL_FILE_SIZE_BYTES,
  validatePortalQuotationFile,
  validatePortalQuotationInput,
} from '../src/lib/rfq-portal-helpers';
import { SupplierPortalView } from '../src/pages/SupplierRFQPortalPage';
import { RFQInvitationsPanel } from '../src/components/RFQsView';
import { RFQDetailRecord, SupplierPortalRFQ } from '../src/types/procurement';

const SAMPLE_PORTAL_RFQ: SupplierPortalRFQ = {
  rfq_number: 'RFQ-2026-0101',
  title: 'High-Speed CNC Spindles',
  description: 'Water-cooled 15kW spindles for precision machining',
  category: 'Tooling',
  quantity: 10,
  unit: 'units',
  specifications: { power: '15 kW', cooling: 'water-cooled' },
  delivery_requirements: 'DDP Bengaluru',
  required_by: '2026-12-20',
  submission_deadline: '2026-12-10T12:00:00Z',
  rfq_status: 'published',
  organization_name: 'Acme Aerospace Pvt Ltd',
  supplier_name: 'Apex Precision Ltd',
  invitation_status: 'viewed',
  submitted_at: null,
  declined_at: null,
  can_submit: true,
  can_decline: true,
};

const SAMPLE_INTERNAL_RFQ: RFQDetailRecord = {
  id: 'rfq-1',
  organization_id: 'org-1',
  purchase_request_id: 'pr-1',
  rfq_number: 'RFQ-2026-0101',
  title: 'High-Speed CNC Spindles',
  description: 'Scope',
  category: 'Tooling',
  quantity: 10,
  unit: 'units',
  specifications: { power: '15 kW' },
  delivery_requirements: 'DDP Bengaluru',
  required_by: '2026-12-20',
  submission_deadline: '2026-12-10T12:00:00Z',
  status: 'published',
  created_by: 'user-1',
  invitation_count: 3,
  invitations: [
    {
      id: 'inv-1',
      organization_id: 'org-1',
      rfq_id: 'rfq-1',
      supplier_id: 'sup-1',
      supplier_name: 'Apex Precision Ltd',
      supplier_email: 'bids@apex.example',
      status: 'submitted',
      reminder_count: 0,
      last_email_status: 'sent',
    },
    {
      id: 'inv-2',
      organization_id: 'org-1',
      rfq_id: 'rfq-1',
      supplier_id: 'sup-2',
      supplier_name: 'Metro Tools Co',
      supplier_email: 'sales@metro.example',
      status: 'delivery_failed',
      reminder_count: 0,
      last_email_status: 'failed',
      last_email_error: 'SMTP timeout',
    },
    {
      id: 'inv-3',
      organization_id: 'org-1',
      rfq_id: 'rfq-1',
      supplier_id: 'sup-3',
      supplier_name: 'Global Spindles Inc',
      supplier_email: 'rfq@global.example',
      status: 'viewed',
      reminder_count: 1,
      last_reminded_at: '2026-12-01T00:00:00Z',
      last_email_status: 'sent',
    },
  ],
};

function renderPortalWithOverrides(overrides: Partial<React.ComponentProps<typeof SupplierPortalView>> = {}) {
  return renderToStaticMarkup(
    <SupplierPortalView
      loading={false}
      errorStatus={null}
      errorMessage={null}
      rfq={SAMPLE_PORTAL_RFQ}
      submissionResult={null}
      declineResult={null}
      totalAmount=""
      currency="INR"
      deliveryDays=""
      warranty=""
      paymentTerms=""
      supplierNotes=""
      selectedFile={null}
      formError={null}
      submitting={false}
      declining={false}
      declineModalOpen={false}
      declineReason=""
      onChangeTotalAmount={() => {}}
      onChangeCurrency={() => {}}
      onChangeDeliveryDays={() => {}}
      onChangeWarranty={() => {}}
      onChangePaymentTerms={() => {}}
      onChangeSupplierNotes={() => {}}
      onSelectFile={() => {}}
      onSubmitQuotation={() => {}}
      onOpenDeclineModal={() => {}}
      onCloseDeclineModal={() => {}}
      onChangeDeclineReason={() => {}}
      onConfirmDecline={() => {}}
      {...overrides}
    />
  );
}

describe('Phase 6.2 — Frontend Supplier Portal & Internal RFQ Management', () => {
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = (globalThis as any).localStorage;
  const originalSessionStorage = (globalThis as any).sessionStorage;

  beforeEach(() => {
    const store: Record<string, string> = {
      procureflow_active_org_id: 'org-1234',
    };
    (globalThis as any).localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => {
        store[k] = v;
      },
      removeItem: (k: string) => {
        delete store[k];
      },
    };
    (globalThis as any).sessionStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('sessionStorage must not be used for tokens');
      },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).localStorage = originalLocalStorage;
    (globalThis as any).sessionStorage = originalSessionStorage;
  });

  test('1. Public supplier portal route is registered outside ProtectedRoute and sends no internal auth headers', async () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/App.tsx'),
      'utf-8'
    );
    assert.match(appSource, /<Route path="\/supplier\/rfq\/:token" element=\{<SupplierRFQPortalPage \/>\} \/>/);

    // Verify portal page does not persist tokens in localStorage or sessionStorage
    const portalSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/pages/SupplierRFQPortalPage.tsx'),
      'utf-8'
    );
    assert.doesNotMatch(portalSource, /localStorage/);
    assert.doesNotMatch(portalSource, /sessionStorage/);

    const calls: Array<{ url: string; headers: any }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers || {} });
      return new Response(JSON.stringify(SAMPLE_PORTAL_RFQ), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const data = await getSupplierPortalRfqApi('tok_abc_123');
    assert.equal(data.rfq_number, 'RFQ-2026-0101');
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/api/rfq-portal/tok_abc_123'));
    assert.equal(calls[0].headers['Authorization'], undefined);
    assert.equal(calls[0].headers['X-Organization-ID'], undefined);
  });

  test('2. Invalid (404) and expired/closed (410) invitation states render clear views', () => {
    const invalidHtml = renderPortalWithOverrides({
      rfq: null,
      errorStatus: 404,
      errorMessage: 'Invalid RFQ invitation link.',
    });
    assert.match(invalidHtml, /Invalid RFQ Invitation Link/);
    assert.match(invalidHtml, /Invalid RFQ invitation link\./);

    const expiredHtml = renderPortalWithOverrides({
      rfq: null,
      errorStatus: 410,
      errorMessage: 'This RFQ invitation has expired because the submission deadline has passed.',
    });
    assert.match(expiredHtml, /RFQ Closed or Invitation Expired/);
    assert.match(expiredHtml, /submission deadline has passed/);
  });

  test('3. Form and document upload validation rejects bad amounts, currencies, delivery days, and invalid/oversized files', () => {
    const validFile = { name: 'quotation.pdf', size: 2048 };

    assert.match(
      validatePortalQuotationInput({
        totalAmount: '-5',
        currency: 'INR',
        deliveryDays: '10',
        file: validFile,
      }) || '',
      /greater than zero/
    );

    assert.match(
      validatePortalQuotationInput({
        totalAmount: '15000',
        currency: '12$',
        deliveryDays: '10',
        file: validFile,
      }) || '',
      /3-letter ISO/
    );

    assert.match(
      validatePortalQuotationInput({
        totalAmount: '15000',
        currency: 'USD',
        deliveryDays: '-1',
        file: validFile,
      }) || '',
      /whole number between 0 and 3650/
    );

    assert.match(validatePortalQuotationFile(null) || '', /attach your quotation document/);
    assert.match(
      validatePortalQuotationFile({ name: 'quote.txt', size: 100 }) || '',
      /Unsupported file format/
    );
    assert.match(
      validatePortalQuotationFile({ name: 'empty.pdf', size: 0 }) || '',
      /empty/
    );
    assert.match(
      validatePortalQuotationFile({
        name: 'huge.xlsx',
        size: MAX_PORTAL_FILE_SIZE_BYTES + 1,
      }) || '',
      /10 MB/
    );

    assert.equal(
      validatePortalQuotationInput({
        totalAmount: '15250.50',
        currency: 'USD',
        deliveryDays: '14',
        file: { name: 'offer.xlsx', size: 4096 },
      }),
      null
    );
  });

  test('4. Active portal displays sanitized specs, submission progress, confirmation, and decline views', () => {
    const activeHtml = renderPortalWithOverrides({
      totalAmount: '15000',
      deliveryDays: '10',
    });
    assert.match(activeHtml, /RFQ-2026-0101/);
    assert.match(activeHtml, /Acme Aerospace Pvt Ltd/);
    assert.match(activeHtml, /15 kW/);
    assert.match(activeHtml, /water-cooled/);
    assert.match(activeHtml, /Submit Quotation/);
    assert.match(activeHtml, /Decline Invitation/);

    const submittingHtml = renderPortalWithOverrides({ submitting: true });
    assert.match(submittingHtml, /Submitting Quotation\.\.\./);

    const confirmedHtml = renderPortalWithOverrides({
      submissionResult: {
        message: 'Quotation submitted successfully and queued for verification.',
        rfq_number: 'RFQ-2026-0101',
        invitation_status: 'submitted',
        submitted_at: '2026-12-01T10:00:00Z',
        analysis_status: 'not_analyzed',
      },
    });
    assert.match(confirmedHtml, /Quotation Submitted/);
    assert.match(confirmedHtml, /Thank you, Apex Precision Ltd/);
    assert.match(confirmedHtml, /RFQ-2026-0101/);

    const declinedHtml = renderPortalWithOverrides({
      declineResult: {
        message: 'You have declined this RFQ invitation.',
        rfq_number: 'RFQ-2026-0101',
        invitation_status: 'declined',
        declined_at: '2026-12-01T10:05:00Z',
      },
    });
    assert.match(declinedHtml, /RFQ Invitation Declined/);
  });

  test('5. Portal API failure and error alert rendering behave properly', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ detail: 'A quotation has already been submitted for this invitation.' }), {
        status: 409,
        statusText: 'Conflict',
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    await assert.rejects(
      () => submitSupplierPortalQuotationApi('tok_abc', new FormData()),
      (err: any) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 409);
        assert.match(err.message, /already been submitted/);
        return true;
      }
    );

    const errHtml = renderPortalWithOverrides({
      formError: 'A quotation has already been submitted for this invitation.',
    });
    assert.match(errHtml, /role="alert"/);
    assert.match(errHtml, /already been submitted/);
  });

  test('6. Internal invitation status panel renders progress, delivery failures, and reminder/retry actions', async () => {
    const progress = computeInvitationProgress(SAMPLE_INTERNAL_RFQ.invitations);
    assert.equal(progress.total, 3);
    assert.equal(progress.submitted, 1);
    assert.equal(progress.failed, 1);
    assert.equal(progress.viewed, 1);

    const panelHtml = renderToStaticMarkup(
      <RFQInvitationsPanel
        rfq={SAMPLE_INTERNAL_RFQ}
        remindingId={null}
        onRemind={() => {}}
      />
    );

    assert.match(panelHtml, /Supplier Response Progress \(1 of 3 Submitted\)/);
    assert.match(panelHtml, /Apex Precision Ltd/);
    assert.match(panelHtml, /Submitted/);
    assert.match(panelHtml, /Delivery Failed/);
    assert.match(panelHtml, /SMTP timeout/);
    assert.match(panelHtml, /Retry Email/);
    assert.match(panelHtml, /Send Reminder/);

    // Verify internal API endpoints send X-Organization-ID header
    const calls: Array<{ url: string; headers: any }> = [];
    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers || {} });
      return new Response(
        JSON.stringify({
          rfq: SAMPLE_INTERNAL_RFQ,
          total_invitations: 3,
          emails_sent: 2,
          emails_failed: 1,
          warnings: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    await publishRfqApi('rfq-1');
    await remindRfqInvitationApi('rfq-1', 'inv-2');
    assert.ok(calls[0].url.endsWith('/api/rfqs/rfq-1/publish'));
    assert.equal(calls[0].headers['X-Organization-ID'], 'org-1234');
    assert.ok(calls[1].url.endsWith('/api/rfqs/rfq-1/invitations/inv-2/remind'));
  });
});
