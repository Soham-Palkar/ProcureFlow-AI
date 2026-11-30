import React, { useState, useEffect } from 'react';
import {
  Search,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Plus,
  ShieldCheck,
  X,
  UploadCloud,
  Clock,
  ExternalLink,
  Mail,
  Phone,
  Globe,
  Tag,
  AlertCircle,
  XCircle,
  FileCheck,
} from 'lucide-react';
import { Supplier } from '../types/procurement';
import { SupplierReviewModal } from './SupplierReviewModal';

interface SuppliersViewProps {
  suppliers: Supplier[];
  highlightedSupplierId?: string;
  onResolveCompliance: (supplierId: string, newExpiry: string) => void;
  onRefreshSuppliers?: () => Promise<void> | void;
  onAddSupplier: (supplier: Supplier) => void;
}

export const SuppliersView: React.FC<SuppliersViewProps> = ({
  suppliers,
  highlightedSupplierId,
  onResolveCompliance,
  onRefreshSuppliers,
  onAddSupplier,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending' | 'under_review' | 'changes_requested' | 'approved' | 'rejected' | 'action'
  >('all');
  const [resolvingSupplier, setResolvingSupplier] = useState<Supplier | null>(null);
  const [viewingSupplier, setViewingSupplier] = useState<Supplier | null>(null);
  const [reviewingSupplierId, setReviewingSupplierId] = useState<string | null>(null);
  const [newCertExpiry, setNewCertExpiry] = useState('Nov 2027');
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);

  const [supName, setSupName] = useState('');
  const [supCategory, setSupCategory] = useState('Electronics & Sensors');
  const [supLocation, setSupLocation] = useState('');
  const [supEmail, setSupEmail] = useState('');

  // Scroll highlighted supplier into view and open details if directed
  useEffect(() => {
    if (highlightedSupplierId) {
      const match = suppliers.find((s) => s.id === highlightedSupplierId);
      if (match) {
        setViewingSupplier(match);
      }
      const el = document.getElementById(`supplier-row-${highlightedSupplierId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [highlightedSupplierId, suppliers]);

  const filtered = suppliers.filter((s) => {
    if (highlightedSupplierId && s.id === highlightedSupplierId) {
      return true;
    }
    const q = search.trim().toLowerCase();
    if (
      q &&
      !s.name.toLowerCase().includes(q) &&
      !s.category.toLowerCase().includes(q) &&
      !s.vendorCode.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (statusFilter === 'all') return true;
    if (statusFilter === 'pending') return s.status === 'pending';
    if (statusFilter === 'under_review') return s.status === 'under_review';
    if (statusFilter === 'changes_requested') return s.status === 'changes_requested';
    if (statusFilter === 'approved') return s.status === 'approved' || s.status === 'active';
    if (statusFilter === 'rejected') return s.status === 'rejected';
    if (statusFilter === 'action') {
      return (
        s.status === 'pending' ||
        s.status === 'under_review' ||
        s.status === 'changes_requested' ||
        s.complianceStatus !== 'Compliant'
      );
    }
    return true;
  });

  const handleCreateSupplier = () => {
    if (!supName.trim()) return;
    const initials = supName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('');
    onAddSupplier({
      id: `sup-${Date.now()}`,
      vendorCode: `V-${7100 + suppliers.length}`,
      name: supName.trim(),
      initials: initials || 'SP',
      category: supCategory.trim(),
      location: supLocation.trim() || 'Austin, TX',
      tier: 'Standard',
      rating: '4.7',
      onTimeRate: '97.0%',
      activeOrders: 0,
      complianceStatus: 'Compliant',
      status: 'pending',
      isoCertificate: 'ISO 9001:2015',
      isoExpiry: 'Dec 2026',
      paymentTerms: 'Net 60 Days',
      contactEmail: supEmail.trim() || 'procurement@supplier.com',
    });
    setSupName('');
    setSupLocation('');
    setSupEmail('');
    setNewSupplierOpen(false);
  };

  return (
    <div className="flex flex-col w-full space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Suppliers
          </h1>
          <p className="text-[14px] text-secondary">
            Manage verified vendor profiles, delivery SLAs, and ISO compliance certificates.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setNewSupplierOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary transition-colors shadow-sm self-start sm:self-auto whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-[17px] h-[17px]" />
          <span>Onboard Supplier</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-surface-container-lowest p-2.5 rounded-xl shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="w-[17px] h-[17px] text-outline absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search suppliers by name, code, or category..."
            className="w-full h-9 pl-9 pr-4 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary-container"
          />
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-container-low overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-surface-container-lowest text-on-surface shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            All ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'pending'
                ? 'bg-surface-container-lowest text-amber-800 shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Pending Review ({suppliers.filter((s) => s.status === 'pending').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('under_review')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'under_review'
                ? 'bg-surface-container-lowest text-blue-800 shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Under Review ({suppliers.filter((s) => s.status === 'under_review').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('changes_requested')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'changes_requested'
                ? 'bg-surface-container-lowest text-purple-800 shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Changes Requested ({suppliers.filter((s) => s.status === 'changes_requested').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('approved')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'approved'
                ? 'bg-surface-container-lowest text-emerald-800 shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Approved ({suppliers.filter((s) => s.status === 'approved' || s.status === 'active').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('rejected')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'rejected'
                ? 'bg-surface-container-lowest text-rose-800 shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Rejected ({suppliers.filter((s) => s.status === 'rejected').length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('action')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              statusFilter === 'action'
                ? 'bg-surface-container-lowest text-error shadow-xs font-semibold'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Needs Action (
            {
              suppliers.filter(
                (s) =>
                  s.status === 'pending' ||
                  s.status === 'under_review' ||
                  s.status === 'changes_requested' ||
                  s.complianceStatus !== 'Compliant'
              ).length
            }
            )
          </button>
        </div>
      </div>

      {/* Suppliers Table */}
      <div className="w-full overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-surface-container-low text-[11px] text-secondary uppercase tracking-wider h-10">
                <th className="pl-4 pr-2 font-semibold">Supplier</th>
                <th className="px-2 font-semibold">Category</th>
                <th className="px-2 font-semibold">On-Time SLA</th>
                <th className="px-2 font-semibold">Payment Terms</th>
                <th className="px-2 font-semibold">Compliance &amp; Verification</th>
                <th className="pl-2 pr-4 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low/60">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <div className="w-12 h-12 rounded-xl bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-3">
                      <Building2 className="w-6 h-6" />
                    </div>
                    <p className="text-[14px] font-semibold text-on-surface">No matching suppliers found</p>
                    <p className="text-[13px] text-secondary mt-1 max-w-sm mx-auto">
                      Adjust your search or filter to see registered vendors and contractors.
                    </p>
                    <button
                      type="button"
                      onClick={() => setNewSupplierOpen(true)}
                      className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-on-primary text-[13px] font-medium hover:bg-primary-container transition-colors cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      <span>Add Supplier</span>
                    </button>
                  </td>
                </tr>
              ) : (
                filtered.map((sup) => {
                  const isHighlighted = sup.id === highlightedSupplierId;
                  const isExpired = sup.complianceStatus === 'Certificate Expired';
                  const isPending = sup.status === 'pending';
                  const isUnderReview = sup.status === 'under_review';
                  const isChangesRequested = sup.status === 'changes_requested';
                  const isApproved = sup.status === 'approved' || sup.status === 'active';
                  const isRejected = sup.status === 'rejected';

                return (
                  <tr
                    key={sup.id}
                    id={`supplier-row-${sup.id}`}
                    className={`transition-colors ${
                      isHighlighted
                        ? 'bg-blue-50/70 border-l-4 border-l-blue-600 ring-1 ring-blue-500/30'
                        : 'hover:bg-surface-container-low/50'
                    }`}
                  >
                    <td className="py-3.5 pl-4 pr-2">
                      <div className="flex items-center gap-3 min-w-[220px]">
                        <div className="w-9 h-9 rounded-lg bg-primary-fixed text-on-primary-fixed flex items-center justify-center text-[12px] font-bold shrink-0">
                          {sup.initials}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[14px] font-semibold text-on-surface truncate">
                              {sup.name}
                            </span>
                            <span className="text-[11px] font-mono text-secondary">
                              {sup.vendorCode}
                            </span>
                          </div>
                          <span className="text-[11px] text-secondary">
                            {sup.location} ·{' '}
                            {isPending ? (
                              <span className="font-semibold text-amber-700">Pending Review</span>
                            ) : isUnderReview ? (
                              <span className="font-semibold text-blue-700">Under Review</span>
                            ) : isChangesRequested ? (
                              <span className="font-semibold text-purple-700">Changes Requested</span>
                            ) : isApproved ? (
                              <span className="font-semibold text-emerald-700">Approved</span>
                            ) : isRejected ? (
                              <span className="font-semibold text-rose-700">Rejected</span>
                            ) : (
                              sup.tier
                            )}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-[13px] text-on-surface-variant whitespace-nowrap">
                      {sup.category}
                    </td>
                    <td className="py-3.5 px-2 text-[13px] font-mono font-semibold text-on-surface tabular-nums whitespace-nowrap">
                      {sup.onTimeRate}
                    </td>
                    <td className="py-3.5 px-2 text-[13px] text-secondary whitespace-nowrap">
                      {sup.paymentTerms}
                    </td>
                    <td className="py-3.5 px-2 whitespace-nowrap">
                      {isPending ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[12px] font-medium">
                          <Clock className="w-3.5 h-3.5 text-amber-600" />
                          <span>Pending Review</span>
                        </div>
                      ) : isUnderReview ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 text-[12px] font-medium">
                          <ShieldCheck className="w-3.5 h-3.5 text-blue-600" />
                          <span>Under Review</span>
                        </div>
                      ) : isChangesRequested ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-800 border border-purple-200 text-[12px] font-medium">
                          <AlertCircle className="w-3.5 h-3.5 text-purple-600" />
                          <span>Changes Requested</span>
                        </div>
                      ) : isRejected ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-800 border border-rose-200 text-[12px] font-medium">
                          <XCircle className="w-3.5 h-3.5 text-rose-600" />
                          <span>Rejected</span>
                        </div>
                      ) : isExpired ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container text-[12px] font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{sup.isoCertificate}</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[12px] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Approved · Verified</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 pl-2 pr-4 text-right whitespace-nowrap">
                      <div className="flex items-center justify-end gap-2">
                        {/* Review Supplier Button for Pending, Under Review, or Changes Requested */}
                        {(isPending || isUnderReview || isChangesRequested) && (
                          <button
                            type="button"
                            onClick={() => setReviewingSupplierId(sup.id)}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-semibold transition-colors shadow-xs cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            <span>Review</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setViewingSupplier(sup)}
                          className="px-2.5 py-1 rounded-lg border border-gray-300 text-[12px] font-medium text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                        >
                          View Details
                        </button>

                        {isExpired && (
                          <button
                            type="button"
                            onClick={() => {
                              setResolvingSupplier(sup);
                              setNewCertExpiry('Nov 2027');
                            }}
                            className="px-3 py-1 rounded-lg bg-error text-on-error text-[12px] font-medium hover:opacity-90 transition-opacity cursor-pointer"
                          >
                            Renew Certificate
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Resolve Expired Compliance Modal */}
      {resolvingSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-primary" />
                <h3 className="text-[15px] font-semibold text-on-surface">
                  Renew Compliance Certificate
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setResolvingSupplier(null)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="p-3 rounded-lg bg-error-container/30 text-[13px] text-on-surface">
                <span className="font-semibold">{resolvingSupplier.name}</span> currently has an
                expired ISO 9001:2015 certificate ({resolvingSupplier.isoExpiry}). Verify the
                updated audit packet to restore purchasing eligibility.
              </div>
              <div className="p-4 rounded-xl border border-dashed border-outline-variant bg-surface-container-low/50 flex flex-col items-center text-center gap-1.5">
                <UploadCloud className="w-6 h-6 text-primary" />
                <span className="text-[13px] font-medium text-on-surface">
                  ISO-9001-2015_NordicMetals_2027.pdf
                </span>
                <span className="text-[11px] text-tertiary font-medium">
                  Checksum verified via DNV Registrar
                </span>
              </div>
              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  New Certificate Expiration
                </label>
                <input
                  type="text"
                  value={newCertExpiry}
                  onChange={(e) => setNewCertExpiry(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setResolvingSupplier(null)}
                className="px-3 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onResolveCompliance(resolvingSupplier.id, newCertExpiry);
                  setResolvingSupplier(null);
                }}
                className="px-4 py-1.5 rounded-lg bg-tertiary-container text-on-primary text-[13px] font-medium hover:bg-tertiary cursor-pointer"
              >
                Verify &amp; Mark Compliant
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Onboard Supplier Modal */}
      {newSupplierOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-primary" />
                <h3 className="text-[15px] font-semibold text-on-surface">Onboard Supplier</h3>
              </div>
              <button
                type="button"
                onClick={() => setNewSupplierOpen(false)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  Company Name
                </label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="e.g. Zurich Precision Instruments AG"
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>
              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  Primary Category
                </label>
                <input
                  type="text"
                  value={supCategory}
                  onChange={(e) => setSupCategory(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Headquarters
                  </label>
                  <input
                    type="text"
                    value={supLocation}
                    onChange={(e) => setSupLocation(e.target.value)}
                    placeholder="Zurich, Switzerland"
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Contact Email
                  </label>
                  <input
                    type="email"
                    value={supEmail}
                    onChange={(e) => setSupEmail(e.target.value)}
                    placeholder="rfq@zurichpi.ch"
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewSupplierOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!supName.trim()}
                onClick={handleCreateSupplier}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary disabled:opacity-50 cursor-pointer"
              >
                Add Supplier
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supplier Profile / Details Modal */}
      {viewingSupplier && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex items-start justify-between bg-gray-50/70">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center font-bold text-sm shrink-0">
                  {viewingSupplier.initials}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-semibold text-gray-900 truncate max-w-xs">
                      {viewingSupplier.name}
                    </h3>
                    <span className="text-xs font-mono text-gray-500">
                      {viewingSupplier.vendorCode}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    {viewingSupplier.status === 'pending' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-amber-100 text-amber-800 font-medium">
                        <Clock className="w-3 h-3 text-amber-600" /> Pending Review
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-green-100 text-green-700 font-medium">
                        <CheckCircle2 className="w-3 h-3" /> Approved & Active
                      </span>
                    )}
                    <span className="text-xs text-gray-500">· {viewingSupplier.tier}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewingSupplier(null)}
                className="p-1.5 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 space-y-4 text-sm text-gray-700">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Category</label>
                  <p className="mt-0.5 font-medium text-gray-900">{viewingSupplier.category || 'General Supplies'}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Location / Country</label>
                  <p className="mt-0.5 font-medium text-gray-900">{viewingSupplier.location || 'Not Specified'}</p>
                </div>
              </div>

              <div className="border-t border-gray-100 pt-3 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                  <span className="text-gray-500 text-xs w-16">Email:</span>
                  {viewingSupplier.contactEmail ? (
                    <a href={`mailto:${viewingSupplier.contactEmail}`} className="text-blue-600 hover:underline">
                      {viewingSupplier.contactEmail}
                    </a>
                  ) : (
                    <span className="text-gray-400 italic">Not provided</span>
                  )}
                </div>

                {viewingSupplier.phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                    <span className="text-gray-500 text-xs w-16">Phone:</span>
                    <span>{viewingSupplier.phone}</span>
                  </div>
                )}

                {viewingSupplier.website && (
                  <div className="flex items-center gap-2">
                    <Globe className="w-4 h-4 text-gray-400 shrink-0" />
                    <span className="text-gray-500 text-xs w-16">Website:</span>
                    <a
                      href={viewingSupplier.website}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline flex items-center gap-1"
                    >
                      <span className="truncate max-w-xs">{viewingSupplier.website}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    </a>
                  </div>
                )}
              </div>

              <div className="border-t border-gray-100 pt-3 grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Payment Terms</label>
                  <p className="mt-0.5 font-medium text-gray-900">{viewingSupplier.paymentTerms}</p>
                </div>
                <div>
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wider">Compliance Status</label>
                  <p className="mt-0.5 font-medium text-gray-900">{viewingSupplier.complianceStatus}</p>
                </div>
              </div>

              {viewingSupplier.status === 'pending' && (
                <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800">
                  <p className="font-semibold flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-amber-600" />
                    Supplier Imported from Discovery — Pending Review
                  </p>
                  <p className="mt-1 text-amber-700">
                    This supplier record was imported from supplier intelligence. It is marked as Pending Review and requires verification before being used in formal RFQs or PO authorization.
                  </p>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-gray-50 border-t border-gray-100 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const targetId = viewingSupplier.id;
                  setViewingSupplier(null);
                  setReviewingSupplierId(targetId);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Open Verification Workflow</span>
              </button>
              <button
                type="button"
                onClick={() => setViewingSupplier(null)}
                className="px-4 py-2 rounded-lg bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Supplier Verification & Approval Workflow Modal */}
      <SupplierReviewModal
        supplierId={reviewingSupplierId}
        isOpen={Boolean(reviewingSupplierId)}
        onClose={() => setReviewingSupplierId(null)}
        onStatusUpdated={onRefreshSuppliers}
      />
    </div>
  );
};
