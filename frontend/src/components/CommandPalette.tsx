import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  FileText,
  ShieldCheck,
  Building2,
  ShoppingBag,
  ArrowRight,
  X,
} from 'lucide-react';
import {
  AppView,
  ApprovalRequest,
  PurchaseOrder,
  PurchaseRequest,
  Supplier,
} from '../types/procurement';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  purchaseRequests: PurchaseRequest[];
  approvals: ApprovalRequest[];
  suppliers: Supplier[];
  purchaseOrders: PurchaseOrder[];
  onJump: (view: AppView, targetId?: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  purchaseRequests,
  approvals,
  suppliers,
  purchaseOrders,
  onJump,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) onClose();
      } else if (e.key === 'Escape' && open) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();

  const matchingPRs = purchaseRequests
    .filter(
      (pr) =>
        !q ||
        pr.id.toLowerCase().includes(q) ||
        pr.title.toLowerCase().includes(q) ||
        pr.requester.toLowerCase().includes(q) ||
        pr.department.toLowerCase().includes(q)
    )
    .slice(0, 4);

  const matchingApprovals = approvals
    .filter(
      (apr) =>
        !q ||
        apr.id.toLowerCase().includes(q) ||
        apr.prId.toLowerCase().includes(q) ||
        apr.itemTitle.toLowerCase().includes(q) ||
        apr.supplierName.toLowerCase().includes(q)
    )
    .slice(0, 3);

  const matchingSuppliers = suppliers
    .filter(
      (s) =>
        !q ||
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.vendorCode.toLowerCase().includes(q)
    )
    .slice(0, 3);

  const matchingPOs = purchaseOrders
    .filter(
      (po) =>
        !q ||
        po.poNumber.toLowerCase().includes(q) ||
        po.supplierName.toLowerCase().includes(q) ||
        po.itemSummary.toLowerCase().includes(q)
    )
    .slice(0, 3);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-inverse-surface/40 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
    >
      <div
        className="w-full max-w-xl bg-surface-container-lowest rounded-xl shadow-xl border border-outline-variant/40 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-outline-variant/30">
          <Search className="w-4 h-4 text-outline shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search PR numbers, suppliers, approvals, or purchase orders..."
            className="flex-1 bg-transparent text-[14px] text-on-surface placeholder:text-outline focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container-low"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2 space-y-3">
          {matchingApprovals.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Approvals
              </p>
              {matchingApprovals.map((apr) => (
                <button
                  key={apr.id}
                  type="button"
                  onClick={() => {
                    onJump('approvals', apr.id);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg flex items-center justify-between text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-on-surface truncate">
                        #{apr.id} · {apr.itemTitle}
                      </div>
                      <div className="text-[11px] text-secondary truncate">
                        {apr.prId} · {apr.supplierName}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-outline shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchingPRs.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Purchase Requests
              </p>
              {matchingPRs.map((pr) => (
                <button
                  key={pr.id}
                  type="button"
                  onClick={() => {
                    if (pr.status === 'Evaluation') {
                      onJump('quotations', pr.id);
                    } else if (pr.status === 'Pending Approval') {
                      onJump('approvals', pr.id);
                    } else {
                      onJump('purchase-requests', pr.id);
                    }
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg flex items-center justify-between text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-primary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-on-surface truncate">
                        {pr.id} · {pr.title}
                      </div>
                      <div className="text-[11px] text-secondary truncate">
                        {pr.requester} · {pr.status}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-outline shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchingSuppliers.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Suppliers
              </p>
              {matchingSuppliers.map((sup) => (
                <button
                  key={sup.id}
                  type="button"
                  onClick={() => {
                    onJump('suppliers', sup.id);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg flex items-center justify-between text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Building2 className="w-4 h-4 text-secondary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-on-surface truncate">
                        {sup.name}
                      </div>
                      <div className="text-[11px] text-secondary truncate">
                        {sup.vendorCode} · {sup.complianceStatus}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-outline shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchingPOs.length > 0 && (
            <div>
              <p className="px-2.5 py-1 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Purchase Orders
              </p>
              {matchingPOs.map((po) => (
                <button
                  key={po.poNumber}
                  type="button"
                  onClick={() => {
                    onJump('purchase-orders', po.poNumber);
                    onClose();
                  }}
                  className="w-full px-3 py-2 rounded-lg flex items-center justify-between text-left hover:bg-surface-container-low transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShoppingBag className="w-4 h-4 text-tertiary shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-on-surface truncate">
                        {po.poNumber} · {po.itemSummary}
                      </div>
                      <div className="text-[11px] text-secondary truncate">
                        {po.supplierName} · ${po.totalAmount.toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-outline shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchingPRs.length === 0 &&
            matchingApprovals.length === 0 &&
            matchingSuppliers.length === 0 &&
            matchingPOs.length === 0 && (
              <div className="py-8 text-center text-[13px] text-secondary">
                No matching procurement records found for "{query}".
              </div>
            )}
        </div>
      </div>
    </div>
  );
};
