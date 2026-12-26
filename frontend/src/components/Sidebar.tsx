import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutGrid,
  FileText,
  Building2,
  FileSpreadsheet,
  ShoppingBag,
  ShieldCheck,
  BarChart3,
  LineChart,
  Settings,
  ChevronsUpDown,
  Check,
  X,
  Plus,
  Send,
} from 'lucide-react';
import { AppView } from '../types/procurement';
import { useOrganization } from '../hooks/useOrganization';

interface SidebarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  pendingApprovalsCount: number;
  selectedOrgId: string;
  onSelectOrg: (orgId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onNavigate,
  pendingApprovalsCount,
  selectedOrgId,
  onSelectOrg,
  mobileOpen,
  onCloseMobile,
}) => {
  const { memberships, selectedOrg, switchOrganization } = useOrganization();
  const navigate = useNavigate();
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const activeOrgName = selectedOrg?.name || 'ProcureFlow Workspace';
  const activeOrgInitial = (selectedOrg?.name?.[0] || 'P').toUpperCase();

  const workspaceItems: { id: AppView; label: string; icon: React.ReactNode }[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutGrid className="w-[18px] h-[18px]" /> },
    { id: 'purchase-requests', label: 'Purchase Requests', icon: <FileText className="w-[18px] h-[18px]" /> },
    { id: 'rfqs', label: 'RFQs', icon: <Send className="w-[18px] h-[18px]" /> },
    { id: 'suppliers', label: 'Suppliers', icon: <Building2 className="w-[18px] h-[18px]" /> },
    { id: 'quotations', label: 'Quotations', icon: <FileSpreadsheet className="w-[18px] h-[18px]" /> },
    { id: 'purchase-orders', label: 'Purchase Orders', icon: <ShoppingBag className="w-[18px] h-[18px]" /> },
  ];

  const managementItems: { id: AppView; label: string; icon: React.ReactNode; badge?: number }[] = [
    {
      id: 'approvals',
      label: 'Approvals',
      icon: <ShieldCheck className="w-[18px] h-[18px]" />,
      badge: pendingApprovalsCount,
    },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-[18px] h-[18px]" /> },
    { id: 'procurement-intelligence', label: 'Procurement Intelligence', icon: <LineChart className="w-[18px] h-[18px]" /> },
  ];

  const handleNavClick = (view: AppView) => {
    onNavigate(view);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 bg-inverse-surface/40 backdrop-blur-xs z-40 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed left-0 top-0 h-full w-[230px] bg-surface-container-lowest border-r border-outline-variant/30 z-50 flex flex-col justify-between select-none transition-transform duration-200 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* Brand Header */}
          <div className="h-[60px] px-4 flex items-center justify-between border-b border-outline-variant/30 shrink-0">
            <button
              type="button"
              onClick={() => handleNavClick('overview')}
              className="flex items-center gap-2.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container rounded-lg"
            >
              {!logoError ? (
                <img
                  src="/src/assets/images/procureflow_logo_1795761304041.jpg"
                  alt="ProcureFlow Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="h-8 w-8 rounded-lg object-contain shrink-0"
                />
              ) : (
                <div className="h-8 w-8 rounded-lg bg-primary text-on-primary flex items-center justify-center font-bold text-sm shrink-0">
                  PF
                </div>
              )}
              <div className="flex flex-col">
                <span className="text-[15px] font-semibold text-on-surface leading-tight tracking-tight">
                  ProcureFlow
                </span>
                <span className="text-[11px] font-medium text-secondary leading-tight">
                  AI Enterprise
                </span>
              </div>
            </button>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container-low"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Organization Switcher */}
          <div className="p-2 relative">
            <button
              type="button"
              onClick={() => setOrgMenuOpen((prev) => !prev)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-surface-container-low border border-outline-variant/30 hover:bg-surface-container transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
              aria-expanded={orgMenuOpen}
            >
              <div className="flex items-center gap-2 overflow-hidden">
                <div className="w-5 h-5 rounded bg-primary-container text-on-primary flex items-center justify-center text-[11px] font-semibold shrink-0">
                  {activeOrgInitial}
                </div>
                <span className="text-[12px] font-medium text-on-surface truncate">
                  {activeOrgName}
                </span>
              </div>
              <ChevronsUpDown className="w-3.5 h-3.5 text-secondary shrink-0" />
            </button>

            {orgMenuOpen && (
              <div className="absolute left-2 right-2 top-[48px] bg-surface-container-lowest border border-outline-variant/40 rounded-lg shadow-lg py-1 z-50">
                {memberships.map((m) => (
                  <button
                    key={m.organization.id}
                    type="button"
                    onClick={() => {
                      switchOrganization(m.organization.id);
                      onSelectOrg(m.organization.id);
                      setOrgMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-2 flex items-center justify-between text-left hover:bg-surface-container-low transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-5 h-5 rounded bg-primary-fixed text-on-primary-fixed flex items-center justify-center text-[11px] font-semibold shrink-0">
                        {m.organization.name[0]?.toUpperCase() || 'O'}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-on-surface truncate">
                          {m.organization.name}
                        </div>
                        <div className="text-[10px] text-secondary truncate">
                          Role: {m.role}
                        </div>
                      </div>
                    </div>
                    {m.organization.id === selectedOrg?.id && (
                      <Check className="w-3.5 h-3.5 text-primary shrink-0" />
                    )}
                  </button>
                ))}

                <div className="border-t border-outline-variant/30 mt-1 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setOrgMenuOpen(false);
                      navigate('/onboarding/organization');
                    }}
                    className="w-full px-2.5 py-1.5 flex items-center gap-2 text-xs font-medium text-primary hover:bg-surface-container-low transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Organization</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Navigation Groups */}
          <nav className="flex-1 px-2 py-1 space-y-4 overflow-y-auto" aria-label="Primary Navigation">
            <div className="space-y-1">
              <p className="px-2.5 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Workspace
              </p>
              {workspaceItems.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-surface-container-low text-primary font-semibold'
                        : 'text-on-surface-variant font-medium hover:bg-surface-container-low hover:text-on-surface'
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <p className="px-2.5 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Management
              </p>
              {managementItems.map((item) => {
                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'bg-surface-container-low text-primary font-semibold'
                        : 'text-on-surface-variant font-medium hover:bg-surface-container-low hover:text-on-surface'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="shrink-0">{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </div>
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[11px] font-semibold tabular-nums">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1">
              <p className="px-2.5 text-[11px] font-semibold text-secondary uppercase tracking-wider">
                Settings
              </p>
              <button
                type="button"
                onClick={() => handleNavClick('organization-settings')}
                aria-current={activeView === 'organization-settings' ? 'page' : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                  activeView === 'organization-settings'
                    ? 'bg-surface-container-low text-primary font-semibold'
                    : 'text-on-surface-variant font-medium hover:bg-surface-container-low hover:text-on-surface'
                }`}
              >
                <Settings className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate">Organization Settings</span>
              </button>
            </div>
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="p-2.5 border-t border-outline-variant/30 shrink-0">
          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-surface-container-low/60">
            <span className="text-[11px] font-medium text-secondary">ProcureFlow Suite</span>
            <span className="text-[11px] font-mono text-outline">2024.11</span>
          </div>
        </div>
      </aside>
    </>
  );
};
