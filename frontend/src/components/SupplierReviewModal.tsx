import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  Building2,
  FileText,
  CreditCard,
  History,
  UploadCloud,
  ExternalLink,
  Eye,
  EyeOff,
  Save,
  Mail,
  Phone,
  Globe,
  Tag,
  AlertCircle,
  FileCheck,
  Loader2,
} from 'lucide-react';
import { apiClient } from '../lib/api-client';
import {
  SupplierReviewDetail,
  ChecklistItem,
  ChecklistItemStatus,
  SupplierDocument,
} from '../types/procurement';

interface SupplierReviewModalProps {
  supplierId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onStatusUpdated?: () => void;
  initialReview?: SupplierReviewDetail | null;
  initialChecklist?: ChecklistItem[] | null;
  initialActionDialog?: 'approve' | 'request-changes' | 'reject' | null;
  initialActionError?: string | null;
  disableAutoFetch?: boolean;
}

export interface ChecklistEvaluationSummary {
  mandatoryItems: ChecklistItem[];
  verifiedCount: number;
  totalMandatory: number;
  allMandatoryPassed: boolean;
  hasUnsavedChecklistChanges: boolean;
  canApprove: boolean;
  incompleteLabels: string[];
}

export function evaluateSupplierChecklistState(
  checklist: ChecklistItem[],
  savedChecklist?: ChecklistItem[] | null
): ChecklistEvaluationSummary {
  const mandatoryItems = checklist.filter((item) => item.is_mandatory !== false);
  const passingStatuses = new Set<ChecklistItemStatus>(['verified', 'not_applicable']);
  const verifiedCount = mandatoryItems.filter((item) => passingStatuses.has(item.status)).length;
  const totalMandatory = mandatoryItems.length;
  const allMandatoryPassed = totalMandatory > 0 && verifiedCount === totalMandatory;
  const incompleteLabels = mandatoryItems
    .filter((i) => !passingStatuses.has(i.status))
    .map((i) => i.label);

  let hasUnsavedChecklistChanges = false;
  if (savedChecklist) {
    if (checklist.length !== savedChecklist.length) {
      hasUnsavedChecklistChanges = true;
    } else {
      const savedMap = new Map(savedChecklist.map((item) => [item.key, item]));
      for (const item of checklist) {
        const saved = savedMap.get(item.key);
        if (
          !saved ||
          saved.status !== item.status ||
          (saved.notes || '') !== (item.notes || '')
        ) {
          hasUnsavedChecklistChanges = true;
          break;
        }
      }
    }
  }

  return {
    mandatoryItems,
    verifiedCount,
    totalMandatory,
    allMandatoryPassed,
    hasUnsavedChecklistChanges,
    canApprove: allMandatoryPassed && !hasUnsavedChecklistChanges,
    incompleteLabels,
  };
}

export const SupplierReviewModal: React.FC<SupplierReviewModalProps> = ({
  supplierId,
  isOpen,
  onClose,
  onStatusUpdated,
  initialReview = null,
  initialChecklist = null,
  initialActionDialog = null,
  initialActionError = null,
  disableAutoFetch = false,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [review, setReview] = useState<SupplierReviewDetail | null>(initialReview);
  const [activeTab, setActiveTab] = useState<
    'checklist' | 'company' | 'documents' | 'banking' | 'audit'
  >('checklist');
  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Form states for editable fields
  const [legalName, setLegalName] = useState('');
  const [businessRegNo, setBusinessRegNo] = useState('');
  const [country, setCountry] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [contactType, setContactType] = useState('Primary');
  const [isContactVerified, setIsContactVerified] = useState(false);

  // Banking
  const [bankAccountHolder, setBankAccountHolder] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfscCode, setBankIfscCode] = useState('');
  const [showFullAccount, setShowFullAccount] = useState(false);

  // Comments
  const [internalComments, setInternalComments] = useState('');
  const [outstandingIssues, setOutstandingIssues] = useState('');

  // Checklist state
  const [checklist, setChecklist] = useState<ChecklistItem[]>(
    initialChecklist ?? initialReview?.checklist ?? []
  );

  // Action Dialogs
  const [actionDialog, setActionDialog] = useState<
    'approve' | 'request-changes' | 'reject' | null
  >(initialActionDialog);
  const [actionReason, setActionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(initialActionError);
  const [actionSubmitting, setActionSubmitting] = useState(false);

  // Document upload state
  const [uploadDocType, setUploadDocType] = useState('gst_certificate');
  const [uploadDocTitle, setUploadDocTitle] = useState('');
  const [uploadDocNotes, setUploadDocNotes] = useState('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  const fetchReview = async () => {
    if (!supplierId) return;
    try {
      setLoading(true);
      setNotification(null);
      const data = await apiClient<SupplierReviewDetail>(
        `/api/suppliers/${supplierId}/review`
      );
      setReview(data);
      setLegalName(data.legal_name || data.supplier_name || '');
      setBusinessRegNo(data.business_registration_number || '');
      setCountry(data.country || data.supplier_address || '');
      setContactPerson(data.contact_person || '');
      setContactType(data.contact_type || 'Primary');
      setIsContactVerified(Boolean(data.is_contact_verified));

      setBankAccountHolder(data.bank_account_holder || '');
      setBankName(data.bank_name || '');
      setBankAccountNumber(data.bank_account_number_full || '');
      setBankIfscCode(data.bank_ifsc_code || '');

      setInternalComments(data.internal_comments || '');
      setOutstandingIssues(data.outstanding_issues || '');
      setChecklist(data.checklist || []);
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err?.message || 'Failed to load supplier review details.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && supplierId && !disableAutoFetch) {
      setActionDialog(null);
      setActionReason('');
      setActionError(null);
      setShowFullAccount(false);
      fetchReview();
    }
  }, [isOpen, supplierId, disableAutoFetch]);

  if (!isOpen || !supplierId) return null;

  // Calculation of checklist progress and unsaved state guard
  const {
    verifiedCount,
    totalMandatory,
    allMandatoryPassed,
    hasUnsavedChecklistChanges,
    canApprove,
    incompleteLabels,
  } = evaluateSupplierChecklistState(checklist, review?.checklist);

  const handleUpdateChecklistStatus = (
    key: string,
    newStatus: ChecklistItemStatus
  ) => {
    setChecklist((prev) =>
      prev.map((item) =>
        item.key === key ? { ...item, status: newStatus } : item
      )
    );
  };

  const handleUpdateChecklistNotes = (key: string, notes: string) => {
    setChecklist((prev) =>
      prev.map((item) => (item.key === key ? { ...item, notes } : item))
    );
  };

  // Save review state (without changing overall status unless starting review)
  const handleSaveReview = async () => {
    try {
      setSaving(true);
      setNotification(null);
      const payload = {
        legal_name: legalName,
        business_registration_number: businessRegNo,
        country,
        contact_person: contactPerson,
        contact_type: contactType,
        is_contact_verified: isContactVerified,
        bank_account_holder: bankAccountHolder,
        bank_name: bankName,
        bank_account_number: bankAccountNumber || undefined,
        bank_ifsc_code: bankIfscCode,
        internal_comments: internalComments,
        outstanding_issues: outstandingIssues,
        checklist: checklist.map((c) => ({
          key: c.key,
          status: c.status,
          notes: c.notes,
        })),
      };

      const updated = await apiClient<SupplierReviewDetail>(
        `/api/suppliers/${supplierId}/review`,
        {
          method: 'PUT',
          body: payload,
        }
      );
      setReview(updated);
      setChecklist(updated.checklist || []);
      setNotification({
        type: 'success',
        message: 'Supplier verification details saved successfully.',
      });
      if (onStatusUpdated) onStatusUpdated();
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err?.message || 'Failed to save review changes.',
      });
    } finally {
      setSaving(false);
    }
  };

  // Upload document
  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadDocTitle.trim()) {
      setNotification({
        type: 'error',
        message: 'Please provide a document title.',
      });
      return;
    }

    try {
      setUploadingDoc(true);
      setNotification(null);

      const formData = new FormData();
      formData.append('document_type', uploadDocType);
      formData.append('title', uploadDocTitle.trim());
      if (uploadDocNotes.trim()) {
        formData.append('notes', uploadDocNotes.trim());
      }
      if (uploadFile) {
        formData.append('file', uploadFile);
      } else {
        // Form metadata without actual binary
        formData.append('file_name', `${uploadDocType}_record.pdf`);
      }

      await apiClient(`/api/suppliers/${supplierId}/documents`, {
        method: 'POST',
        body: formData,
      });

      setUploadDocTitle('');
      setUploadDocNotes('');
      setUploadFile(null);
      setNotification({
        type: 'success',
        message: 'Document uploaded and attached successfully.',
      });

      // Refetch review to refresh documents and audit list
      await fetchReview();
      if (onStatusUpdated) onStatusUpdated();
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err?.message || 'Failed to upload document.',
      });
    } finally {
      setUploadingDoc(false);
    }
  };

  // Execute decision: Approve, Request Changes, Reject
  const handleExecuteDecision = async () => {
    if (!actionDialog) return;

    try {
      setActionSubmitting(true);
      setActionError(null);
      setNotification(null);

      if (actionDialog === 'approve') {
        if (hasUnsavedChecklistChanges) {
          const msg = 'Save checklist progress before approving supplier.';
          setActionError(msg);
          setNotification({ type: 'error', message: msg });
          setActionSubmitting(false);
          return;
        }
        const updated = await apiClient<SupplierReviewDetail>(
          `/api/suppliers/${supplierId}/approve`,
          {
            method: 'POST',
            body: { comments: actionReason || internalComments || undefined },
          }
        );
        setReview(updated);
        setChecklist(updated.checklist || []);
        setNotification({
          type: 'success',
          message: 'Supplier approved successfully! Supplier status is now Approved.',
        });
      } else if (actionDialog === 'request-changes') {
        if (!actionReason.trim()) {
          const msg = 'Please provide specific reasons/issues for requesting changes.';
          setActionError(msg);
          setNotification({ type: 'error', message: msg });
          setActionSubmitting(false);
          return;
        }
        const updated = await apiClient<SupplierReviewDetail>(
          `/api/suppliers/${supplierId}/request-changes`,
          {
            method: 'POST',
            body: { reason: actionReason.trim() },
          }
        );
        setReview(updated);
        setOutstandingIssues(actionReason.trim());
        setNotification({
          type: 'success',
          message: 'Changes requested. Supplier status updated to Changes Requested.',
        });
      } else if (actionDialog === 'reject') {
        if (!actionReason.trim()) {
          const msg = 'Please provide a reason for supplier rejection.';
          setActionError(msg);
          setNotification({ type: 'error', message: msg });
          setActionSubmitting(false);
          return;
        }
        const updated = await apiClient<SupplierReviewDetail>(
          `/api/suppliers/${supplierId}/reject`,
          {
            method: 'POST',
            body: { reason: actionReason.trim() },
          }
        );
        setReview(updated);
        setNotification({
          type: 'success',
          message: 'Supplier rejected. Status updated to Rejected.',
        });
      }

      setActionDialog(null);
      setActionReason('');
      setActionError(null);
      if (onStatusUpdated) onStatusUpdated();
    } catch (err: any) {
      const msg = err?.message || 'Failed to submit review decision.';
      setActionError(msg);
      setNotification({
        type: 'error',
        message: msg,
      });
    } finally {
      setActionSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">
            <Clock className="w-3.5 h-3.5 text-amber-600" /> Pending Review
          </span>
        );
      case 'under_review':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200">
            <ShieldCheck className="w-3.5 h-3.5 text-blue-600" /> Under Review
          </span>
        );
      case 'changes_requested':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-purple-50 text-purple-800 border border-purple-200">
            <AlertCircle className="w-3.5 h-3.5 text-purple-600" /> Changes Requested
          </span>
        );
      case 'approved':
      case 'active':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Approved & Verified
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">
            <XCircle className="w-3.5 h-3.5 text-rose-600" /> Rejected
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
            {status}
          </span>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-white rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-gray-50 border-b border-gray-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm shadow-xs">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-base font-bold text-gray-900 truncate max-w-md">
                  {review?.supplier_name || 'Supplier Review'}
                </h2>
                {review && getStatusBadge(review.supplier_status)}
              </div>
              <p className="text-xs text-gray-500 mt-0.5">
                Supplier Verification &amp; Compliance Workflow · ID: {supplierId}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Notification Alert */}
        {notification && (
          <div
            className={`px-6 py-2.5 text-xs flex items-center justify-between border-b ${
              notification.type === 'success'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {notification.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 text-rose-600" />
              )}
              <span>{notification.message}</span>
            </div>
            <button
              onClick={() => setNotification(null)}
              className="text-xs font-semibold hover:underline ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="px-6 bg-white border-b border-gray-200 flex items-center gap-6 text-xs font-medium shrink-0 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('checklist')}
            className={`py-3.5 border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'checklist'
                ? 'border-blue-600 text-blue-600 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <FileCheck className="w-4 h-4" />
            <span>Verification Checklist</span>
            <span
              className={`px-1.5 py-0.5 rounded text-[11px] ${
                allMandatoryPassed
                  ? 'bg-emerald-100 text-emerald-700 font-bold'
                  : 'bg-amber-100 text-amber-800 font-medium'
              }`}
            >
              {verifiedCount}/{totalMandatory}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('company')}
            className={`py-3.5 border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'company'
                ? 'border-blue-600 text-blue-600 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <Building2 className="w-4 h-4" />
            <span>Company &amp; Contact</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('documents')}
            className={`py-3.5 border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'documents'
                ? 'border-blue-600 text-blue-600 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Business Documents</span>
            <span className="px-1.5 py-0.5 rounded text-[11px] bg-gray-100 text-gray-600">
              {review?.documents?.length || 0}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('banking')}
            className={`py-3.5 border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'banking'
                ? 'border-blue-600 text-blue-600 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <CreditCard className="w-4 h-4" />
            <span>Banking Details</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`py-3.5 border-b-2 flex items-center gap-2 transition-colors cursor-pointer ${
              activeTab === 'audit'
                ? 'border-blue-600 text-blue-600 font-semibold'
                : 'border-transparent text-gray-500 hover:text-gray-900'
            }`}
          >
            <History className="w-4 h-4" />
            <span>Audit Trail &amp; Notes</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-6 bg-gray-50/50">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-gray-400">
              <Loader2 className="w-8 h-8 animate-spin text-blue-600 mb-2" />
              <p className="text-sm font-medium">Loading verification data...</p>
            </div>
          ) : (
            <>
              {/* TAB 1: CHECKLIST */}
              {activeTab === 'checklist' && (
                <div className="space-y-4">
                  {/* Progress Header */}
                  <div className="p-4 bg-white rounded-xl border border-gray-200 shadow-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">
                        Mandatory Verification Checks
                      </h4>
                      <p className="text-xs text-gray-500 mt-0.5">
                        All mandatory items must be Verified or marked Not Applicable
                        prior to supplier approval.
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      {hasUnsavedChecklistChanges && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                          Unsaved changes — click Save Progress before approving
                        </span>
                      )}
                      <div className="w-32 bg-gray-100 rounded-full h-2.5 overflow-hidden">
                        <div
                          className={`h-2.5 rounded-full transition-all ${
                            allMandatoryPassed ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{
                            width: `${totalMandatory ? (verifiedCount / totalMandatory) * 100 : 0}%`,
                          }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-gray-700 font-mono">
                        {verifiedCount}/{totalMandatory}
                      </span>
                    </div>
                  </div>

                  {/* Checklist Items */}
                  <div className="space-y-2.5">
                    {checklist.map((item) => (
                      <div
                        key={item.key}
                        className="p-4 bg-white rounded-xl border border-gray-200 shadow-xs flex flex-col gap-2.5 hover:border-gray-300 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {item.status === 'verified' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : item.status === 'failed' ? (
                              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                            ) : item.status === 'not_applicable' ? (
                              <div className="w-4 h-4 rounded-full bg-gray-300 text-gray-700 flex items-center justify-center text-[9px] font-bold shrink-0">
                                NA
                              </div>
                            ) : (
                              <Clock className="w-4 h-4 text-amber-500 shrink-0" />
                            )}
                            <div>
                              <span className="text-xs font-bold text-gray-900">
                                {item.label}
                              </span>
                              {item.is_mandatory && (
                                <span className="ml-1.5 text-[10px] uppercase font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded">
                                  Mandatory
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Status Selectors */}
                          <div className="flex items-center gap-1.5 self-end sm:self-auto">
                            {(
                              [
                                { id: 'pending', label: 'Pending', color: 'bg-amber-50 text-amber-700 border-amber-200' },
                                { id: 'verified', label: 'Verified', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                                { id: 'failed', label: 'Failed', color: 'bg-rose-50 text-rose-700 border-rose-200' },
                                { id: 'not_applicable', label: 'N/A', color: 'bg-gray-100 text-gray-700 border-gray-200' },
                              ] as const
                            ).map((opt) => {
                              const active = item.status === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    handleUpdateChecklistStatus(item.key, opt.id)
                                  }
                                  className={`px-2.5 py-1 text-[11px] font-medium rounded-lg border transition-all cursor-pointer ${
                                    active
                                      ? `${opt.color} font-bold shadow-xs ring-1 ring-black/5`
                                      : 'bg-white text-gray-500 border-gray-200 hover:bg-gray-50'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Evidence / Reviewer Notes */}
                        <div className="mt-1">
                          <input
                            type="text"
                            value={item.notes || ''}
                            onChange={(e) =>
                              handleUpdateChecklistNotes(item.key, e.target.value)
                            }
                            placeholder="Add verification notes, registration reference, or certificate numbers..."
                            className="w-full h-8 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-800 placeholder:text-gray-400 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 2: COMPANY & CONTACT */}
              {activeTab === 'company' && (
                <div className="space-y-5">
                  {/* Company Info Box */}
                  <div className="p-5 bg-white rounded-xl border border-gray-200 shadow-xs space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-blue-600" />
                      Company Information
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Legal Company Name
                        </label>
                        <input
                          type="text"
                          value={legalName}
                          onChange={(e) => setLegalName(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Supplier Category
                        </label>
                        <input
                          type="text"
                          disabled
                          value={review?.supplier_category || 'General Supplies'}
                          className="w-full h-9 px-3 rounded-lg bg-gray-100 border border-gray-200 text-xs text-gray-600 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Country &amp; Headquarters
                        </label>
                        <input
                          type="text"
                          value={country}
                          onChange={(e) => setCountry(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Business Registration Number (CIN / Udyam)
                        </label>
                        <input
                          type="text"
                          value={businessRegNo}
                          onChange={(e) => setBusinessRegNo(e.target.value)}
                          placeholder="e.g. U74999MH2021PTC361234"
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Company Website
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            disabled
                            value={review?.supplier_website || 'Not available'}
                            className="w-full h-9 px-3 rounded-lg bg-gray-100 border border-gray-200 text-xs text-gray-600 cursor-not-allowed"
                          />
                          {review?.supplier_website && (
                            <a
                              href={review.supplier_website}
                              target="_blank"
                              rel="noreferrer"
                              className="px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-semibold flex items-center gap-1 shrink-0"
                            >
                              Visit <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Contact Info Box */}
                  <div className="p-5 bg-white rounded-xl border border-gray-200 shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                        <Mail className="w-4 h-4 text-blue-600" />
                        Contact Person &amp; Verification Status
                      </h4>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-gray-500">Source:</span>
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-gray-100 text-gray-700">
                          {review?.data_source || 'AI Discovery / Manual'}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Contact Person
                        </label>
                        <input
                          type="text"
                          value={contactPerson}
                          onChange={(e) => setContactPerson(e.target.value)}
                          placeholder="e.g. Rahul Sharma"
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Contact Type
                        </label>
                        <select
                          value={contactType}
                          onChange={(e) => setContactType(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        >
                          <option value="Primary">Primary Business Contact</option>
                          <option value="Sales">Sales &amp; Accounts</option>
                          <option value="Compliance">Legal &amp; Compliance</option>
                          <option value="Technical">Technical &amp; Engineering</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Business Email
                        </label>
                        <input
                          type="email"
                          disabled
                          value={review?.supplier_email || 'contact@supplier.com'}
                          className="w-full h-9 px-3 rounded-lg bg-gray-100 border border-gray-200 text-xs text-gray-600 cursor-not-allowed"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Phone Number
                        </label>
                        <input
                          type="text"
                          disabled
                          value={review?.supplier_phone || 'Not provided'}
                          className="w-full h-9 px-3 rounded-lg bg-gray-100 border border-gray-200 text-xs text-gray-600 cursor-not-allowed"
                        />
                      </div>
                    </div>

                    <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isContactVerified}
                          onChange={(e) => setIsContactVerified(e.target.checked)}
                          className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500"
                        />
                        <span className="text-xs font-medium text-gray-700">
                          Confirm contact credentials have been directly verified with the vendor
                        </span>
                      </label>
                      {isContactVerified && (
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: BUSINESS DOCUMENTS */}
              {activeTab === 'documents' && (
                <div className="space-y-5">
                  {/* Upload Form */}
                  <div className="p-5 bg-white rounded-xl border border-gray-200 shadow-xs space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                      <UploadCloud className="w-4 h-4 text-blue-600" />
                      Upload Business Verification Document
                    </h4>
                    <form onSubmit={handleUploadDocument} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">
                            Document Type *
                          </label>
                          <select
                            value={uploadDocType}
                            onChange={(e) => setUploadDocType(e.target.value)}
                            className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          >
                            <option value="gst_certificate">GST Registration Certificate</option>
                            <option value="pan_document">Company PAN Document</option>
                            <option value="certificate_of_incorporation">
                              Certificate of Incorporation
                            </option>
                            <option value="iso_certificate">ISO Quality Certificate</option>
                            <option value="bank_cheque">Cancelled Cheque / Bank Letter</option>
                            <option value="other">Other Supporting Document</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-gray-600 mb-1">
                            Document Title *
                          </label>
                          <input
                            type="text"
                            value={uploadDocTitle}
                            onChange={(e) => setUploadDocTitle(e.target.value)}
                            placeholder="e.g. GSTIN_Registration_Certificate_2026.pdf"
                            className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">
                            Attach File (PDF, PNG, JPG - max 10MB)
                          </label>
                          <input
                            type="file"
                            accept=".pdf,.png,.jpg,.jpeg,.doc,.docx"
                            onChange={(e) =>
                              setUploadFile(e.target.files ? e.target.files[0] : null)
                            }
                            className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-600 mb-1">
                            Notes / Verification Notes
                          </label>
                          <input
                            type="text"
                            value={uploadDocNotes}
                            onChange={(e) => setUploadDocNotes(e.target.value)}
                            placeholder="e.g. Validated with GST portal / MCA"
                            className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end pt-1">
                        <button
                          type="submit"
                          disabled={uploadingDoc || !uploadDocTitle.trim()}
                          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {uploadingDoc ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <UploadCloud className="w-3.5 h-3.5" />
                          )}
                          <span>Upload &amp; Attach Document</span>
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Documents List */}
                  <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
                    <div className="px-5 py-3 border-b border-gray-200 bg-gray-50">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700">
                        Uploaded Compliance Documents ({review?.documents?.length || 0})
                      </h4>
                    </div>
                    {(!review?.documents || review.documents.length === 0) ? (
                      <div className="p-8 text-center text-gray-400">
                        <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
                        <p className="text-xs font-medium">No verification documents uploaded yet.</p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Upload GST, PAN, or incorporation certificates above.
                        </p>
                      </div>
                    ) : (
                      <div className="divide-y divide-gray-100">
                        {review.documents.map((doc) => (
                          <div
                            key={doc.id}
                            className="p-4 flex items-center justify-between hover:bg-gray-50 transition-colors"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div>
                                <h5 className="text-xs font-bold text-gray-900">
                                  {doc.title}
                                </h5>
                                <div className="flex items-center gap-2 mt-0.5 text-[11px] text-gray-500">
                                  <span className="capitalize">{doc.document_type.replace(/_/g, ' ')}</span>
                                  <span>·</span>
                                  <span>{doc.file_name}</span>
                                  {doc.file_size ? (
                                    <>
                                      <span>·</span>
                                      <span>{(doc.file_size / 1024).toFixed(1)} KB</span>
                                    </>
                                  ) : null}
                                </div>
                                {doc.notes && (
                                  <p className="text-[11px] text-gray-600 mt-1 italic">
                                    "{doc.notes}"
                                  </p>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" /> Attached
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: BANKING DETAILS */}
              {activeTab === 'banking' && (
                <div className="space-y-5">
                  <div className="p-5 bg-white rounded-xl border border-gray-200 shadow-xs space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600 flex items-center gap-1.5">
                        <CreditCard className="w-4 h-4 text-blue-600" />
                        Disbursement &amp; Banking Information
                      </h4>
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 font-medium">
                        Sensitive · Masked in Public Views
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Account Holder Name
                        </label>
                        <input
                          type="text"
                          value={bankAccountHolder}
                          onChange={(e) => setBankAccountHolder(e.target.value)}
                          placeholder="Legal entity as per bank records"
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Bank Name
                        </label>
                        <input
                          type="text"
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                          placeholder="e.g. HDFC Bank Ltd"
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          Bank Account Number
                        </label>
                        <div className="relative">
                          <input
                            type={showFullAccount ? 'text' : 'password'}
                            value={bankAccountNumber}
                            onChange={(e) => setBankAccountNumber(e.target.value)}
                            placeholder={review?.bank_account_number_masked || '•••• •••• •••• 9812'}
                            className="w-full h-9 pl-3 pr-9 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowFullAccount(!showFullAccount)}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 cursor-pointer"
                          >
                            {showFullAccount ? (
                              <EyeOff className="w-4 h-4" />
                            ) : (
                              <Eye className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                        {review?.bank_account_number_masked && (
                          <p className="text-[11px] text-gray-500 mt-1">
                            Masked preview: <code className="font-mono">{review.bank_account_number_masked}</code>
                          </p>
                        )}
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-600 mb-1">
                          IFSC / Routing Code
                        </label>
                        <input
                          type="text"
                          value={bankIfscCode}
                          onChange={(e) => setBankIfscCode(e.target.value)}
                          placeholder="e.g. HDFC0001234"
                          className="w-full h-9 px-3 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 uppercase font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: AUDIT TRAIL & NOTES */}
              {activeTab === 'audit' && (
                <div className="space-y-5">
                  {/* Internal Comments & Issues */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="p-4 bg-white rounded-xl border border-gray-200 shadow-xs space-y-2">
                      <label className="block text-xs font-bold uppercase tracking-wider text-gray-600">
                        Internal Reviewer Notes
                      </label>
                      <textarea
                        rows={3}
                        value={internalComments}
                        onChange={(e) => setInternalComments(e.target.value)}
                        placeholder="Add confidential notes on vendor capability, quality audits, or negotiation terms..."
                        className="w-full p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                    <div className="p-4 bg-white rounded-xl border border-gray-200 shadow-xs space-y-2">
                      <label className="block text-xs font-bold uppercase tracking-wider text-rose-700">
                        Outstanding Issues / Change Requests
                      </label>
                      <textarea
                        rows={3}
                        value={outstandingIssues}
                        onChange={(e) => setOutstandingIssues(e.target.value)}
                        placeholder="List missing documents or compliance discrepancies requiring vendor resolution..."
                        className="w-full p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Audit History Log */}
                  <div className="bg-white rounded-xl border border-gray-200 shadow-xs overflow-hidden">
                    <div className="px-5 py-3 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                        <History className="w-4 h-4 text-blue-600" />
                        Immutable Audit Trail ({review?.audit_logs?.length || 0})
                      </h4>
                    </div>
                    {(!review?.audit_logs || review.audit_logs.length === 0) ? (
                      <div className="p-6 text-center text-gray-400 text-xs">
                        No audit events recorded yet. Actions such as checklist updates, document uploads, and approvals are logged immutably.
                      </div>
                    ) : (
                      <div className="divide-y divide-gray-100">
                        {review.audit_logs.map((log) => (
                          <div key={log.id} className="p-4 flex items-start gap-3 hover:bg-gray-50 transition-colors">
                            <div className="w-2 h-2 rounded-full bg-blue-600 mt-1.5 shrink-0" />
                            <div className="flex-1">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-gray-900 capitalize">
                                  {log.action.replace(/_/g, ' ')}
                                </span>
                                <span className="text-[11px] font-mono text-gray-400">
                                  {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                                </span>
                              </div>
                              <div className="text-xs text-gray-600 mt-0.5">
                                {log.previous_status && log.new_status ? (
                                  <span>
                                    Status transition:{' '}
                                    <code className="text-gray-700 font-semibold">{log.previous_status}</code>{' '}
                                    →{' '}
                                    <code className="text-blue-700 font-semibold">{log.new_status}</code>
                                  </span>
                                ) : null}
                              </div>
                              {log.reason && (
                                <p className="text-xs text-gray-700 mt-1 bg-gray-50 p-2 rounded border border-gray-100">
                                  "{log.reason}"
                                </p>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Action Bar */}
        <div className="px-6 py-4 bg-white border-t border-gray-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveReview}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-semibold shadow-xs disabled:opacity-50 cursor-pointer"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{hasUnsavedChecklistChanges ? 'Save Progress *' : 'Save Progress'}</span>
            </button>
            {hasUnsavedChecklistChanges && (
              <span className="text-[11px] font-medium text-amber-700">
                Save checklist changes to enable approval
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {/* Request Changes Action */}
            <button
              type="button"
              onClick={() => {
                setActionReason(outstandingIssues || '');
                setActionError(null);
                setActionDialog('request-changes');
              }}
              className="px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 text-xs font-semibold cursor-pointer"
            >
              Request Changes
            </button>

            {/* Reject Action */}
            <button
              type="button"
              onClick={() => {
                setActionReason('');
                setActionError(null);
                setActionDialog('reject');
              }}
              className="px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer"
            >
              Reject Supplier
            </button>

            {/* Approve Action */}
            <button
              type="button"
              disabled={!canApprove || saving || loading}
              onClick={() => {
                setActionReason('');
                setActionError(null);
                setActionDialog('approve');
              }}
              title={
                hasUnsavedChecklistChanges
                  ? 'Save checklist progress before approving supplier.'
                  : !allMandatoryPassed
                  ? `Incomplete checks: ${incompleteLabels.join(', ')}`
                  : 'Approve Supplier'
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Approve Supplier</span>
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialogs */}
      {actionDialog && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-gray-200 p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  actionDialog === 'approve'
                    ? 'bg-emerald-100 text-emerald-700'
                    : actionDialog === 'request-changes'
                    ? 'bg-purple-100 text-purple-700'
                    : 'bg-rose-100 text-rose-700'
                }`}
              >
                {actionDialog === 'approve' ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : actionDialog === 'request-changes' ? (
                  <AlertCircle className="w-6 h-6" />
                ) : (
                  <XCircle className="w-6 h-6" />
                )}
              </div>
              <div>
                <h3 className="text-base font-bold text-gray-900">
                  {actionDialog === 'approve'
                    ? 'Approve Supplier'
                    : actionDialog === 'request-changes'
                    ? 'Request Vendor Changes'
                    : 'Reject Supplier'}
                </h3>
                <p className="text-xs text-gray-500 mt-1">
                  {actionDialog === 'approve'
                    ? 'All mandatory verification checks are verified. This supplier will be marked as Approved and authorized for RFQ issuance.'
                    : actionDialog === 'request-changes'
                    ? 'Specify outstanding issues, missing documents, or clarifications needed from this vendor.'
                    : 'State the official rejection reason. The supplier record will be preserved for audit history.'}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">
                {actionDialog === 'approve' ? 'Optional Approval Comments' : 'Reason / Requirements *'}
              </label>
              <textarea
                rows={3}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={
                  actionDialog === 'approve'
                    ? 'e.g. Verified with GST portal and audited ISO 9001:2015 certificate.'
                    : 'e.g. Please provide updated GST registration certificate with correct entity name.'
                }
                className="w-full p-2.5 rounded-lg border border-gray-300 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>

            {actionError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={() => {
                  setActionDialog(null);
                  setActionError(null);
                }}
                className="px-4 py-2 rounded-lg border border-gray-300 text-xs font-semibold text-gray-700 hover:bg-gray-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={actionSubmitting}
                onClick={handleExecuteDecision}
                className={`px-4 py-2 rounded-lg text-white text-xs font-semibold shadow-xs flex items-center gap-1.5 cursor-pointer ${
                  actionDialog === 'approve'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : actionDialog === 'request-changes'
                    ? 'bg-purple-600 hover:bg-purple-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {actionSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {actionDialog === 'approve'
                    ? 'Confirm Approval'
                    : actionDialog === 'request-changes'
                    ? 'Send Change Request'
                    : 'Confirm Rejection'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

