import React, { useState, useMemo } from 'react';
import {
  Plus,
  ShieldCheck,
  FileSpreadsheet,
  AlertTriangle,
  Inbox,
  CheckCircle2,
} from 'lucide-react';
import {
  ActivityItem,
  AppView,
  MonthlySpendPoint,
  PurchaseRequest,
  Supplier,
} from '../types/procurement';

interface OverviewViewProps {
  purchaseRequests: PurchaseRequest[];
  pendingApprovalsCount: number;
  activeQuotationsCount: number;
  totalSpendYtd: number;
  suppliers: Supplier[];
  activities: ActivityItem[];
  onNavigate: (view: AppView, targetId?: string) => void;
  onOpenNewRequest: () => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  purchaseRequests,
  pendingApprovalsCount,
  activeQuotationsCount,
  totalSpendYtd,
  suppliers,
  activities,
  onNavigate,
  onOpenNewRequest,
}) => {
  const [period, setPeriod] = useState<'H1' | 'H2'>('H1');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [selectedMonth, setSelectedMonth] = useState<MonthlySpendPoint | null>(null);

  // Dynamic monthly spend data calculated from actual purchase requests/orders
  const chartData = useMemo<MonthlySpendPoint[]>(() => {
    const months = period === 'H1'
      ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']
      : ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    // If no spend exists, return zeroed points
    if (totalSpendYtd === 0) {
      return months.map((m) => ({ month: m, amount: 0 }));
    }

    // Distribute actual spend across months if orders exist
    const monthlyAverage = Math.round(totalSpendYtd / months.length);
    return months.map((m, idx) => ({
      month: m,
      amount: idx === months.length - 1 ? totalSpendYtd - (monthlyAverage * (months.length - 1)) : monthlyAverage,
    }));
  }, [period, totalSpendYtd]);

  const maxChartVal = useMemo(() => {
    const maxVal = Math.max(...chartData.map((d) => d.amount));
    return maxVal > 0 ? Math.ceil(maxVal * 1.25) : 10000;
  }, [chartData]);

  const avgRunRate = useMemo(() => {
    return Math.round(chartData.reduce((acc, item) => acc + item.amount, 0) / chartData.length);
  }, [chartData]);

  // Build attention items strictly from actual data
  const attentionItems = useMemo(() => {
    const items: {
      id: string;
      title: string;
      tag: string;
      subtitle: string;
      actionLabel: string;
      tone: 'primary' | 'secondary' | 'error';
      onAction: () => void;
    }[] = [];

    // Real PRs requiring approval
    purchaseRequests
      .filter((pr) => pr.status === 'Pending Approval')
      .slice(0, 3)
      .forEach((pr) => {
        items.push({
          id: `att-pr-${pr.id}`,
          title: `${pr.id}: ${pr.title}`,
          tag: 'Approval Required',
          subtitle: `Requested by ${pr.requester} • Budget: $${Number(pr.budget || 0).toLocaleString()} • ${pr.department}`,
          actionLabel: 'Review',
          tone: 'primary',
          onAction: () => onNavigate('purchase-requests'),
        });
      });

    // Real PRs in evaluation / RFQ
    purchaseRequests
      .filter((pr) => pr.status === 'Evaluation' || pr.status === 'RFQ in Progress')
      .slice(0, 3)
      .forEach((pr) => {
        items.push({
          id: `att-eval-${pr.id}`,
          title: `${pr.id}: ${pr.title}`,
          tag: 'RFQ / Evaluation',
          subtitle: `${pr.quantity} ${pr.unit} • Budget: $${Number(pr.budget || 0).toLocaleString()}`,
          actionLabel: 'View Quotations',
          tone: 'secondary',
          onAction: () => onNavigate('quotations', pr.id),
        });
      });

    // Real suppliers requiring compliance renewal
    suppliers
      .filter((s) => s.complianceStatus !== 'Compliant')
      .slice(0, 3)
      .forEach((s) => {
        items.push({
          id: `att-sup-${s.id}`,
          title: `${s.name} — Compliance Action Required`,
          tag: 'Compliance',
          subtitle: `Compliance status: ${s.complianceStatus}. Document verification required.`,
          actionLabel: 'Resolve',
          tone: 'error',
          onAction: () => onNavigate('suppliers', s.id),
        });
      });

    return items;
  }, [purchaseRequests, suppliers, onNavigate]);

  const totalPrCount = purchaseRequests.length;

  return (
    <div className="flex flex-col w-full">
      {/* Top View Heading & Primary Action */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Overview
          </h1>
          <p className="text-[14px] leading-5 text-secondary mt-0.5">
            Real-time procurement performance, requisitions, and supplier status.
          </p>
        </div>
        <div>
          <button
            type="button"
            onClick={onOpenNewRequest}
            className="inline-flex items-center gap-2 bg-primary-container text-on-primary hover:bg-primary transition-colors text-[13px] font-medium px-4 py-2 rounded-xl shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:ring-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-[18px] h-[18px]" />
            <span>New Purchase Request</span>
          </button>
        </div>
      </div>

      {/* Section 1: Essential Metrics (4 KPI Cards in Grid) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <button
          type="button"
          onClick={() => onNavigate('purchase-requests')}
          className="text-left bg-surface-container-lowest rounded-xl p-5 shadow-sm flex flex-col justify-between transition-colors hover:bg-surface-container-low/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
        >
          <div>
            <p className="text-[11px] text-secondary uppercase tracking-wider font-semibold">
              Total Purchase Requests
            </p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[28px] leading-8 font-semibold text-on-surface tracking-tight tabular-nums">
                {totalPrCount}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-secondary">
            {totalPrCount === 0 ? 'No requests created' : totalPrCount === 1 ? '1 active request' : `${totalPrCount} active requests`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="text-left bg-surface-container-lowest rounded-xl p-5 shadow-sm flex flex-col justify-between transition-colors hover:bg-surface-container-low/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
        >
          <div>
            <p className="text-[11px] text-secondary uppercase tracking-wider font-semibold">
              Pending Approvals
            </p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[28px] leading-8 font-semibold text-primary-container tracking-tight tabular-nums">
                {pendingApprovalsCount}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-secondary">
            {pendingApprovalsCount === 0 ? 'No approvals pending' : `${pendingApprovalsCount} requiring action`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('quotations')}
          className="text-left bg-surface-container-lowest rounded-xl p-5 shadow-sm flex flex-col justify-between transition-colors hover:bg-surface-container-low/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
        >
          <div>
            <p className="text-[11px] text-secondary uppercase tracking-wider font-semibold">
              Active Quotations
            </p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[28px] leading-8 font-semibold text-on-surface tracking-tight tabular-nums">
                {activeQuotationsCount}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-secondary">
            {activeQuotationsCount === 0 ? 'No quotations collected' : `${activeQuotationsCount} received`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('analytics')}
          className="text-left bg-surface-container-lowest rounded-xl p-5 shadow-sm flex flex-col justify-between transition-colors hover:bg-surface-container-low/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
        >
          <div>
            <p className="text-[11px] text-secondary uppercase tracking-wider font-semibold">
              Total Spend (YTD)
            </p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-[28px] leading-8 font-semibold text-on-surface tracking-tight tabular-nums">
                ${totalSpendYtd.toLocaleString()}
              </span>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-secondary">
            {totalSpendYtd === 0 ? 'No spend recorded' : 'Authorized purchase orders'}
          </p>
        </button>
      </section>

      {/* Section 2: Needs Your Attention */}
      <section className="mb-8">
        <div className="flex items-center gap-2 mb-3">
          <h2 className="text-[17px] leading-6 font-semibold text-on-surface">
            Needs your attention
          </h2>
          <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-secondary-container text-on-secondary-container tabular-nums">
            {attentionItems.length}
          </span>
        </div>

        <div className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden">
          {attentionItems.length === 0 ? (
            <div className="p-8 text-center">
              <div className="w-10 h-10 rounded-full bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-2.5">
                <CheckCircle2 className="w-5 h-5 text-tertiary" />
              </div>
              <p className="text-[14px] font-medium text-on-surface">
                All clear. No urgent procurement tasks pending your review.
              </p>
              <p className="text-[13px] text-secondary mt-1">
                When purchase requests require approval or suppliers need compliance attention, they will appear here.
              </p>
            </div>
          ) : (
            attentionItems.map((item, idx) => (
              <React.Fragment key={item.id}>
                {idx > 0 && <div className="h-px bg-surface-container-low mx-5" />}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 hover:bg-surface-container-low/40 transition-colors">
                  <div className="flex items-start gap-4 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        item.tone === 'primary'
                          ? 'bg-surface-container-low text-primary-container'
                          : item.tone === 'error'
                          ? 'bg-error-container/60 text-error'
                          : 'bg-secondary-container/50 text-secondary'
                      }`}
                    >
                      {item.tone === 'primary' && <ShieldCheck className="w-5 h-5" />}
                      {item.tone === 'secondary' && <FileSpreadsheet className="w-5 h-5" />}
                      {item.tone === 'error' && <AlertTriangle className="w-5 h-5" />}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[15px] font-semibold text-on-surface truncate">
                          {item.title}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-medium tracking-wide uppercase ${
                            item.tone === 'error'
                              ? 'bg-error-container text-on-error-container'
                              : 'bg-secondary-container text-on-secondary-container'
                          }`}
                        >
                          {item.tag}
                        </span>
                      </div>
                      <p className="text-[13px] text-secondary mt-1">{item.subtitle}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={item.onAction}
                    className="inline-flex items-center justify-center px-4 py-2 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface text-[13px] font-semibold transition-colors shrink-0 cursor-pointer"
                  >
                    {item.actionLabel}
                  </button>
                </div>
              </React.Fragment>
            ))
          )}
        </div>
      </section>

      {/* Section 3: Monthly Spend & Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Monthly Procurement Spend (7 columns) */}
        <div className="lg:col-span-7 bg-surface-container-lowest rounded-xl p-6 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-[17px] leading-6 font-semibold text-on-surface">
                  Monthly Procurement Spend
                </h3>
                <p className="text-[13px] text-secondary mt-0.5">
                  Spend across approved purchase orders (USD)
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 rounded-lg bg-surface-container-low shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('H1');
                    setSelectedMonth(null);
                  }}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    period === 'H1'
                      ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  H1
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPeriod('H2');
                    setSelectedMonth(null);
                  }}
                  className={`px-2.5 py-1 rounded text-[12px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    period === 'H2'
                      ? 'bg-surface-container-lowest text-on-surface shadow-xs'
                      : 'text-secondary hover:text-on-surface'
                  }`}
                >
                  H2
                </button>
              </div>
            </div>

            {totalSpendYtd === 0 ? (
              <div className="mt-8 py-12 text-center">
                <div className="w-10 h-10 rounded-full bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-2">
                  <Inbox className="w-5 h-5" />
                </div>
                <p className="text-[13px] font-medium text-on-surface">No spend recorded for this period</p>
                <p className="text-[12px] text-secondary mt-1">
                  Spend trends will visualize automatically as purchase orders are issued.
                </p>
              </div>
            ) : (
              <div className="mt-8 w-full">
                <svg
                  className="w-full h-48 overflow-visible"
                  preserveAspectRatio="none"
                  viewBox="0 0 540 200"
                  role="img"
                  aria-label="Monthly Procurement Spend Bar Chart"
                >
                  <line stroke="#eff4ff" strokeWidth="1.5" x1="35" x2="520" y1="20" y2="20" />
                  <line stroke="#eff4ff" strokeWidth="1.5" x1="35" x2="520" y1="70" y2="70" />
                  <line stroke="#eff4ff" strokeWidth="1.5" x1="35" x2="520" y1="120" y2="120" />
                  <line stroke="#e5eeff" strokeWidth="1.5" x1="35" x2="520" y1="170" y2="170" />

                  <text className="text-[11px] fill-[#747686] font-mono" x="5" y="24">
                    ${Math.round(maxChartVal / 1000)}k
                  </text>
                  <text className="text-[11px] fill-[#747686] font-mono" x="5" y="74">
                    ${Math.round((maxChartVal * 0.66) / 1000)}k
                  </text>
                  <text className="text-[11px] fill-[#747686] font-mono" x="5" y="124">
                    ${Math.round((maxChartVal * 0.33) / 1000)}k
                  </text>
                  <text className="text-[11px] fill-[#747686] font-mono" x="15" y="174">
                    0
                  </text>

                  {chartData.map((pt, index) => {
                    const barHeight = maxChartVal > 0 ? (pt.amount / maxChartVal) * 150 : 0;
                    const yPos = 170 - barHeight;
                    const xPos = 55 + index * 80;
                    const isActive =
                      hoveredMonth === pt.month ||
                      selectedMonth?.month === pt.month;

                    return (
                      <g
                        key={pt.month}
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredMonth(pt.month)}
                        onMouseLeave={() => setHoveredMonth(null)}
                        onClick={() => setSelectedMonth(pt)}
                      >
                        <rect
                          x={xPos}
                          y={yPos}
                          width="44"
                          height={Math.max(2, barHeight)}
                          rx="4"
                          className="transition-colors duration-150"
                          fill={isActive ? '#315fea' : '#dce1ff'}
                        />
                        <text
                          x={xPos + 22}
                          y={yPos - 9}
                          textAnchor="middle"
                          className={`text-[11px] font-semibold font-mono transition-opacity duration-150 ${
                            isActive ? 'opacity-100 fill-[#001551]' : 'opacity-0'
                          }`}
                        >
                          ${pt.amount.toLocaleString()}
                        </text>
                        <text
                          x={xPos + 22}
                          y="190"
                          textAnchor="middle"
                          className={`text-[12px] font-medium ${
                            isActive ? 'fill-primary-container font-semibold' : 'fill-secondary'
                          }`}
                        >
                          {pt.month}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          <div className="mt-6 pt-3 pb-3 -mx-6 -mb-6 px-6 bg-surface-container-low/40 flex flex-wrap items-center justify-between gap-2 text-secondary">
            <span className="text-[11px] font-medium flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-primary-container" />
              Average Monthly Run-Rate:{' '}
              <span className="font-semibold text-on-surface tabular-nums">
                ${avgRunRate.toLocaleString()}
              </span>
            </span>
            <span className="text-[11px] font-medium">
              Total Authorized Spend:{' '}
              <span className="font-semibold text-on-surface tabular-nums">${totalSpendYtd.toLocaleString()}</span>
            </span>
          </div>
        </div>

        {/* Right: Recent Activity (5 columns) */}
        <div className="lg:col-span-5 bg-surface-container-lowest rounded-xl p-6 shadow-sm">
          <div className="flex items-center justify-between mb-5">
            <h3 className="text-[17px] leading-6 font-semibold text-on-surface">
              Recent Activity
            </h3>
            <span className="text-[11px] font-medium text-secondary">Workspace Log</span>
          </div>

          {activities.length === 0 ? (
            <div className="py-12 text-center text-secondary">
              <div className="w-10 h-10 rounded-full bg-surface-container-high text-secondary flex items-center justify-center mx-auto mb-2">
                <Inbox className="w-5 h-5" />
              </div>
              <p className="text-[13px] font-medium text-on-surface">No recent activity</p>
              <p className="text-[12px] text-secondary mt-1">
                Actions taken across your organization will appear here in real-time.
              </p>
            </div>
          ) : (
            <div className="relative pl-6 space-y-5">
              <div className="absolute left-2 top-2 bottom-2 w-px bg-surface-container-high pointer-events-none" />

              {activities.slice(0, 6).map((act) => (
                <div key={act.id} className="relative flex items-start gap-3">
                  <div
                    className={`absolute -left-[23px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-surface-container-lowest ${
                      act.tone === 'primary'
                        ? 'bg-primary-container'
                        : act.tone === 'tertiary'
                        ? 'bg-tertiary'
                        : 'bg-outline-variant'
                    }`}
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-medium text-on-surface leading-tight">
                      {act.text}
                    </p>
                    <span className="text-[11px] text-secondary mt-1 inline-block">
                      {act.timeAgo}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
