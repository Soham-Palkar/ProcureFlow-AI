import React from 'react';
import { PurchaseOrder, PurchaseRequest } from '../types/procurement';
import { BarChart3, TrendingUp, Clock, CheckCircle2 } from 'lucide-react';

interface AnalyticsViewProps {
  purchaseRequests: PurchaseRequest[];
  purchaseOrders: PurchaseOrder[];
  totalSpendYtd: number;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  purchaseRequests,
  purchaseOrders,
  totalSpendYtd,
}) => {
  const totalBudget = purchaseRequests.reduce((acc, pr) => acc + Number(pr.budget || 0), 0);

  // Group purchase requests by category
  const categoryMap = new Map<string, number>();
  purchaseRequests.forEach((pr) => {
    const cat = pr.category || 'Uncategorized';
    categoryMap.set(cat, (categoryMap.get(cat) || 0) + Number(pr.budget || 0));
  });

  const categoryBreakdown = Array.from(categoryMap.entries()).map(([category, budget]) => {
    const share = totalBudget > 0 ? Math.round((budget / totalBudget) * 100) : 0;
    return {
      category,
      spend: budget,
      budget,
      share,
    };
  });

  return (
    <div className="flex flex-col w-full space-y-6">
      <div>
        <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
          Analytics
        </h1>
        <p className="text-[14px] text-secondary">
          Live category spend distribution, requisition budget tracking, and order fulfillment.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="bg-surface-container-lowest rounded-xl p-5 shadow-sm">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            YTD Authorized Spend
          </p>
          <p className="text-[28px] leading-8 font-semibold text-on-surface mt-3 tabular-nums">
            ${totalSpendYtd.toLocaleString()}
          </p>
          <p className="text-[13px] text-secondary mt-2">
            {purchaseOrders.length === 0 ? 'No purchase orders' : `${purchaseOrders.length} authorized POs`}
          </p>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-5 shadow-sm">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Requisition Budget
          </p>
          <p className="text-[28px] leading-8 font-semibold text-primary-container mt-3 tabular-nums">
            ${totalBudget.toLocaleString()}
          </p>
          <p className="text-[13px] text-secondary mt-2">
            Across {purchaseRequests.length} purchase requests
          </p>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-5 shadow-sm">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Active Requests
          </p>
          <p className="text-[28px] leading-8 font-semibold text-on-surface mt-3 tabular-nums">
            {purchaseRequests.length}
          </p>
          <p className="text-[13px] text-secondary mt-2">
            Tracked in current workspace
          </p>
        </div>

        <div className="bg-surface-container-lowest rounded-xl p-5 shadow-sm">
          <p className="text-[11px] font-semibold text-secondary uppercase tracking-wider">
            Issued Orders
          </p>
          <p className="text-[28px] leading-8 font-semibold text-on-surface mt-3 tabular-nums">
            {purchaseOrders.length}
          </p>
          <p className="text-[13px] text-secondary mt-2">
            {purchaseOrders.filter((po) => po.status === 'Delivered').length} fulfilled
          </p>
        </div>
      </div>

      <div className="bg-surface-container-lowest rounded-xl p-6 shadow-sm space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-[17px] font-semibold text-on-surface">
              Spend by Category vs. Budget Allocation
            </h2>
            <p className="text-[13px] text-secondary">Cumulative committed requests by category</p>
          </div>
        </div>

        {categoryBreakdown.length === 0 ? (
          <div className="py-12 text-center">
            <div className="w-12 h-12 rounded-xl bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-3">
              <BarChart3 className="w-6 h-6" />
            </div>
            <p className="text-[14px] font-semibold text-on-surface">No category spend data available</p>
            <p className="text-[13px] text-secondary mt-1 max-w-sm mx-auto">
              Create purchase requests and specify categories to visualize spend distribution and budget tracking.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {categoryBreakdown.map((row) => (
              <div key={row.category} className="space-y-1.5">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-medium text-on-surface">{row.category}</span>
                  <span className="font-mono text-on-surface tabular-nums">
                    ${row.spend.toLocaleString()}{' '}
                    <span className="text-secondary text-[12px]">
                      ({row.share}%)
                    </span>
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-surface-container-low overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary-container"
                    style={{ width: `${Math.min(100, Math.max(5, row.share))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
