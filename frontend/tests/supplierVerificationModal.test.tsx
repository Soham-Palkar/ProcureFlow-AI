import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  SupplierReviewModal,
  evaluateSupplierChecklistState,
} from '../src/components/SupplierReviewModal';
import { ChecklistItem, SupplierReviewDetail } from '../src/types/procurement';

function makeChecklist(overrides: Record<string, ChecklistItem['status']> = {}): ChecklistItem[] {
  const base: ChecklistItem[] = [
    { key: 'company_identity', label: 'Company identity verified', status: 'pending', is_mandatory: true, notes: '' },
    { key: 'contact_info', label: 'Contact information verified', status: 'pending', is_mandatory: true, notes: '' },
    { key: 'business_registration', label: 'Business registration verified', status: 'pending', is_mandatory: true, notes: '' },
    { key: 'tax_info', label: 'Tax information verified', status: 'pending', is_mandatory: true, notes: '' },
    { key: 'documents_reviewed', label: 'Required documents reviewed', status: 'pending', is_mandatory: true, notes: '' },
    { key: 'certifications', label: 'Certifications checked', status: 'pending', is_mandatory: false, notes: '' },
    { key: 'banking_details', label: 'Banking details verified, if required', status: 'pending', is_mandatory: false, notes: '' },
  ];
  return base.map((item) => ({
    ...item,
    status: overrides[item.key] ?? item.status,
  }));
}

function makeReview(checklist: ChecklistItem[]): SupplierReviewDetail {
  return {
    id: 'rev-1',
    supplier_id: 'sup-1',
    organization_id: 'org-1',
    supplier_name: 'Precision Valves Corp',
    supplier_status: 'under_review',
    is_contact_verified: false,
    checklist,
    documents: [],
    audit_logs: [],
  };
}

describe('Supplier Verification Checklist & Modal Guards', () => {
  test('all 5 checks verified and saved enables approval and displays 5/5', () => {
    const allVerified = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'verified',
      documents_reviewed: 'verified',
    });
    const summary = evaluateSupplierChecklistState(allVerified, allVerified);
    assert.equal(summary.verifiedCount, 5);
    assert.equal(summary.totalMandatory, 5);
    assert.equal(summary.allMandatoryPassed, true);
    assert.equal(summary.hasUnsavedChecklistChanges, false);
    assert.equal(summary.canApprove, true);

    const html = renderToStaticMarkup(
      <SupplierReviewModal
        supplierId="sup-1"
        isOpen
        disableAutoFetch
        onClose={() => {}}
        initialReview={makeReview(allVerified)}
        initialChecklist={allVerified}
      />
    );
    assert.ok(html.includes('5/5'));
    assert.ok(!html.includes('Unsaved changes — click Save Progress before approving'));
  });

  test('any mandatory check pending or failed blocks approval', () => {
    const onePending = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'verified',
      documents_reviewed: 'pending',
    });
    const resPending = evaluateSupplierChecklistState(onePending, onePending);
    assert.equal(resPending.allMandatoryPassed, false);
    assert.equal(resPending.canApprove, false);
    assert.deepEqual(resPending.incompleteLabels, ['Required documents reviewed']);

    const oneFailed = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'failed',
      documents_reviewed: 'verified',
    });
    const resFailed = evaluateSupplierChecklistState(oneFailed, oneFailed);
    assert.equal(resFailed.allMandatoryPassed, false);
    assert.equal(resFailed.canApprove, false);
    assert.deepEqual(resFailed.incompleteLabels, ['Tax information verified']);
  });

  test('unsaved checklist changes cannot approve even when UI shows 5/5', () => {
    const savedPending = makeChecklist();
    const localVerified = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'verified',
      documents_reviewed: 'verified',
    });
    const summary = evaluateSupplierChecklistState(localVerified, savedPending);
    assert.equal(summary.allMandatoryPassed, true);
    assert.equal(summary.hasUnsavedChecklistChanges, true);
    assert.equal(summary.canApprove, false);

    const html = renderToStaticMarkup(
      <SupplierReviewModal
        supplierId="sup-1"
        isOpen
        disableAutoFetch
        onClose={() => {}}
        initialReview={makeReview(savedPending)}
        initialChecklist={localVerified}
      />
    );
    assert.ok(html.includes('Unsaved changes — click Save Progress before approving'));
    assert.ok(html.includes('Save Progress *'));
  });

  test('N/A handling passes mandatory checks when saved and ignores optional pending checks', () => {
    const withNa = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'not_applicable',
      documents_reviewed: 'verified',
      certifications: 'failed',
      banking_details: 'pending',
    });
    const summary = evaluateSupplierChecklistState(withNa, withNa);
    assert.equal(summary.verifiedCount, 5);
    assert.equal(summary.allMandatoryPassed, true);
    assert.equal(summary.canApprove, true);
  });

  test('renders exact backend validation reason inside open confirmation dialog', () => {
    const allVerified = makeChecklist({
      company_identity: 'verified',
      contact_info: 'verified',
      business_registration: 'verified',
      tax_info: 'verified',
      documents_reviewed: 'verified',
    });
    const reason =
      'Cannot approve supplier: the following mandatory verification checks are incomplete or failed: Tax information verified.';
    const html = renderToStaticMarkup(
      <SupplierReviewModal
        supplierId="sup-1"
        isOpen
        disableAutoFetch
        onClose={() => {}}
        initialReview={makeReview(allVerified)}
        initialChecklist={allVerified}
        initialActionDialog="approve"
        initialActionError={reason}
      />
    );
    assert.ok(html.includes(reason));
  });
});
