import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  Ban,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Loader2,
  Package,
  Send,
  ShieldCheck,
  UploadCloud,
  XCircle,
} from 'lucide-react';
import {
  declineSupplierPortalRfqApi,
  getSupplierPortalRfqApi,
  submitSupplierPortalQuotationApi,
} from '../lib/api-client';
import { validatePortalQuotationInput } from '../lib/rfq-portal-helpers';
import {
  SupplierPortalDeclineResponse,
  SupplierPortalRFQ,
  SupplierPortalSubmissionResponse,
} from '../types/procurement';

export interface SupplierPortalViewProps {
  loading: boolean;
  errorStatus: number | null;
  errorMessage: string | null;
  rfq: SupplierPortalRFQ | null;
  submissionResult: SupplierPortalSubmissionResponse | null;
  declineResult: SupplierPortalDeclineResponse | null;
  totalAmount: string;
  currency: string;
  deliveryDays: string;
  warranty: string;
  paymentTerms: string;
  supplierNotes: string;
  selectedFile: File | null;
  formError: string | null;
  submitting: boolean;
  declining: boolean;
  declineModalOpen: boolean;
  declineReason: string;
  onChangeTotalAmount: (val: string) => void;
  onChangeCurrency: (val: string) => void;
  onChangeDeliveryDays: (val: string) => void;
  onChangeWarranty: (val: string) => void;
  onChangePaymentTerms: (val: string) => void;
  onChangeSupplierNotes: (val: string) => void;
  onSelectFile: (file: File | null) => void;
  onSubmitQuotation: (e: React.FormEvent) => void;
  onOpenDeclineModal: () => void;
  onCloseDeclineModal: () => void;
  onChangeDeclineReason: (val: string) => void;
  onConfirmDecline: () => void;
}

function formatPortalDate(iso?: string | null): string {
  if (!iso) return 'Not specified';
  try {
    return new Date(iso).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export const SupplierPortalView: React.FC<SupplierPortalViewProps> = ({
  loading,
  errorStatus,
  errorMessage,
  rfq,
  submissionResult,
  declineResult,
  totalAmount,
  currency,
  deliveryDays,
  warranty,
  paymentTerms,
  supplierNotes,
  selectedFile,
  formError,
  submitting,
  declining,
  declineModalOpen,
  declineReason,
  onChangeTotalAmount,
  onChangeCurrency,
  onChangeDeliveryDays,
  onChangeWarranty,
  onChangePaymentTerms,
  onChangeSupplierNotes,
  onSelectFile,
  onSubmitQuotation,
  onOpenDeclineModal,
  onCloseDeclineModal,
  onChangeDeclineReason,
  onConfirmDecline,
}) => {
  return (
    <div className="min-h-screen bg-surface-container-low text-on-surface flex flex-col">
      {/* Sanitized Top Bar */}
      <header className="bg-surface-container-lowest border-b border-outline-variant/30 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center font-bold text-sm">
              PF
            </div>
            <div>
              <span className="text-sm font-semibold text-on-surface block leading-tight">
                ProcureFlow Supplier Portal
              </span>
              <span className="text-[11px] text-secondary">
                Secure Request for Quotation Response
              </span>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-secondary bg-surface-container px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5 text-primary" />
            <span>Encrypted Single-Supplier Link</span>
          </span>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8">
        {/* Loading */}
        {loading && (
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-14 text-center shadow-xs space-y-3">
            <Loader2 className="w-8 h-8 text-primary animate-spin mx-auto" />
            <p className="text-sm font-semibold text-on-surface">Validating RFQ Invitation...</p>
            <p className="text-xs text-secondary">
              Verifying your secure supplier link and loading specifications.
            </p>
          </div>
        )}

        {/* Invalid / Expired / Closed Link States */}
        {!loading && errorMessage && (
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-10 text-center max-w-xl mx-auto shadow-xs space-y-4">
            <div
              className={`w-12 h-12 rounded-xl flex items-center justify-center mx-auto ${
                errorStatus === 410
                  ? 'bg-amber-500/15 text-amber-700'
                  : 'bg-error-container/30 text-error'
              }`}
            >
              {errorStatus === 410 ? (
                <Clock className="w-6 h-6" />
              ) : (
                <XCircle className="w-6 h-6" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-semibold text-on-surface">
                {errorStatus === 410
                  ? 'RFQ Closed or Invitation Expired'
                  : 'Invalid RFQ Invitation Link'}
              </h1>
              <p className="text-xs text-secondary mt-2 leading-relaxed">{errorMessage}</p>
            </div>
            <p className="text-[11px] text-secondary pt-2 border-t border-outline-variant/20">
              Please contact the buyer organization if you believe you need a new invitation link.
            </p>
          </div>
        )}

        {/* Submission Confirmation Page */}
        {!loading && !errorMessage && rfq && (submissionResult || rfq.invitation_status === 'submitted') && (
          <div className="bg-surface-container-lowest rounded-2xl border border-emerald-500/30 p-10 text-center max-w-xl mx-auto shadow-xs space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                Quotation Submitted
              </span>
              <h1 className="text-xl font-semibold text-on-surface mt-1">
                Thank you, {rfq.supplier_name}
              </h1>
              <p className="text-xs text-secondary mt-2 leading-relaxed">
                {submissionResult?.message ||
                  `Your quotation for ${rfq.rfq_number} (${rfq.title}) has been received by ${rfq.organization_name}.`}
              </p>
            </div>

            <div className="bg-surface-container-low rounded-xl p-4 text-xs text-left space-y-2 border border-outline-variant/20">
              <div className="flex justify-between">
                <span className="text-secondary">RFQ Reference:</span>
                <span className="font-mono font-semibold text-on-surface">
                  {submissionResult?.rfq_number || rfq.rfq_number}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Buyer Organization:</span>
                <span className="font-medium text-on-surface">{rfq.organization_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Submitted At:</span>
                <span className="font-medium text-on-surface">
                  {formatPortalDate(submissionResult?.submitted_at || rfq.submitted_at)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Declined Confirmation State */}
        {!loading &&
          !errorMessage &&
          rfq &&
          !submissionResult &&
          rfq.invitation_status !== 'submitted' &&
          (declineResult || rfq.invitation_status === 'declined') && (
            <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-10 text-center max-w-xl mx-auto shadow-xs space-y-4">
              <div className="w-12 h-12 rounded-xl bg-surface-container text-secondary flex items-center justify-center mx-auto">
                <Ban className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-on-surface">RFQ Invitation Declined</h1>
                <p className="text-xs text-secondary mt-2 leading-relaxed">
                  {declineResult?.message ||
                    `You have declined RFQ ${rfq.rfq_number} (${rfq.title}) from ${rfq.organization_name}.`}
                </p>
              </div>
              <div className="text-[11px] text-secondary">
                Recorded at: {formatPortalDate(declineResult?.declined_at || rfq.declined_at)}
              </div>
            </div>
          )}

        {/* Active RFQ Details + Submission Form */}
        {!loading &&
          !errorMessage &&
          rfq &&
          !submissionResult &&
          !declineResult &&
          rfq.invitation_status !== 'submitted' &&
          rfq.invitation_status !== 'declined' && (
            <div className="space-y-6">
              {/* RFQ Details Card */}
              <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-6 shadow-xs space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-outline-variant/20 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-primary-fixed/40 text-primary">
                        {rfq.rfq_number}
                      </span>
                      {rfq.category && (
                        <span className="text-[11px] px-2 py-0.5 rounded bg-surface-container text-secondary font-medium">
                          {rfq.category}
                        </span>
                      )}
                    </div>
                    <h1 className="text-xl font-semibold text-on-surface">{rfq.title}</h1>
                    <p className="text-xs text-secondary flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-primary" />
                      <span>
                        Issued by <strong className="text-on-surface">{rfq.organization_name}</strong> for{' '}
                        <strong className="text-on-surface">{rfq.supplier_name}</strong>
                      </span>
                    </p>
                  </div>

                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2 text-xs shrink-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 block">
                      Submission Deadline
                    </span>
                    <span className="font-semibold text-amber-950 flex items-center gap-1.5 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-amber-700" />
                      {formatPortalDate(rfq.submission_deadline)}
                    </span>
                  </div>
                </div>

                {/* Summary Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20">
                    <span className="text-[11px] text-secondary flex items-center gap-1">
                      <Package className="w-3.5 h-3.5" /> Required Quantity
                    </span>
                    <p className="font-semibold text-on-surface text-sm mt-1">
                      {rfq.quantity.toLocaleString()} {rfq.unit || 'units'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20">
                    <span className="text-[11px] text-secondary flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" /> Required By
                    </span>
                    <p className="font-semibold text-on-surface text-sm mt-1">
                      {rfq.required_by || 'Per quotation schedule'}
                    </p>
                  </div>

                  <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/20">
                    <span className="text-[11px] text-secondary block">Delivery Requirements</span>
                    <p className="font-medium text-on-surface mt-1">
                      {rfq.delivery_requirements || 'Standard commercial delivery'}
                    </p>
                  </div>
                </div>

                {rfq.description && (
                  <div className="text-xs text-secondary leading-relaxed bg-surface-container-low/60 p-3.5 rounded-xl border border-outline-variant/20">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-on-surface block mb-1">
                      Scope &amp; Instructions
                    </span>
                    {rfq.description}
                  </div>
                )}

                {/* Technical Specifications Table */}
                <div className="space-y-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-secondary">
                    Technical Specifications
                  </h2>
                  {rfq.specifications && Object.keys(rfq.specifications).length > 0 ? (
                    <div className="overflow-x-auto rounded-xl border border-outline-variant/30">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-surface-container-low text-secondary text-[11px] font-semibold uppercase border-b border-outline-variant/30">
                            <th className="py-2 px-3">Requirement</th>
                            <th className="py-2 px-3">Target Specification</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-outline-variant/20">
                          {Object.entries(rfq.specifications).map(([key, value]) => (
                            <tr key={key}>
                              <td className="py-2 px-3 font-medium text-on-surface">{key}</td>
                              <td className="py-2 px-3 font-mono text-secondary">
                                {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-secondary italic">
                      No structured specifications attached; refer to scope summary above.
                    </p>
                  )}
                </div>
              </div>

              {/* Quotation Submission Form */}
              <form
                onSubmit={onSubmitQuotation}
                className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 p-6 shadow-xs space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline-variant/20 pb-3">
                  <div>
                    <h2 className="text-base font-semibold text-on-surface">
                      Submit Your Quotation
                    </h2>
                    <p className="text-xs text-secondary">
                      Provide your commercial terms and attach your signed quotation PDF or XLSX.
                    </p>
                  </div>
                  {rfq.can_decline && (
                    <button
                      type="button"
                      onClick={onOpenDeclineModal}
                      disabled={submitting || declining}
                      className="text-xs font-medium text-secondary hover:text-error px-3 py-1.5 rounded-lg border border-outline-variant/40 hover:border-error/40 transition-colors cursor-pointer"
                    >
                      Decline Invitation
                    </button>
                  )}
                </div>

                {formError && (
                  <div
                    role="alert"
                    className="p-3 bg-error-container/20 border border-error-container/50 rounded-xl text-xs text-error flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                  <div>
                    <label
                      htmlFor="portal-total-amount"
                      className="block font-semibold text-on-surface mb-1"
                    >
                      Total Quoted Amount *
                    </label>
                    <input
                      id="portal-total-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={totalAmount}
                      onChange={(e) => onChangeTotalAmount(e.target.value)}
                      placeholder="e.g. 12500.00"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="portal-currency"
                      className="block font-semibold text-on-surface mb-1"
                    >
                      Currency *
                    </label>
                    <select
                      id="portal-currency"
                      value={currency}
                      onChange={(e) => onChangeCurrency(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                    >
                      <option value="INR">INR</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="portal-delivery-days"
                      className="block font-semibold text-on-surface mb-1"
                    >
                      Delivery Lead Time (Days) *
                    </label>
                    <input
                      id="portal-delivery-days"
                      type="number"
                      min="0"
                      max="3650"
                      required
                      value={deliveryDays}
                      onChange={(e) => onChangeDeliveryDays(e.target.value)}
                      placeholder="e.g. 14"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <label
                      htmlFor="portal-warranty"
                      className="block font-semibold text-on-surface mb-1"
                    >
                      Warranty Coverage
                    </label>
                    <input
                      id="portal-warranty"
                      type="text"
                      value={warranty}
                      onChange={(e) => onChangeWarranty(e.target.value)}
                      placeholder="e.g. 24 months manufacturer warranty"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="portal-payment-terms"
                      className="block font-semibold text-on-surface mb-1"
                    >
                      Payment Terms
                    </label>
                    <input
                      id="portal-payment-terms"
                      type="text"
                      value={paymentTerms}
                      onChange={(e) => onChangePaymentTerms(e.target.value)}
                      placeholder="e.g. Net 30 Days"
                      className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>

                <div className="text-xs">
                  <label
                    htmlFor="portal-supplier-notes"
                    className="block font-semibold text-on-surface mb-1"
                  >
                    Technical / Commercial Notes
                  </label>
                  <textarea
                    id="portal-supplier-notes"
                    rows={3}
                    value={supplierNotes}
                    onChange={(e) => onChangeSupplierNotes(e.target.value)}
                    placeholder="Optional clarifications, Incoterms, validity period, or spec notes..."
                    className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-on-surface focus:outline-hidden focus:ring-2 focus:ring-primary"
                  />
                </div>

                {/* File Upload */}
                <div className="text-xs">
                  <label
                    htmlFor="portal-document-file"
                    className="block font-semibold text-on-surface mb-1.5"
                  >
                    Quotation Document (.pdf or .xlsx, max 10 MB) *
                  </label>
                  <label
                    htmlFor="portal-document-file"
                    className="flex flex-col items-center justify-center p-5 rounded-xl border-2 border-dashed border-outline-variant/50 bg-surface-container-low/50 hover:bg-surface-container-low cursor-pointer transition-colors"
                  >
                    {selectedFile ? (
                      <div className="flex items-center gap-2 text-on-surface font-medium">
                        <FileSpreadsheet className="w-5 h-5 text-primary" />
                        <span>{selectedFile.name}</span>
                        <span className="text-secondary">
                          ({(selectedFile.size / 1024).toFixed(1)} KB)
                        </span>
                      </div>
                    ) : (
                      <>
                        <UploadCloud className="w-6 h-6 text-primary mb-1.5" />
                        <span className="font-medium text-on-surface">
                          Click to attach quotation file
                        </span>
                        <span className="text-[11px] text-secondary mt-0.5">
                          Supported formats: PDF or XLSX up to 10 MB
                        </span>
                      </>
                    )}
                    <input
                      id="portal-document-file"
                      type="file"
                      accept=".pdf,.xlsx"
                      onChange={(e) => onSelectFile(e.target.files?.[0] || null)}
                      className="sr-only"
                    />
                  </label>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={submitting || !rfq.can_submit}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>{submitting ? 'Submitting Quotation...' : 'Submit Quotation'}</span>
                  </button>
                </div>
              </form>
            </div>
          )}
      </main>

      {/* Decline Modal */}
      {declineModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs">
          <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/30 shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-semibold text-on-surface">Decline RFQ Invitation</h3>
            <p className="text-xs text-secondary">
              Let the buyer know why your company is declining to submit a quotation (optional).
            </p>
            <textarea
              rows={3}
              value={declineReason}
              onChange={(e) => onChangeDeclineReason(e.target.value)}
              placeholder="e.g. Outside current production capacity or lead time constraints"
              className="w-full px-3 py-2 rounded-lg bg-surface-container-low border border-outline-variant/40 text-xs text-on-surface"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseDeclineModal}
                disabled={declining}
                className="px-3 py-1.5 text-xs font-medium text-secondary hover:text-on-surface rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirmDecline}
                disabled={declining}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-error text-on-error rounded-lg cursor-pointer disabled:opacity-50"
              >
                {declining && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Confirm Decline</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const SupplierRFQPortalPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();

  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [rfq, setRfq] = useState<SupplierPortalRFQ | null>(null);

  const [totalAmount, setTotalAmount] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [deliveryDays, setDeliveryDays] = useState('');
  const [warranty, setWarranty] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submissionResult, setSubmissionResult] =
    useState<SupplierPortalSubmissionResponse | null>(null);

  const [declineModalOpen, setDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [declining, setDeclining] = useState(false);
  const [declineResult, setDeclineResult] =
    useState<SupplierPortalDeclineResponse | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!token) {
        setErrorStatus(404);
        setErrorMessage('Invalid RFQ invitation link.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorStatus(null);
      setErrorMessage(null);
      try {
        const data = await getSupplierPortalRfqApi(token);
        if (active) setRfq(data);
      } catch (err: any) {
        if (active) {
          setErrorStatus(err?.status ?? 500);
          setErrorMessage(err?.message || 'Unable to load RFQ invitation.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmitQuotation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const validationError = validatePortalQuotationInput({
      totalAmount,
      currency,
      deliveryDays,
      file: selectedFile,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const formData = new FormData();
    formData.append('total_amount', totalAmount.trim());
    formData.append('currency', currency.trim().toUpperCase());
    formData.append('delivery_days', deliveryDays.trim());
    if (warranty.trim()) formData.append('warranty', warranty.trim());
    if (paymentTerms.trim()) formData.append('payment_terms', paymentTerms.trim());
    if (supplierNotes.trim()) formData.append('supplier_notes', supplierNotes.trim());
    if (selectedFile) formData.append('file', selectedFile);

    setSubmitting(true);
    try {
      const res = await submitSupplierPortalQuotationApi(token, formData);
      setSubmissionResult(res);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to submit quotation. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDecline = async () => {
    setDeclining(true);
    setFormError(null);
    try {
      const res = await declineSupplierPortalRfqApi(token, declineReason.trim() || undefined);
      setDeclineResult(res);
      setDeclineModalOpen(false);
    } catch (err: any) {
      setFormError(err?.message || 'Unable to record decline.');
      setDeclineModalOpen(false);
    } finally {
      setDeclining(false);
    }
  };

  return (
    <SupplierPortalView
      loading={loading}
      errorStatus={errorStatus}
      errorMessage={errorMessage}
      rfq={rfq}
      submissionResult={submissionResult}
      declineResult={declineResult}
      totalAmount={totalAmount}
      currency={currency}
      deliveryDays={deliveryDays}
      warranty={warranty}
      paymentTerms={paymentTerms}
      supplierNotes={supplierNotes}
      selectedFile={selectedFile}
      formError={formError}
      submitting={submitting}
      declining={declining}
      declineModalOpen={declineModalOpen}
      declineReason={declineReason}
      onChangeTotalAmount={setTotalAmount}
      onChangeCurrency={setCurrency}
      onChangeDeliveryDays={setDeliveryDays}
      onChangeWarranty={setWarranty}
      onChangePaymentTerms={setPaymentTerms}
      onChangeSupplierNotes={setSupplierNotes}
      onSelectFile={setSelectedFile}
      onSubmitQuotation={handleSubmitQuotation}
      onOpenDeclineModal={() => setDeclineModalOpen(true)}
      onCloseDeclineModal={() => setDeclineModalOpen(false)}
      onChangeDeclineReason={setDeclineReason}
      onConfirmDecline={handleConfirmDecline}
    />
  );
};
