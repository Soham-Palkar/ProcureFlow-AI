import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  FileDown,
  Loader2,
  PackageCheck,
  ShieldCheck,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  acknowledgeSupplierPoApi,
  downloadSupplierPoPdfBlobApi,
  getSupplierPoPortalApi,
  raiseIssueSupplierPoApi,
  submitSupplierDeliveryReportApi,
  submitSupplierShipmentApi,
} from '../lib/api-client';
import { SupplierPortalPOResponse } from '../types/procurement';

export interface SupplierPOPortalViewProps {
  loading: boolean;
  errorStatus: number | null;
  errorMessage: string | null;
  po: SupplierPortalPOResponse | null;
  submittingAction: boolean;
  actionFeedback: string | null;
  actionError: string | null;
  // Acknowledgement / Issue inputs
  supplierRef: string;
  ackComments: string;
  issueModalOpen: boolean;
  issueReason: string;
  // Shipment form inputs
  shipmentRef: string;
  carrier: string;
  trackingNumber: string;
  estimatedDeliveryDate: string;
  shipmentNotes: string;
  shipmentFile: File | null;
  // Delivery report inputs
  deliveryDate: string;
  receivedQuantity: string;
  deliveryNotes: string;
  deliveryFile: File | null;
  onDownloadPdf: () => void;
  onChangeSupplierRef: (v: string) => void;
  onChangeAckComments: (v: string) => void;
  onAcceptPo: () => void;
  onOpenIssueModal: () => void;
  onCloseIssueModal: () => void;
  onChangeIssueReason: (v: string) => void;
  onSubmitIssue: (e: React.FormEvent) => void;
  onChangeShipmentRef: (v: string) => void;
  onChangeCarrier: (v: string) => void;
  onChangeTrackingNumber: (v: string) => void;
  onChangeEstimatedDeliveryDate: (v: string) => void;
  onChangeShipmentNotes: (v: string) => void;
  onSelectShipmentFile: (f: File | null) => void;
  onSubmitShipment: (e: React.FormEvent) => void;
  onChangeDeliveryDate: (v: string) => void;
  onChangeReceivedQuantity: (v: string) => void;
  onChangeDeliveryNotes: (v: string) => void;
  onSelectDeliveryFile: (f: File | null) => void;
  onSubmitDeliveryReport: (e: React.FormEvent) => void;
}

export function validateSupplierShipmentForm(params: {
  shipmentRef: string;
  carrier: string;
  trackingNumber: string;
  file?: File | null;
}): string | null {
  if (params.shipmentRef.trim().length < 2) return 'Shipment reference is required (min 2 characters).';
  if (params.carrier.trim().length < 2) return 'Carrier / logistics provider is required.';
  if (params.trackingNumber.trim().length < 2) return 'Tracking number is required.';
  if (params.file) {
    const ext = params.file.name.toLowerCase().slice(params.file.name.lastIndexOf('.'));
    if (!['.pdf', '.png', '.jpg', '.jpeg'].includes(ext)) {
      return 'Supporting document must be PDF, PNG, JPG, or JPEG.';
    }
    if (params.file.size > 5 * 1024 * 1024) {
      return 'Supporting document must not exceed 5 MB.';
    }
  }
  return null;
}

export const SupplierPOPortalView: React.FC<SupplierPOPortalViewProps> = ({
  loading,
  errorStatus,
  errorMessage,
  po,
  submittingAction,
  actionFeedback,
  actionError,
  supplierRef,
  ackComments,
  issueModalOpen,
  issueReason,
  shipmentRef,
  carrier,
  trackingNumber,
  estimatedDeliveryDate,
  shipmentNotes,
  shipmentFile,
  deliveryDate,
  receivedQuantity,
  deliveryNotes,
  deliveryFile,
  onDownloadPdf,
  onChangeSupplierRef,
  onChangeAckComments,
  onAcceptPo,
  onOpenIssueModal,
  onCloseIssueModal,
  onChangeIssueReason,
  onSubmitIssue,
  onChangeShipmentRef,
  onChangeCarrier,
  onChangeTrackingNumber,
  onChangeEstimatedDeliveryDate,
  onChangeShipmentNotes,
  onSelectShipmentFile,
  onSubmitShipment,
  onChangeDeliveryDate,
  onChangeReceivedQuantity,
  onChangeDeliveryNotes,
  onSelectDeliveryFile,
  onSubmitDeliveryReport,
}) => {
  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-3 shadow-xs">
          <Loader2 className="w-8 h-8 text-blue-600 animate-spin mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">Verifying Purchase Order Link</h2>
          <p className="text-sm text-slate-500">Validating your secure supplier access token...</p>
        </div>
      </div>
    );
  }

  if (errorMessage || !po) {
    const isGone = errorStatus === 410;
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-8 max-w-md w-full text-center space-y-3 shadow-xs">
          <div className={`w-12 h-12 rounded-xl mx-auto flex items-center justify-center ${isGone ? 'bg-amber-50 text-amber-700' : 'bg-rose-50 text-rose-700'}`}>
            {isGone ? <Clock className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            {isGone ? 'Purchase Order Link Unavailable' : 'Invalid Purchase Order Link'}
          </h2>
          <p className="text-sm text-slate-600">
            {errorMessage || 'This Purchase Order link is invalid, expired, or has been superseded by a newer revision.'}
          </p>
        </div>
      </div>
    );
  }

  const lineItems = Array.isArray(po.line_items) ? po.line_items : [];

  return (
    <div className="min-h-screen bg-slate-50 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Portal Header */}
        <header className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>ProcureFlow AI — Supplier PO Portal</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900 font-mono">
              {po.po_number} <span className="text-sm font-sans font-semibold text-slate-500">(Rev #{po.revision_number})</span>
            </h1>
            <p className="text-sm text-slate-600 flex items-center gap-1.5">
              <Building2 className="w-4 h-4 text-slate-400" />
              <span>Issued by <strong>{po.organization_name}</strong> for <strong>{po.supplier_name}</strong></span>
            </p>
          </div>

          <div className="flex flex-col sm:items-end gap-2">
            <div className="flex flex-wrap gap-2">
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-800">
                PO: {po.lifecycle_status || 'Issued'}
              </span>
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                  po.acknowledgement_status === 'acknowledged'
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : po.acknowledgement_status === 'issue_raised'
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                Ack: {po.acknowledgement_status.replace(/_/g, ' ')}
              </span>
            </div>
            {po.pdf_available && (
              <button
                type="button"
                onClick={onDownloadPdf}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                <FileDown className="w-4 h-4" />
                <span>Download Official PO PDF</span>
              </button>
            )}
          </div>
        </header>

        {actionFeedback && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionFeedback}</span>
          </div>
        )}
        {actionError && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Commercial Summary & Line Items */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">Order Reference</span>
              <span className="font-semibold text-slate-900">{po.order_title}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Total Amount</span>
              <span className="font-mono font-bold text-slate-900">
                {po.currency} {Number(po.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Delivery Terms</span>
              <span className="font-medium text-slate-900">
                {po.delivery_days !== null && po.delivery_days !== undefined ? `${po.delivery_days} days` : 'Standard'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Payment Terms</span>
              <span className="font-medium text-slate-900">{po.payment_terms || 'Standard'}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase">
                <tr>
                  <th className="py-2.5 px-3">Item Description</th>
                  <th className="py-2.5 px-3 text-right">Qty / Unit</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lineItems.map((item: any, idx: number) => (
                  <tr key={idx}>
                    <td className="py-2.5 px-3 font-medium text-slate-900">
                      {item.product_name || 'Line Item'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {item.quantity} {item.unit || 'units'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      {Number(item.unit_price || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold">
                      {Number(item.line_total || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Supplier Acknowledgement Section */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <h2 className="text-base font-semibold text-slate-900">1. Purchase Order Acknowledgement</h2>

          {po.current_acknowledgement ? (
            <div className={`p-4 rounded-xl border text-sm ${po.current_acknowledgement.status === 'acknowledged' ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
              <div className="font-semibold capitalize">
                Status: {po.current_acknowledgement.status.replace(/_/g, ' ')} (Revision #{po.current_acknowledgement.revision_number})
              </div>
              {po.current_acknowledgement.reason && (
                <p className="mt-1">Reason: {po.current_acknowledgement.reason}</p>
              )}
              {po.current_acknowledgement.comments && (
                <p className="mt-1">Comments: {po.current_acknowledgement.comments}</p>
              )}
            </div>
          ) : po.can_acknowledge ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Supplier Reference / Sales Order # (optional)
                  </label>
                  <input
                    type="text"
                    value={supplierRef}
                    onChange={(e) => onChangeSupplierRef(e.target.value)}
                    placeholder="e.g. SO-88412"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Acknowledgement Comments (optional)
                  </label>
                  <input
                    type="text"
                    value={ackComments}
                    onChange={(e) => onChangeAckComments(e.target.value)}
                    placeholder="Confirmed schedule and pricing..."
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={onAcceptPo}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Accept Purchase Order</span>
                </button>
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={onOpenIssueModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-300 text-rose-700 text-sm font-semibold hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                >
                  <AlertTriangle className="w-4 h-4" />
                  <span>Raise Issue / Request Clarification</span>
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500">Acknowledgement actions are closed for this Purchase Order state.</p>
          )}
        </section>

        {/* Shipment Tracking Section */}
        <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Truck className="w-4 h-4 text-blue-600" />
              <span>2. Shipment Dispatch &amp; Tracking</span>
            </h2>
            <span className="text-xs font-semibold text-slate-600 capitalize">
              Status: {po.shipment_status.replace(/_/g, ' ')}
            </span>
          </div>

          {po.shipments.length > 0 && (
            <div className="space-y-2">
              {po.shipments.map((s, idx) => (
                <div key={idx} className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex flex-wrap justify-between gap-2">
                  <div>
                    <strong className="text-slate-900">{s.carrier}</strong> · Ref <span className="font-mono">{s.shipment_reference}</span> · Tracking <span className="font-mono">{s.tracking_number}</span>
                  </div>
                  <span className="font-semibold capitalize text-blue-700">{s.status.replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>
          )}

          {po.can_submit_shipment && (
            <form onSubmit={onSubmitShipment} className="space-y-3 pt-2 border-t border-slate-100">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Shipment Reference *</label>
                  <input
                    type="text"
                    required
                    value={shipmentRef}
                    onChange={(e) => onChangeShipmentRef(e.target.value)}
                    placeholder="SHP-2026-01"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Carrier / Logistics Provider *</label>
                  <input
                    type="text"
                    required
                    value={carrier}
                    onChange={(e) => onChangeCarrier(e.target.value)}
                    placeholder="BlueDart / DHL"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tracking Number *</label>
                  <input
                    type="text"
                    required
                    value={trackingNumber}
                    onChange={(e) => onChangeTrackingNumber(e.target.value)}
                    placeholder="TRK9910023"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estimated Delivery Date</label>
                  <input
                    type="date"
                    value={estimatedDeliveryDate}
                    onChange={(e) => onChangeEstimatedDeliveryDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Supporting Packing Slip / Waybill (PDF/IMG)</label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => onSelectShipmentFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600 pt-1.5"
                  />
                  {shipmentFile && <span className="text-[11px] text-slate-500">{shipmentFile.name}</span>}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Shipment Notes</label>
                <input
                  type="text"
                  value={shipmentNotes}
                  onChange={(e) => onChangeShipmentNotes(e.target.value)}
                  placeholder="Dispatched via express air freight..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={submittingAction}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                {submittingAction ? 'Submitting...' : 'Submit Shipment Dispatch'}
              </button>
            </form>
          )}
        </section>

        {/* Supplier Delivery Reporting Section */}
        {po.can_report_delivery && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-4">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <PackageCheck className="w-4 h-4 text-emerald-600" />
              <span>3. Report Delivery Arrival</span>
            </h2>
            <p className="text-xs text-slate-500">
              Reporting delivery notifies the buyer organization for final goods receipt confirmation.
            </p>
            <form onSubmit={onSubmitDeliveryReport} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery Date *</label>
                  <input
                    type="date"
                    required
                    value={deliveryDate}
                    onChange={(e) => onChangeDeliveryDate(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Delivered Quantity</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={receivedQuantity}
                    onChange={(e) => onChangeReceivedQuantity(e.target.value)}
                    placeholder="e.g. 10"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Proof of Delivery (PDF/IMG)</label>
                  <input
                    type="file"
                    accept=".pdf,.png,.jpg,.jpeg"
                    onChange={(e) => onSelectDeliveryFile(e.target.files?.[0] || null)}
                    className="w-full text-xs text-slate-600 pt-1.5"
                  />
                  {deliveryFile && <span className="text-[11px] text-slate-500">{deliveryFile.name}</span>}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Delivery Notes</label>
                <input
                  type="text"
                  value={deliveryNotes}
                  onChange={(e) => onChangeDeliveryNotes(e.target.value)}
                  placeholder="Signed by receiving dock..."
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submittingAction}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {submittingAction ? 'Submitting...' : 'Submit Delivery Report'}
              </button>
            </form>
          </section>
        )}
      </div>

      {/* Raise Issue Modal */}
      {issueModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50" role="dialog" aria-modal="true">
          <form onSubmit={onSubmitIssue} className="bg-white rounded-2xl shadow-xl max-w-md w-full overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Raise Issue — {po.po_number}</h3>
              <button type="button" onClick={onCloseIssueModal} className="text-slate-400 hover:text-slate-700">✕</button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-slate-600">
                Describe the discrepancy, delivery schedule issue, or clarification requested from the buyer (minimum 5 characters).
              </p>
              <textarea
                rows={4}
                required
                minLength={5}
                value={issueReason}
                onChange={(e) => onChangeIssueReason(e.target.value)}
                placeholder="Explain the issue clearly..."
                className="w-full p-3 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end gap-2">
              <button type="button" onClick={onCloseIssueModal} className="px-3 py-1.5 text-sm text-slate-600">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingAction || issueReason.trim().length < 5}
                className="px-4 py-1.5 rounded-lg bg-rose-600 text-white text-sm font-semibold disabled:opacity-50"
              >
                Submit Issue
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export const SupplierPOPortalPage: React.FC = () => {
  const { token = '' } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [po, setPo] = useState<SupplierPortalPOResponse | null>(null);

  const [submittingAction, setSubmittingAction] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [supplierRef, setSupplierRef] = useState('');
  const [ackComments, setAckComments] = useState('');
  const [issueModalOpen, setIssueModalOpen] = useState(false);
  const [issueReason, setIssueReason] = useState('');

  const [shipmentRef, setShipmentRef] = useState('');
  const [carrier, setCarrier] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [estimatedDeliveryDate, setEstimatedDeliveryDate] = useState('');
  const [shipmentNotes, setShipmentNotes] = useState('');
  const [shipmentFile, setShipmentFile] = useState<File | null>(null);

  const [deliveryDate, setDeliveryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [receivedQuantity, setReceivedQuantity] = useState('');
  const [deliveryNotes, setDeliveryNotes] = useState('');
  const [deliveryFile, setDeliveryFile] = useState<File | null>(null);

  const loadPortal = useCallback(async () => {
    if (!token) {
      setErrorStatus(404);
      setErrorMessage('Invalid Purchase Order portal link.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    setErrorStatus(null);
    try {
      const data = await getSupplierPoPortalApi(token);
      setPo(data);
    } catch (err: any) {
      setErrorStatus(err?.status || 400);
      setErrorMessage(err?.message || 'Unable to load Purchase Order details.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const handleDownloadPdf = async () => {
    try {
      const { blob, filename } = await downloadSupplierPoPdfBlobApi(token);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to download Purchase Order PDF.');
    }
  };

  const handleAcceptPo = async () => {
    setSubmittingAction(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      await acknowledgeSupplierPoApi(token, {
        ...(supplierRef.trim() ? { supplier_reference: supplierRef.trim() } : {}),
        ...(ackComments.trim() ? { comments: ackComments.trim() } : {}),
      });
      setActionFeedback('Purchase Order accepted successfully.');
      await loadPortal();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to acknowledge Purchase Order.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSubmitIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAction(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      await raiseIssueSupplierPoApi(token, {
        reason: issueReason.trim(),
        ...(supplierRef.trim() ? { supplier_reference: supplierRef.trim() } : {}),
      });
      setIssueModalOpen(false);
      setIssueReason('');
      setActionFeedback('Clarification / issue submitted to the buyer.');
      await loadPortal();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to submit issue.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSubmitShipment = async (e: React.FormEvent) => {
    e.preventDefault();
    const valErr = validateSupplierShipmentForm({
      shipmentRef,
      carrier,
      trackingNumber,
      file: shipmentFile,
    });
    if (valErr) {
      setActionError(valErr);
      return;
    }
    setSubmittingAction(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      const fd = new FormData();
      fd.append('shipment_reference', shipmentRef.trim());
      fd.append('carrier', carrier.trim());
      fd.append('tracking_number', trackingNumber.trim());
      if (estimatedDeliveryDate.trim()) {
        fd.append('estimated_delivery_date', new Date(estimatedDeliveryDate).toISOString());
      }
      if (shipmentNotes.trim()) fd.append('shipment_notes', shipmentNotes.trim());
      if (shipmentFile) fd.append('supporting_document', shipmentFile);

      await submitSupplierShipmentApi(token, fd);
      setShipmentRef('');
      setCarrier('');
      setTrackingNumber('');
      setShipmentNotes('');
      setShipmentFile(null);
      setActionFeedback('Shipment details recorded and buyer notified.');
      await loadPortal();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to submit shipment information.');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSubmitDeliveryReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryDate) {
      setActionError('Delivery date is required.');
      return;
    }
    setSubmittingAction(true);
    setActionError(null);
    setActionFeedback(null);
    try {
      const fd = new FormData();
      fd.append('delivery_date', new Date(deliveryDate).toISOString());
      if (receivedQuantity.trim()) fd.append('received_quantity', receivedQuantity.trim());
      if (deliveryNotes.trim()) fd.append('notes', deliveryNotes.trim());
      if (deliveryFile) fd.append('proof_document', deliveryFile);

      await submitSupplierDeliveryReportApi(token, fd);
      setActionFeedback('Delivery report submitted. Awaiting buyer confirmation.');
      await loadPortal();
    } catch (err: any) {
      setActionError(err?.message || 'Failed to submit delivery report.');
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <SupplierPOPortalView
      loading={loading}
      errorStatus={errorStatus}
      errorMessage={errorMessage}
      po={po}
      submittingAction={submittingAction}
      actionFeedback={actionFeedback}
      actionError={actionError}
      supplierRef={supplierRef}
      ackComments={ackComments}
      issueModalOpen={issueModalOpen}
      issueReason={issueReason}
      shipmentRef={shipmentRef}
      carrier={carrier}
      trackingNumber={trackingNumber}
      estimatedDeliveryDate={estimatedDeliveryDate}
      shipmentNotes={shipmentNotes}
      shipmentFile={shipmentFile}
      deliveryDate={deliveryDate}
      receivedQuantity={receivedQuantity}
      deliveryNotes={deliveryNotes}
      deliveryFile={deliveryFile}
      onDownloadPdf={handleDownloadPdf}
      onChangeSupplierRef={setSupplierRef}
      onChangeAckComments={setAckComments}
      onAcceptPo={handleAcceptPo}
      onOpenIssueModal={() => setIssueModalOpen(true)}
      onCloseIssueModal={() => setIssueModalOpen(false)}
      onChangeIssueReason={setIssueReason}
      onSubmitIssue={handleSubmitIssue}
      onChangeShipmentRef={setShipmentRef}
      onChangeCarrier={setCarrier}
      onChangeTrackingNumber={setTrackingNumber}
      onChangeEstimatedDeliveryDate={setEstimatedDeliveryDate}
      onChangeShipmentNotes={setShipmentNotes}
      onSelectShipmentFile={setShipmentFile}
      onSubmitShipment={handleSubmitShipment}
      onChangeDeliveryDate={setDeliveryDate}
      onChangeReceivedQuantity={setReceivedQuantity}
      onChangeDeliveryNotes={setDeliveryNotes}
      onSelectDeliveryFile={setDeliveryFile}
      onSubmitDeliveryReport={handleSubmitDeliveryReport}
    />
  );
};
