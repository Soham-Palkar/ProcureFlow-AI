import React, { useState } from 'react';
import { ShoppingBag, Truck, CheckCircle2, FileDown, Eye, X } from 'lucide-react';
import { PurchaseOrder } from '../types/procurement';

interface PurchaseOrdersViewProps {
  orders: PurchaseOrder[];
  highlightedPo?: string;
  onUpdatePoStatus: (poNumber: string, status: PurchaseOrder['status']) => void;
}

export const PurchaseOrdersView: React.FC<PurchaseOrdersViewProps> = ({
  orders,
  highlightedPo,
  onUpdatePoStatus,
}) => {
  const [inspectPo, setInspectPo] = useState<PurchaseOrder | null>(null);

  const handleDownloadPo = (po: PurchaseOrder) => {
    const content = [
      `ACME GLOBAL CORP — OFFICIAL PURCHASE ORDER`,
      `PO Number: ${po.poNumber}`,
      `Linked Requisition: ${po.prId}`,
      `Supplier: ${po.supplierName}`,
      `Item: ${po.itemSummary} (${po.quantity})`,
      `Total Amount: $${po.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
      `Payment Terms: ${po.paymentTerms}`,
      `Issued Date: ${po.issuedDate}`,
      `Expected Delivery: ${po.expectedDelivery}`,
      `Status: ${po.status}`,
      po.notes ? `Notes: ${po.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${po.poNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex flex-col w-full space-y-6">
      <div>
        <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
          Purchase Orders
        </h1>
        <p className="text-[14px] text-secondary">
          Track authorized purchase orders, supplier dispatch milestones, and goods receipts.
        </p>
      </div>

      <div className="w-full overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-surface-container-low text-[11px] text-secondary uppercase tracking-wider h-10">
                <th className="pl-4 pr-2 font-semibold">PO Number</th>
                <th className="px-2 font-semibold">Supplier</th>
                <th className="px-2 font-semibold">Item &amp; Quantity</th>
                <th className="px-2 font-semibold text-right">Total</th>
                <th className="px-2 font-semibold">Expected Delivery</th>
                <th className="px-2 font-semibold">Status</th>
                <th className="pl-2 pr-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low/60">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center">
                    <div className="w-12 h-12 rounded-xl bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-3">
                      <ShoppingBag className="w-6 h-6" />
                    </div>
                    <p className="text-[14px] font-semibold text-on-surface">No purchase orders issued yet</p>
                    <p className="text-[13px] text-secondary mt-1 max-w-sm mx-auto">
                      Purchase orders are automatically generated once purchase requests and quotations are approved.
                    </p>
                  </td>
                </tr>
              ) : (
                orders.map((po) => {
                  const isHighlighted = po.poNumber === highlightedPo;
                return (
                  <tr
                    key={po.poNumber}
                    className={`transition-colors ${
                      isHighlighted
                        ? 'bg-tertiary-fixed/25'
                        : 'hover:bg-surface-container-low/50'
                    }`}
                  >
                    <td className="py-3.5 pl-4 pr-2 whitespace-nowrap">
                      <div className="flex flex-col">
                        <span className="font-mono text-[13px] font-semibold text-primary">
                          {po.poNumber}
                        </span>
                        <span className="text-[11px] text-secondary font-mono">{po.prId}</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-2 text-[13px] font-medium text-on-surface whitespace-nowrap">
                      {po.supplierName}
                    </td>
                    <td className="py-3.5 px-2">
                      <div className="text-[13px] text-on-surface font-medium">
                        {po.itemSummary}
                      </div>
                      <div className="text-[11px] text-secondary">{po.quantity}</div>
                    </td>
                    <td className="py-3.5 px-2 text-[13px] font-mono font-semibold text-on-surface text-right tabular-nums whitespace-nowrap">
                      ${po.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="py-3.5 px-2 text-[13px] text-secondary whitespace-nowrap">
                      {po.expectedDelivery}
                    </td>
                    <td className="py-3.5 px-2 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium ${
                          po.status === 'Delivered'
                            ? 'bg-tertiary-fixed text-on-tertiary-fixed'
                            : po.status === 'In Transit'
                            ? 'bg-primary-fixed text-on-primary-fixed'
                            : 'bg-secondary-container text-on-secondary-container'
                        }`}
                      >
                        {po.status === 'Delivered' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : po.status === 'In Transit' ? (
                          <Truck className="w-3.5 h-3.5" />
                        ) : (
                          <ShoppingBag className="w-3.5 h-3.5" />
                        )}
                        {po.status}
                      </span>
                    </td>
                    <td className="py-3.5 pl-2 pr-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {po.status === 'Issued' && (
                          <button
                            type="button"
                            onClick={() => onUpdatePoStatus(po.poNumber, 'In Transit')}
                            className="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-medium text-primary cursor-pointer"
                          >
                            Mark Shipped
                          </button>
                        )}
                        {po.status === 'In Transit' && (
                          <button
                            type="button"
                            onClick={() => onUpdatePoStatus(po.poNumber, 'Delivered')}
                            className="px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-medium text-tertiary cursor-pointer"
                          >
                            Confirm Receipt
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`Inspect ${po.poNumber}`}
                          onClick={() => setInspectPo(po)}
                          className="p-1.5 rounded text-secondary hover:text-on-surface hover:bg-surface-container-low cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Download ${po.poNumber}`}
                          onClick={() => handleDownloadPo(po)}
                          className="p-1.5 rounded text-secondary hover:text-primary hover:bg-surface-container-low cursor-pointer"
                        >
                          <FileDown className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      </div>

      {inspectPo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <span className="font-mono text-[15px] font-semibold text-on-surface">
                {inspectPo.poNumber}
              </span>
              <button
                type="button"
                onClick={() => setInspectPo(null)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-[13px]">
              <div className="flex justify-between">
                <span className="text-secondary">Supplier</span>
                <span className="font-semibold text-on-surface">{inspectPo.supplierName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Item</span>
                <span className="font-medium text-on-surface">{inspectPo.itemSummary}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Quantity</span>
                <span className="font-mono text-on-surface">{inspectPo.quantity}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Total Value</span>
                <span className="font-mono font-semibold text-tertiary">
                  ${inspectPo.totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Payment Terms</span>
                <span className="text-on-surface">{inspectPo.paymentTerms}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-secondary">Issued Date</span>
                <span className="text-on-surface">{inspectPo.issuedDate}</span>
              </div>
              {inspectPo.notes && (
                <div className="p-3 rounded-lg bg-surface-container-low text-on-surface-variant">
                  <span className="text-[11px] font-semibold uppercase text-secondary block mb-0.5">
                    Approver Notes
                  </span>
                  {inspectPo.notes}
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-surface-container-low flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleDownloadPo(inspectPo)}
                className="px-3.5 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface cursor-pointer"
              >
                Download PO
              </button>
              <button
                type="button"
                onClick={() => setInspectPo(null)}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
