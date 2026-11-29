import React, { useState, useEffect } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  FileText,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  X,
  ArrowRight,
  ShieldAlert,
  Loader2,
  Info,
} from 'lucide-react';
import { apiClient } from '../lib/api-client';
import { PurchaseRequest, Supplier } from '../types/procurement';

interface QuotationUploadModalProps {
  open: boolean;
  onClose: () => void;
  purchaseRequests: PurchaseRequest[];
  suppliers: Supplier[];
  onUploadSuccess?: () => void;
}

export const QuotationUploadModal: React.FC<QuotationUploadModalProps> = ({
  open,
  onClose,
  purchaseRequests,
  suppliers,
  onUploadSuccess,
}) => {
  const [selectedPrId, setSelectedPrId] = useState<string>('');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [step, setStep] = useState<'upload' | 'extracted' | 'analyzed'>('upload');
  const [error, setError] = useState<string | null>(null);

  const [extractedInfo, setExtractedInfo] = useState<any>(null);
  const [analysisResult, setAnalysisResult] = useState<any>(null);

  // Sync selected IDs when modal opens or when prop lists are populated after mount.
  // This ensures the first item is pre-selected even if data arrived after the component mounted.
  useEffect(() => {
    if (open) {
      setSelectedPrId((prev) => {
        // Keep the current selection if it still exists in the list; otherwise default to first.
        const stillValid = purchaseRequests.some((p) => p.id === prev);
        return stillValid ? prev : (purchaseRequests[0]?.id || '');
      });
      setSelectedSupplierId((prev) => {
        const stillValid = suppliers.some((s) => s.id === prev);
        return stillValid ? prev : (suppliers[0]?.id || '');
      });
    }
  }, [open, purchaseRequests, suppliers]);

  const renderSpecRow = (spec: any, idx: number) => {
    const status = spec.status;
    let badgeClass = 'bg-secondary-container text-on-secondary-container';
    let statusLabel = status;

    if (status === 'matched') {
      badgeClass = 'bg-tertiary-container/80 text-on-tertiary-container font-semibold';
      statusLabel = 'Matched';
    } else if (status === 'mismatched') {
      badgeClass = 'bg-error-container text-on-error-container font-semibold';
      statusLabel = 'Mismatched';
    } else if (status === 'missing') {
      badgeClass = 'bg-amber-500/20 text-amber-700 dark:text-amber-400 font-semibold border border-amber-500/30';
      statusLabel = 'Missing';
    } else if (status === 'not_comparable') {
      badgeClass = 'bg-surface-container text-secondary font-medium border border-outline-variant/40';
      statusLabel = 'Not Comparable';
    }

    return (
      <div key={idx} className="p-3 bg-surface-container-lowest flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-on-surface capitalize">
              {spec.specification}
            </span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] ${badgeClass}`}>
              {statusLabel}
            </span>
          </div>
          <div className="text-secondary text-[11px] flex flex-wrap gap-x-3 gap-y-0.5">
            <span>
              Requested: <span className="font-medium text-on-surface">{spec.requested ?? 'N/A'}</span>
            </span>
            <span>·</span>
            <span>
              Quoted: <span className="font-medium text-on-surface">{spec.quoted ?? 'Not mentioned'}</span>
            </span>
          </div>
          {spec.explanation && (
            <p className="text-[11px] text-outline mt-0.5">{spec.explanation}</p>
          )}
        </div>
      </div>
    );
  };

  if (!open) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    if (!selected.name.endsWith('.pdf') && !selected.name.endsWith('.xlsx')) {
      setError('Unsupported file type. Please upload a .pdf or .xlsx quotation document.');
      return;
    }

    if (selected.size > 10 * 1024 * 1024) {
      setError('File size exceeds the 10 MB limit.');
      return;
    }

    setError(null);
    setFile(selected);
  };

  const handleUploadAndExtract = async () => {
    if (!file) {
      setError('Please select a quotation document first.');
      return;
    }

    const prIdToUse = selectedPrId || purchaseRequests[0]?.id;
    const supIdToUse = selectedSupplierId || suppliers[0]?.id;

    if (!prIdToUse || !supIdToUse) {
      setError('Please select a target purchase request and supplier. Ensure at least one purchase request and supplier exist.');
      return;
    }

    try {
      setUploading(true);
      setError(null);

      // Step 1: Create quotation record in database
      const createdQuotation = await apiClient<{ id: string }>('/api/quotations/', {
        method: 'POST',
        body: {
          purchase_request_id: prIdToUse,
          supplier_id: supIdToUse,
          currency: 'USD',
        },
      });

      // Step 2: Upload document
      const formData = new FormData();
      formData.append('file', file);

      const uploadRes = await apiClient(`/api/quotations/${createdQuotation.id}/upload`, {
        method: 'POST',
        body: formData,
      });

      setExtractedInfo(uploadRes);
      setStep('extracted');

      // Step 3: Trigger Gemini AI analysis
      setAnalyzing(true);
      const analyzeRes = await apiClient<{
        analysis: any;
        analysis_status: string;
      }>(`/api/quotations/${createdQuotation.id}/analyze`, {
        method: 'POST',
      });

      setAnalysisResult(analyzeRes.analysis);
      setStep('analyzed');

      if (onUploadSuccess) {
        onUploadSuccess();
      }
    } catch (err: any) {
      setError(err?.message || 'Quotation extraction or analysis failed.');
    } finally {
      setUploading(false);
      setAnalyzing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setStep('upload');
    setExtractedInfo(null);
    setAnalysisResult(null);
    setError(null);
  };

  return (
    <div className="fixed inset-0 bg-inverse-surface/40 backdrop-blur-xs z-50 flex items-center justify-center p-4">
      <div className="bg-surface-container-lowest border border-outline-variant/40 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-outline-variant/30 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary-container text-on-primary flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-on-surface">Upload & Analyze Quotation</h2>
              <p className="text-xs text-secondary">
                PyMuPDF / openpyxl extraction + Gemini AI specification matching
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close upload modal"
            className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container-low"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="p-3.5 rounded-xl bg-error-container/30 border border-error-container text-on-error-container text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-error shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'upload' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    Target Purchase Request
                  </label>
                  <select
                    value={selectedPrId}
                    onChange={(e) => setSelectedPrId(e.target.value)}
                    className="w-full text-xs rounded-lg bg-surface-container-low border border-outline-variant/40 px-3 py-2 text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  >
                    {purchaseRequests.length === 0 ? (
                      <option value="" disabled>No purchase requests found (Create PR first)</option>
                    ) : (
                      purchaseRequests.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.title} ({pr.id.slice(0, 8)}...)
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-on-surface mb-1">
                    Bidding Supplier
                  </label>
                  <select
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    className="w-full text-xs rounded-lg bg-surface-container-low border border-outline-variant/40 px-3 py-2 text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  >
                    {suppliers.length === 0 ? (
                      <option value="" disabled>No suppliers found (Add supplier first)</option>
                    ) : (
                      suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.name} ({sup.category})
                        </option>
                      ))
                    )}
                  </select>
                </div>
              </div>

              {/* Drag and Drop Zone */}
              <div className="border-2 border-dashed border-outline-variant/50 rounded-2xl p-8 text-center bg-surface-container-low/40 hover:bg-surface-container-low transition-colors relative">
                <input
                  type="file"
                  accept=".pdf,.xlsx"
                  onChange={handleFileChange}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
                <div className="flex flex-col items-center justify-center space-y-3">
                  <div className="w-12 h-12 rounded-full bg-primary-container/20 text-primary flex items-center justify-center">
                    <UploadCloud className="w-6 h-6" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-on-surface">
                      {file ? file.name : 'Click or drag quotation file to upload'}
                    </p>
                    <p className="text-xs text-secondary mt-1">
                      Supports PDF or XLSX (Max 10 MB per file)
                    </p>
                  </div>
                  {file && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-high text-xs text-on-surface font-medium">
                      <FileText className="w-3.5 h-3.5 text-primary" />
                      <span>{(file.size / (1024 * 1024)).toFixed(2)} MB</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {(uploading || analyzing) && (
            <div className="py-12 flex flex-col items-center justify-center space-y-3">
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
              <p className="text-sm font-medium text-on-surface">
                {uploading && !analyzing
                  ? 'Extracting document text with PyMuPDF/openpyxl...'
                  : 'Analyzing quotation with Gemini AI & matching specs...'}
              </p>
              <p className="text-xs text-secondary">
                Validating technical requirements and pricing against purchase request
              </p>
            </div>
          )}

          {step === 'analyzed' && analysisResult && (
            <div className="space-y-4">
              {/* Summary Banner */}
              {(!analysisResult.summary?.has_specifications && analysisResult.summary?.total_specifications === 0) ? (
                <div className="p-4 rounded-xl border bg-surface-container-high/40 border-outline-variant/50 text-on-surface flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <Info className="w-5 h-5 text-primary shrink-0" />
                      <span className="font-semibold text-sm">
                        Quotation Extracted Successfully
                      </span>
                    </div>
                    <p className="text-xs text-secondary mt-1">
                      No technical specifications were provided in this purchase request. Add requirements to enable technical comparison.
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-surface-container-lowest">
                    {analysisResult.model}
                  </span>
                </div>
              ) : (
                <div
                  className={`p-4 rounded-xl border flex items-start justify-between ${
                    analysisResult.summary.overall_status === 'match'
                      ? 'bg-tertiary-container/20 border-tertiary text-on-surface'
                      : 'bg-error-container/20 border-error text-on-surface'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      {analysisResult.summary.overall_status === 'match' ? (
                        <CheckCircle2 className="w-5 h-5 text-tertiary shrink-0" />
                      ) : (
                        <ShieldAlert className="w-5 h-5 text-error shrink-0" />
                      )}
                      <span className="font-semibold text-sm">
                        {analysisResult.summary.overall_status === 'match'
                          ? '100% Technical Specification Match'
                          : 'Review Required: Specification Variance Detected'}
                      </span>
                    </div>
                    <p className="text-xs text-secondary mt-1">
                      Matched {analysisResult.summary.matched} of {analysisResult.summary.total_specifications} requested criteria ({analysisResult.summary.match_percentage}% Match Score)
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-surface-container-lowest">
                    {analysisResult.model}
                  </span>
                </div>
              )}

              {/* Extracted Details */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-surface-container-low p-3.5 rounded-xl">
                <div>
                  <span className="text-[11px] text-secondary block">Supplier</span>
                  <span className="text-xs font-semibold text-on-surface">
                    {analysisResult.extraction?.supplier_name || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-secondary block">Quotation No.</span>
                  <span className="text-xs font-semibold text-on-surface">
                    {analysisResult.extraction?.quotation_number || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-secondary block">Total Quoted</span>
                  <span className="text-xs font-semibold text-on-surface">
                    {analysisResult.extraction?.currency}{' '}
                    {analysisResult.extraction?.total_amount?.toLocaleString() || 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-secondary block">Delivery SLA</span>
                  <span className="text-xs font-semibold text-on-surface">
                    {analysisResult.extraction?.delivery_days} Days
                  </span>
                </div>
              </div>

              {/* Item-Level Comparison Table (if present) */}
              {analysisResult.specification_comparisons?.[0]?.comparison?.item_level_details?.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                    Item-Level Attributes
                  </h4>
                  <div className="divide-y divide-outline-variant/30 border border-outline-variant/30 rounded-xl overflow-hidden">
                    {analysisResult.specification_comparisons[0].comparison.item_level_details.map(
                      (spec: any, idx: number) => renderSpecRow(spec, idx)
                    )}
                  </div>
                </div>
              )}

              {/* Technical Specifications Comparison Table */}
              <div>
                <h4 className="text-xs font-semibold text-on-surface uppercase tracking-wider mb-2">
                  Technical Specifications Matrix
                </h4>
                {analysisResult.specification_comparisons?.[0]?.comparison?.technical_details?.length > 0 ? (
                  <div className="divide-y divide-outline-variant/30 border border-outline-variant/30 rounded-xl overflow-hidden">
                    {analysisResult.specification_comparisons[0].comparison.technical_details.map(
                      (spec: any, idx: number) => renderSpecRow(spec, idx)
                    )}
                  </div>
                ) : analysisResult.specification_comparisons?.[0]?.comparison?.details?.length > 0 ? (
                  <div className="divide-y divide-outline-variant/30 border border-outline-variant/30 rounded-xl overflow-hidden">
                    {analysisResult.specification_comparisons[0].comparison.details.map(
                      (spec: any, idx: number) => renderSpecRow(spec, idx)
                    )}
                  </div>
                ) : (
                  <div className="p-4 bg-surface-container-low rounded-xl text-center text-xs text-secondary">
                    No technical specifications were defined in this purchase request.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-outline-variant/30 bg-surface-container-low/30 flex items-center justify-between">
          {step === 'analyzed' ? (
            <>
              <button
                type="button"
                onClick={handleReset}
                className="text-xs font-medium text-secondary hover:text-on-surface"
              >
                Upload Another Document
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors"
              >
                Done
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="text-xs font-medium text-secondary hover:text-on-surface"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUploadAndExtract}
                disabled={!file || uploading || analyzing || purchaseRequests.length === 0 || suppliers.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container transition-colors disabled:opacity-50 cursor-pointer"
              >
                <span>Upload & Extract with AI</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
