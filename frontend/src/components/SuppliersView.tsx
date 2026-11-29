import React, { useState } from 'react';
import {
  Search,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Plus,
  ShieldCheck,
  X,
  UploadCloud,
} from 'lucide-react';
import { Supplier } from '../types/procurement';

interface SuppliersViewProps {
  suppliers: Supplier[];
  highlightedSupplierId?: string;
  onResolveCompliance: (supplierId: string, newExpiry: string) => void;
  onAddSupplier: (supplier: Supplier) => void;
}

export const SuppliersView: React.FC<SuppliersViewProps> = ({
  suppliers,
  highlightedSupplierId,
  onResolveCompliance,
  onAddSupplier,
}) => {
  const [search, setSearch] = useState('');
  const [complianceFilter, setComplianceFilter] = useState<'all' | 'Compliant' | 'action'>('all');
  const [resolvingSupplier, setResolvingSupplier] = useState<Supplier | null>(null);
  const [newCertExpiry, setNewCertExpiry] = useState('Nov 2027');
  const [newSupplierOpen, setNewSupplierOpen] = useState(false);

  const [supName, setSupName] = useState('');
  const [supCategory, setSupCategory] = useState('Electronics & Sensors');
  const [supLocation, setSupLocation] = useState('');
  const [supEmail, setSupEmail] = useState('');

  const filtered = suppliers.filter((s) => {
    const q = search.trim().toLowerCase();
    if (
      q &&
      !s.name.toLowerCase().includes(q) &&
      !s.category.toLowerCase().includes(q) &&
      !s.vendorCode.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (complianceFilter === 'Compliant' && s.complianceStatus !== 'Compliant') return false;
    if (complianceFilter === 'action' && s.complianceStatus === 'Compliant') return false;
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

        <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-container-low">
          <button
            type="button"
            onClick={() => setComplianceFilter('all')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer ${
              complianceFilter === 'all'
                ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            All ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setComplianceFilter('Compliant')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer ${
              complianceFilter === 'Compliant'
                ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Compliant
          </button>
          <button
            type="button"
            onClick={() => setComplianceFilter('action')}
            className={`px-3 py-1 rounded text-[12px] font-medium transition-colors cursor-pointer ${
              complianceFilter === 'action'
                ? 'bg-surface-container-lowest text-error shadow-xs'
                : 'text-secondary hover:text-on-surface'
            }`}
          >
            Needs Action ({suppliers.filter((s) => s.complianceStatus !== 'Compliant').length})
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
                <th className="px-2 font-semibold">Compliance</th>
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
                    <p className="text-[14px] font-semibold text-on-surface">No suppliers onboarded yet</p>
                    <p className="text-[13px] text-secondary mt-1 max-w-sm mx-auto">
                      Add verified vendors and contractors to manage compliance and issue purchase orders.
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
                  const isExpired = sup.complianceStatus !== 'Compliant';
                return (
                  <tr
                    key={sup.id}
                    className={`transition-colors ${
                      isHighlighted
                        ? 'bg-error-container/15'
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
                            {sup.location} · {sup.tier}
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
                      {isExpired ? (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-error-container text-on-error-container text-[12px] font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>{sup.isoCertificate}</span>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-container text-tertiary text-[12px] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Verified · Exp {sup.isoExpiry}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 pl-2 pr-4 text-right whitespace-nowrap">
                      {isExpired ? (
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
                      ) : (
                        <span className="text-[12px] font-medium text-secondary">
                          {sup.activeOrders} active POs
                        </span>
                      )}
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
    </div>
  );
};
