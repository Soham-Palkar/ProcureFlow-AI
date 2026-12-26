import React, { useEffect, useState } from 'react';
import { AlertCircle, Building2, Check, Loader2, Send, X } from 'lucide-react';
import {
  addRfqInvitationsApi,
  createRfqApi,
  publishRfqApi,
} from '../lib/api-client';
import { PurchaseRequest, RFQDetailRecord, Supplier } from '../types/procurement';

interface CreateRFQModalProps {
  open: boolean;
  onClose: () => void;
  purchaseRequests: PurchaseRequest[];
  initialPurchaseRequestId?: string;
  suppliers: Supplier[];
  onCreated: (rfq: RFQDetailRecord, publishedSummary?: string) => void;
}

function defaultDeadlineValue(): string {
  const dt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  dt.setMinutes(0, 0, 0);
  return dt.toISOString().slice(0, 16);
}

export const CreateRFQModal: React.FC<CreateRFQModalProps> = ({
  open,
  onClose,
  purchaseRequests,
  initialPurchaseRequestId,
  suppliers,
  onCreated,
}) => {
  const [selectedPrId, setSelectedPrId] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deliveryRequirements, setDeliveryRequirements] = useState('');
  const [deadline, setDeadline] = useState(defaultDeadlineValue());
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      const targetPr =
        purchaseRequests.find((p) => p.id === initialPurchaseRequestId) ||
        purchaseRequests[0];
      setSelectedPrId(targetPr?.id || '');
      setTitle(targetPr?.title || '');
      setDescription(targetPr?.notes || '');
      setDeliveryRequirements('');
      setDeadline(defaultDeadlineValue());
      setSelectedSupplierIds([]);
      setError(null);
    }
  }, [open, initialPurchaseRequestId, purchaseRequests]);

  if (!open) return null;

  const isSupplierEligible = (s: Supplier) =>
    (s.status || '').toLowerCase() === 'approved' &&
    Boolean(s.contactEmail && s.contactEmail.includes('@'));

  const toggleSupplier = (id: string) => {
    setSelectedSupplierIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (publishImmediately: boolean) => {
    setError(null);
    if (!selectedPrId) {
      setError('Select a purchase request first.');
      return;
    }
    if (!deadline) {
      setError('Submission deadline is required.');
      return;
    }
    const deadlineIso = new Date(deadline).toISOString();
    if (new Date(deadlineIso).getTime() <= Date.now()) {
      setError('Submission deadline must be in the future.');
      return;
    }
    if (publishImmediately && selectedSupplierIds.length === 0) {
      setError('Select at least one approved supplier before publishing an RFQ.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createRfqApi({
        purchase_request_id: selectedPrId,
        title: title.trim() || undefined,
        description: description.trim() || undefined,
        delivery_requirements: deliveryRequirements.trim() || undefined,
        submission_deadline: deadlineIso,
      });

      if (selectedSupplierIds.length > 0) {
        await addRfqInvitationsApi(created.id, selectedSupplierIds);
      }

      if (publishImmediately) {
        const pubRes = await publishRfqApi(created.id);
        const msg = `${pubRes.rfq.rfq_number} published (${pubRes.emails_sent}/${pubRes.total_invitations} emails sent).`;
        onCreated(pubRes.rfq, msg);
      } else {
        onCreated(created, `${created.rfq_number} saved as draft.`);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to create RFQ.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Create Request for Quotation"
    >
      <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-surface-container-low border-b border-outline-variant/20 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-on-surface">
              Create Request for Quotation (RFQ)
            </h2>
            <p className="text-xs text-secondary">
              Select an approved supplier panel and set a submission deadline.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-secondary hover:text-on-surface"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-error-container/20 border border-error-container/50 text-error flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-on-surface mb-1">
                Purchase Request *
              </label>
              <select
                value={selectedPrId}
                onChange={(e) => {
                  const pr = purchaseRequests.find((p) => p.id === e.target.value);
                  setSelectedPrId(e.target.value);
                  if (pr) {
                    setTitle(pr.title);
                    setDescription(pr.notes || '');
                  }
                }}
                className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface"
              >
                {purchaseRequests.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.title} ({pr.quantity} {pr.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-semibold text-on-surface mb-1">
                Submission Deadline *
              </label>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-on-surface mb-1">RFQ Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold text-on-surface mb-1">
                Supplier-Facing Scope
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Sanitized technical scope for suppliers..."
                className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface"
              />
            </div>

            <div>
              <label className="block font-semibold text-on-surface mb-1">
                Delivery Requirements
              </label>
              <textarea
                rows={2}
                value={deliveryRequirements}
                onChange={(e) => setDeliveryRequirements(e.target.value)}
                placeholder="e.g. DDP Plant 2, Packaging standard..."
                className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface"
              />
            </div>
          </div>

          {/* Approved Supplier Gate Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-on-surface flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-primary" />
                <span>Invite Suppliers (Approved Only)</span>
              </span>
              <span className="text-[11px] text-secondary">
                {selectedSupplierIds.length} selected
              </span>
            </div>

            <div className="max-h-48 overflow-y-auto rounded-xl border border-outline-variant/30 divide-y divide-outline-variant/20">
              {suppliers.length === 0 ? (
                <div className="p-4 text-center text-secondary">
                  No suppliers available in this organization.
                </div>
              ) : (
                suppliers.map((sup) => {
                  const eligible = isSupplierEligible(sup);
                  const checked = selectedSupplierIds.includes(sup.id);
                  return (
                    <label
                      key={sup.id}
                      className={`flex items-center justify-between gap-3 px-3 py-2.5 ${
                        eligible
                          ? 'hover:bg-surface-container-low/60 cursor-pointer'
                          : 'opacity-55 bg-surface-container-low/40 cursor-not-allowed'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={!eligible}
                          checked={checked}
                          onChange={() => eligible && toggleSupplier(sup.id)}
                          className="accent-primary"
                        />
                        <div className="min-w-0">
                          <span className="font-semibold text-on-surface block truncate">
                            {sup.name}
                          </span>
                          <span className="text-[11px] text-secondary block truncate">
                            {sup.contactEmail || 'No contact email'}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                          eligible
                            ? 'bg-emerald-500/10 text-emerald-700'
                            : 'bg-surface-container text-secondary'
                        }`}
                      >
                        {eligible ? 'Approved' : sup.status || 'Pending Review'}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-surface-container-low border-t border-outline-variant/20 flex flex-wrap justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 text-xs font-medium text-secondary hover:text-on-surface rounded-lg cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handleSubmit(false)}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-surface-container border border-outline-variant/40 text-on-surface rounded-lg hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save Draft</span>
          </button>
          <button
            type="button"
            onClick={() => handleSubmit(true)}
            disabled={submitting || selectedSupplierIds.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-primary text-on-primary rounded-lg hover:bg-primary-container cursor-pointer disabled:opacity-50"
          >
            {submitting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>Publish &amp; Send Invitations</span>
          </button>
        </div>
      </div>
    </div>
  );
};
