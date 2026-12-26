import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronRight,
  Search,
  Bell,
  Menu,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import { AppView } from '../types/procurement';
import { useAuth } from '../hooks/useAuth';
import { useOrganization } from '../hooks/useOrganization';

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  type: 'approval' | 'quotation' | 'compliance';
  targetView: AppView;
  targetId?: string;
  read: boolean;
}

interface HeaderProps {
  activeView: AppView;
  contextLabel?: string;
  onNavigate: (view: AppView, targetId?: string) => void;
  onOpenSearch: () => void;
  onOpenMobileMenu: () => void;
  notifications: NotificationItem[];
  onMarkAllRead: () => void;
}

const VIEW_BREADCRUMBS: Record<AppView, { group: string; groupView: AppView; label: string }> = {
  overview: { group: 'Workspace', groupView: 'overview', label: 'Overview' },
  'purchase-requests': { group: 'Workspace', groupView: 'overview', label: 'Purchase Requests' },
  rfqs: { group: 'Workspace', groupView: 'purchase-requests', label: 'RFQs' },
  suppliers: { group: 'Workspace', groupView: 'overview', label: 'Suppliers' },
  quotations: { group: 'Workspace', groupView: 'purchase-requests', label: 'Quotations' },
  'purchase-orders': { group: 'Workspace', groupView: 'overview', label: 'Purchase Orders' },
  approvals: { group: 'Management', groupView: 'approvals', label: 'Approvals' },
  analytics: { group: 'Management', groupView: 'overview', label: 'Analytics' },
  'procurement-intelligence': { group: 'Management', groupView: 'procurement-intelligence', label: 'Procurement Intelligence' },
  'organization-settings': { group: 'Settings', groupView: 'overview', label: 'Organization Settings' },
};

export const Header: React.FC<HeaderProps> = ({
  activeView,
  contextLabel,
  onNavigate,
  onOpenSearch,
  onOpenMobileMenu,
  notifications,
  onMarkAllRead,
}) => {
  const { user, signOut } = useAuth();
  const { currentRole, selectedOrg } = useOrganization();
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const crumb = VIEW_BREADCRUMBS[activeView];
  const unreadCount = notifications.filter((n) => !n.read).length;

  const displayName =
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'User';
  const displayEmail = user?.email || '';
  const roleLabel = currentRole
    ? currentRole.replace(/_/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase())
    : 'Team Member';

  const userInitials = displayName
    .split(' ')
    .map((w) => w[0]?.toUpperCase())
    .slice(0, 2)
    .join('') || 'U';

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="fixed top-0 left-0 lg:left-[230px] right-0 h-[60px] bg-surface-container-lowest/90 backdrop-blur-md border-b border-outline-variant/30 z-40 px-4 lg:px-6 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low"
        >
          <Menu className="w-5 h-5" />
        </button>

        <nav className="flex items-center gap-1.5 text-[13px] font-medium text-secondary min-w-0" aria-label="Breadcrumb">
          <button
            type="button"
            onClick={() => onNavigate(crumb.groupView)}
            className="hover:text-on-surface transition-colors whitespace-nowrap shrink-0"
          >
            {crumb.group}
          </button>
          <ChevronRight className="w-4 h-4 text-outline shrink-0" />
          <button
            type="button"
            onClick={() => onNavigate(activeView)}
            className={`whitespace-nowrap shrink-0 transition-colors ${
              contextLabel ? 'hover:text-on-surface text-secondary' : 'text-on-surface font-semibold'
            }`}
          >
            {crumb.label}
          </button>
          {contextLabel && (
            <>
              <ChevronRight className="w-4 h-4 text-outline shrink-0" />
              <span className="text-on-surface font-semibold truncate">{contextLabel}</span>
            </>
          )}
        </nav>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {/* Global Command Search Trigger */}
        <button
          type="button"
          onClick={onOpenSearch}
          className="hidden sm:flex items-center justify-between w-56 md:w-64 h-8 pl-2.5 pr-2 rounded-lg bg-surface-container-low text-[13px] text-outline border border-outline-variant/40 hover:border-primary-container/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
        >
          <span className="flex items-center gap-2 truncate">
            <Search className="w-4 h-4 text-outline shrink-0" />
            <span className="truncate">Search or jump to...</span>
          </span>
          <span className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-container-lowest border border-outline-variant/40 text-outline text-[10px] font-mono shrink-0">
            ⌘K
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search"
          className="sm:hidden p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low"
        >
          <Search className="w-5 h-5" />
        </button>

        <div className="h-4 w-px bg-outline-variant/40 hidden sm:block" />

        {/* Notifications Popover */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            aria-label="Notifications"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="relative p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-low rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-error border border-surface-container-lowest" />
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-surface-container-lowest border border-outline-variant/40 rounded-xl shadow-lg z-50 overflow-hidden">
              <div className="px-4 py-3 border-b border-outline-variant/30 flex items-center justify-between">
                <span className="text-[13px] font-semibold text-on-surface">
                  Action Queue ({unreadCount})
                </span>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="text-[12px] font-medium text-primary hover:underline cursor-pointer"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              <div className="divide-y divide-outline-variant/20 max-h-80 overflow-y-auto">
                {notifications.length === 0 ? (
                  <div className="p-6 text-center text-[13px] text-secondary">
                    No pending notifications.
                  </div>
                ) : (
                  notifications.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onNavigate(item.targetView, item.targetId);
                        setNotifOpen(false);
                      }}
                      className="w-full px-4 py-3 text-left flex items-start gap-3 hover:bg-surface-container-low/60 transition-colors"
                    >
                      <div className="mt-0.5 shrink-0">
                        {item.type === 'approval' && (
                          <CheckCircle2 className="w-4 h-4 text-primary" />
                        )}
                        {item.type === 'quotation' && (
                          <FileSpreadsheet className="w-4 h-4 text-secondary" />
                        )}
                        {item.type === 'compliance' && (
                          <AlertTriangle className="w-4 h-4 text-error" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-medium text-on-surface truncate">
                          {item.title}
                        </p>
                        <p className="text-[12px] text-secondary mt-0.5 line-clamp-2">
                          {item.detail}
                        </p>
                      </div>
                      {!item.read && (
                        <span className="w-2 h-2 rounded-full bg-primary-container mt-1.5 shrink-0" />
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* User Profile Popover */}
        <div className="relative pl-1" ref={profileRef}>
          <button
            type="button"
            onClick={() => setProfileOpen((prev) => !prev)}
            className="flex items-center gap-2.5 p-1 rounded-lg hover:bg-surface-container-low transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-primary text-on-primary flex items-center justify-center text-[12px] font-semibold shrink-0">
              {userInitials}
            </div>
            <div className="hidden md:flex flex-col text-left">
              <span className="text-[13px] font-semibold text-on-surface leading-tight whitespace-nowrap">
                {displayName}
              </span>
              <span className="text-[11px] text-secondary leading-tight whitespace-nowrap">
                {roleLabel}
              </span>
            </div>
          </button>

          {profileOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-surface-container-lowest border border-outline-variant/40 rounded-xl shadow-lg z-50 overflow-hidden py-1">
              <div className="px-4 py-3 border-b border-outline-variant/30">
                <p className="text-[13px] font-semibold text-on-surface truncate">{displayName}</p>
                <p className="text-[11px] text-secondary truncate">{displayEmail}</p>
                {selectedOrg && (
                  <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-container-low text-[10px] text-secondary font-medium">
                    <span>Org: {selectedOrg.name}</span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  signOut();
                }}
                className="w-full px-4 py-2.5 flex items-center gap-2 text-left text-xs font-medium text-error hover:bg-error-container/20 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
