import React, { useState, useMemo } from 'react';
import {
  Sparkles,
  Plus,
  Search,
  ChevronDown,
  SlidersHorizontal,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  X,
  Wand2,
  Copy,
  Trash2,
  Eye,
  Send,
  Building2,
} from 'lucide-react';
import {
  AppView,
  PurchaseCategory,
  PurchaseRequest,
  PurchaseRequestStatus,
} from '../types/procurement';
import { SupplierIntelligencePanel } from './SupplierIntelligencePanel';

interface PurchaseRequestsViewProps {
  requests: PurchaseRequest[];
  onNavigate: (view: AppView, targetId?: string) => void;
  onRefreshSuppliers?: () => Promise<void>;
  onAddRequest: (req: PurchaseRequest) => void;
  onUpdateRequest: (id: string, patch: Partial<PurchaseRequest>) => void;
  onDeleteRequest: (id: string) => void;
  onCreatePoFromPr: (pr: PurchaseRequest) => void;
  aiDrawerOpen: boolean;
  onSetAiDrawerOpen: (open: boolean) => void;
  newModalOpen: boolean;
  onSetNewModalOpen: (open: boolean) => void;
  onOpenCreateRfq?: (pr: PurchaseRequest) => void;
}

const CATEGORIES: PurchaseCategory[] = [
  'Hardware & Enclosures',
  'Electronics',
  'Fasteners & Hardware',
  'Raw Materials',
  'Tooling',
  'Packaging',
];

const STATUS_STYLE: Record<
  PurchaseRequestStatus,
  { bg: string; text: string; dot: string }
> = {
  'Pending Approval': {
    bg: 'bg-surface-container-high',
    text: 'text-on-surface',
    dot: 'bg-error',
  },
  Evaluation: {
    bg: 'bg-surface-container-high',
    text: 'text-primary',
    dot: 'bg-primary',
  },
  'RFQ in Progress': {
    bg: 'bg-secondary-container',
    text: 'text-on-secondary-container',
    dot: 'bg-secondary',
  },
  Approved: {
    bg: 'bg-surface-container',
    text: 'text-tertiary',
    dot: 'bg-tertiary',
  },
  Draft: {
    bg: 'bg-surface-container-low',
    text: 'text-secondary',
    dot: 'bg-outline',
  },
  'PO Created': {
    bg: 'bg-surface-container',
    text: 'text-tertiary',
    dot: 'bg-tertiary',
  },
  Submitted: {
    bg: 'bg-primary-fixed/60',
    text: 'text-on-primary-fixed',
    dot: 'bg-primary-container',
  },
  'Changes Requested': {
    bg: 'bg-secondary-container',
    text: 'text-on-secondary-fixed',
    dot: 'bg-outline',
  },
  Rejected: {
    bg: 'bg-error-container',
    text: 'text-on-error-container',
    dot: 'bg-error',
  },
};

export const DEFAULT_STATUS_STYLE: { bg: string; text: string; dot: string } = {
  bg: 'bg-surface-container-high',
  text: 'text-on-surface',
  dot: 'bg-outline',
};

export const getStatusStyle = (
  status?: string | null
): { bg: string; text: string; dot: string } => {
  if (!status) return DEFAULT_STATUS_STYLE;

  if (status in STATUS_STYLE) {
    return STATUS_STYLE[status as PurchaseRequestStatus];
  }

  const clean = status.trim().toLowerCase().replace(/[_-]+/g, ' ');
  for (const [key, val] of Object.entries(STATUS_STYLE)) {
    if (key.toLowerCase().replace(/[_-]+/g, ' ') === clean) {
      return val;
    }
  }

  return DEFAULT_STATUS_STYLE;
};

export const PurchaseRequestsView: React.FC<PurchaseRequestsViewProps> = ({
  requests,
  onNavigate,
  onRefreshSuppliers,
  onAddRequest,
  onUpdateRequest,
  onDeleteRequest,
  onCreatePoFromPr,
  aiDrawerOpen,
  onSetAiDrawerOpen,
  newModalOpen,
  onSetNewModalOpen,
  onOpenCreateRfq,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<string>('');
  const [maxBudgetFilter, setMaxBudgetFilter] = useState<string>('');
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 6;

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [rfqInspectPr, setRfqInspectPr] = useState<PurchaseRequest | null>(null);
  const [editingDraft, setEditingDraft] = useState<PurchaseRequest | null>(null);
  const [findSuppliersPr, setFindSuppliersPr] = useState<PurchaseRequest | null>(null);

  // New Request Form state
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<PurchaseCategory>('Hardware & Enclosures');
  const [formQuantity, setFormQuantity] = useState('100');
  const [formUnit, setFormUnit] = useState('units');
  const [formBudget, setFormBudget] = useState('15000');
  const [formDepartment, setFormDepartment] = useState('Industrial Design');
  const [formRequiredDate, setFormRequiredDate] = useState('Dec 12, 2024');
  const [formNotes, setFormNotes] = useState('');
  const [formSpecs, setFormSpecs] = useState<Array<{ id: string; key: string; value: string }>>([]);

  // AI Drawer state
  const [aiPrompt, setAiPrompt] = useState('');

  const departments = useMemo(
    () => Array.from(new Set(requests.map((r) => r.department))),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((pr) => {
      if (
        q &&
        !(pr.id || '').toLowerCase().includes(q) &&
        !(pr.title || '').toLowerCase().includes(q) &&
        !(pr.requester || '').toLowerCase().includes(q) &&
        !(pr.department || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (
        statusFilter &&
        (pr.status || '').toLowerCase() !== statusFilter.toLowerCase()
      ) {
        return false;
      }
      if (categoryFilter && pr.category !== categoryFilter) return false;
      if (departmentFilter && pr.department !== departmentFilter) return false;
      if (maxBudgetFilter && (pr.budget || 0) > Number(maxBudgetFilter)) return false;
      return true;
    });
  }, [requests, searchQuery, statusFilter, categoryFilter, departmentFilter, maxBudgetFilter]);

  const activeExtraFiltersCount =
    (departmentFilter ? 1 : 0) + (maxBudgetFilter ? 1 : 0);

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRequests = filteredRequests.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  const openCreateForm = (draft?: PurchaseRequest) => {
    if (draft) {
      setEditingDraft(draft);
      setFormTitle(draft.title);
      setFormCategory(draft.category);
      setFormQuantity(String(draft.quantity));
      setFormUnit(draft.unit);
      setFormBudget(String(draft.budget));
      setFormDepartment(draft.department);
      setFormRequiredDate(draft.requiredDate);
      setFormNotes(draft.notes || '');
      if (draft.specifications && Object.keys(draft.specifications).length > 0) {
        setFormSpecs(
          Object.entries(draft.specifications).map(([key, value], idx) => ({
            id: `spec-${idx}-${Date.now()}`,
            key,
            value: String(value),
          }))
        );
      } else {
        setFormSpecs([]);
      }
    } else {
      setEditingDraft(null);
      setFormTitle('');
      setFormCategory('Hardware & Enclosures');
      setFormQuantity('250');
      setFormUnit('units');
      setFormBudget('14500');
      setFormDepartment('Industrial Design');
      setFormRequiredDate('Dec 12, 2024');
      setFormNotes('');
      setFormSpecs([]);
    }
    onSetNewModalOpen(true);
  };

  const handleSaveRequest = (submitNow: boolean) => {
    if (!formTitle.trim()) return;

    const cleanedSpecs: Record<string, string> = {};
    formSpecs.forEach((s) => {
      const k = s.key.trim();
      const v = s.value.trim();
      if (k && v) {
        cleanedSpecs[k] = v;
      }
    });

    if (editingDraft) {
      onUpdateRequest(editingDraft.id, {
        title: formTitle.trim(),
        category: formCategory,
        quantity: Number(formQuantity) || 1,
        unit: formUnit.trim() || 'units',
        budget: Number(formBudget) || 0,
        department: formDepartment.trim() || 'Operations',
        requiredDate: formRequiredDate.trim() || 'Dec 15, 2024',
        notes: formNotes.trim(),
        specifications: cleanedSpecs,
        status: submitNow ? 'Submitted' : 'Draft',
      });
    } else {
      const nextNum = 100 + requests.length;
      const newPr: PurchaseRequest = {
        id: `PR-${nextNum}`,
        title: formTitle.trim(),
        quantity: Number(formQuantity) || 1,
        unit: formUnit.trim() || 'units',
        requester: 'Procurement Specialist',
        requesterRole: 'Requester',
        department: formDepartment.trim() || 'Operations',
        costCenter: 'Cost Center #101',
        category: formCategory,
        budget: Number(formBudget) || 0,
        requiredDate: formRequiredDate.trim() || 'In 14 Days',
        status: submitNow ? 'Submitted' : 'Draft',
        notes: formNotes.trim(),
        specifications: cleanedSpecs,
        createdAt: 'Just now',
      };
      onAddRequest(newPr);
      setCurrentPage(1);
    }
    onSetNewModalOpen(false);
    setEditingDraft(null);
  };

  const handleAiDraft = () => {
    const raw = aiPrompt.trim();
    if (!raw) return;

    const lower = raw.toLowerCase();
    let category: PurchaseCategory = 'Electronics';
    let department = 'Embedded Systems';
    let estimatedBudget = 16500;
    let quantity = 500;
    let unit = 'units';

    if (lower.includes('tooling') || lower.includes('die') || lower.includes('cnc')) {
      category = 'Tooling';
      department = 'Tooling Dep';
      estimatedBudget = 11400;
      quantity = 6;
      unit = 'sets';
    } else if (lower.includes('resin') || lower.includes('granules') || lower.includes('raw') || lower.includes('aluminum')) {
      category = 'Raw Materials';
      department = 'Material Ops';
      estimatedBudget = 24800;
      quantity = 350;
      unit = 'bags';
    } else if (lower.includes('fastener') || lower.includes('bolt') || lower.includes('screw')) {
      category = 'Fasteners & Hardware';
      department = 'Plant Assembly';
      estimatedBudget = 3800;
      quantity = 10000;
      unit = 'pcs';
    } else if (lower.includes('enclosure') || lower.includes('housing')) {
      category = 'Hardware & Enclosures';
      department = 'Industrial Design';
      estimatedBudget = 19200;
      quantity = 400;
      unit = 'units';
    }

    const qtyMatch = raw.match(/(\d[\d,]*)\s*(units|pcs|sets|bags|trays)/i);
    if (qtyMatch) {
      quantity = Number(qtyMatch[1].replace(/,/g, '')) || quantity;
      unit = qtyMatch[2].toLowerCase();
    }

    const shortTitle = raw.length > 62 ? `${raw.slice(0, 58).trim()}...` : raw;
    const nextNum = 100 + requests.length;

    onAddRequest({
      id: `PR-${nextNum}`,
      title: shortTitle,
      quantity,
      unit,
      requester: 'Procurement Specialist',
      requesterRole: 'Requester',
      department,
      costCenter: 'Cost Center #101',
      category,
      budget: estimatedBudget,
      requiredDate: 'In 14 Days',
      status: 'Draft',
      notes: raw,
      createdAt: 'Just now (AI Draft)',
    });

    setAiPrompt('');
    onSetAiDrawerOpen(false);
    setCurrentPage(1);
  };

  const getPrimaryAction = (pr: PurchaseRequest) => {
    const s = (pr.status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
    switch (s) {
      case 'pending approval':
      case 'pending':
        return {
          label: 'Review',
          tone: 'text-primary',
          onClick: () => onNavigate('approvals', pr.id),
        };
      case 'evaluation':
        return {
          label: 'Compare Quotes',
          tone: 'text-primary',
          onClick: () => onNavigate('quotations', pr.id),
        };
      case 'rfq in progress':
      case 'rfq':
        return {
          label: 'View RFQ',
          tone: 'text-primary',
          onClick: () => setRfqInspectPr(pr),
        };
      case 'approved':
        return {
          label: 'Create PO',
          tone: 'text-primary',
          onClick: () => onCreatePoFromPr(pr),
        };
      case 'draft':
        return {
          label: 'Continue',
          tone: 'text-on-surface',
          onClick: () => openCreateForm(pr),
        };
      case 'po created':
        return {
          label: 'View PO',
          tone: 'text-primary',
          onClick: () => onNavigate('purchase-orders', pr.poNumber),
        };
      default:
        return {
          label: 'Create RFQ',
          tone: 'text-primary',
          onClick: () =>
            onOpenCreateRfq
              ? onOpenCreateRfq(pr)
              : onUpdateRequest(pr.id, {
                  status: 'RFQ in Progress',
                }),
        };
    }
  };

  return (
    <div className="flex flex-col w-full space-y-6">
      {/* Header Module */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col">
          <h1 className="text-[24px] leading-8 font-semibold text-on-surface tracking-tight">
            Purchase Requests
          </h1>
          <p className="text-[14px] leading-5 text-secondary">
            Manage and track your purchasing requirements.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
          <button
            type="button"
            onClick={() => onSetAiDrawerOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-surface-container text-primary text-[13px] font-medium hover:bg-surface-container-high transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-container whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-[17px] h-[17px]" />
            <span>Describe requirement with AI</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateForm()}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary transition-colors shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-[17px] h-[17px]" />
            <span>New Request</span>
          </button>
        </div>
      </div>

      {/* Operational Toolbar */}
      <div className="flex flex-col gap-3 bg-surface-container-lowest p-2.5 rounded-xl shadow-sm">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
          <div className="flex flex-1 flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {/* Search Input */}
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-[17px] h-[17px] text-outline absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search by PR number, item, department..."
                className="w-full h-9 pl-9 pr-4 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-1 focus:ring-primary-container transition-all"
              />
            </div>

            {/* Status Filter */}
            <div className="relative">
              <select
                aria-label="Filter by Status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full sm:w-auto h-9 pl-3 pr-8 rounded-lg bg-surface-container-low text-[13px] font-medium text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container cursor-pointer appearance-none"
              >
                <option value="">All Statuses</option>
                <option value="Draft">Draft</option>
                <option value="Submitted">Submitted</option>
                <option value="RFQ in Progress">RFQ in Progress</option>
                <option value="Evaluation">Evaluation</option>
                <option value="Pending Approval">Pending Approval</option>
                <option value="Approved">Approved</option>
                <option value="PO Created">PO Created</option>
              </select>
              <ChevronDown className="w-4 h-4 text-outline absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Category Filter */}
            <div className="relative">
              <select
                aria-label="Filter by Category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full sm:w-auto h-9 pl-3 pr-8 rounded-lg bg-surface-container-low text-[13px] font-medium text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container cursor-pointer appearance-none"
              >
                <option value="">All Categories</option>
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <ChevronDown className="w-4 h-4 text-outline absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </div>

          {/* More Filters Toggle Button */}
          <div className="flex items-center justify-end gap-2">
            {(searchQuery || statusFilter || categoryFilter || departmentFilter || maxBudgetFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('');
                  setCategoryFilter('');
                  setDepartmentFilter('');
                  setMaxBudgetFilter('');
                  setCurrentPage(1);
                }}
                className="h-9 px-2.5 rounded-lg text-[12px] font-medium text-secondary hover:text-on-surface hover:bg-surface-container-low transition-colors whitespace-nowrap"
              >
                Clear all
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowMoreFilters((prev) => !prev)}
              className="flex items-center gap-2 h-9 px-3 rounded-lg bg-surface-container-low hover:bg-surface-container text-[13px] font-medium text-on-surface transition-colors whitespace-nowrap cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-secondary" />
              <span>Filters</span>
              {activeExtraFiltersCount > 0 && (
                <span className="flex items-center justify-center w-5 h-4 text-[11px] font-semibold rounded-full bg-secondary-container text-on-secondary-container tabular-nums">
                  {activeExtraFiltersCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {showMoreFilters && (
          <div className="pt-2.5 border-t border-surface-container-low grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider mb-1">
                Department
              </label>
              <select
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
              >
                <option value="">All Departments</option>
                {departments.map((dept) => (
                  <option key={dept} value={dept}>
                    {dept}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider mb-1">
                Max Budget Ceiling
              </label>
              <select
                value={maxBudgetFilter}
                onChange={(e) => {
                  setMaxBudgetFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
              >
                <option value="">Any Budget</option>
                <option value="10000">Up to $10,000</option>
                <option value="20000">Up to $20,000</option>
                <option value="35000">Up to $35,000</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Primary Requests Data Table */}
      <div className="w-full overflow-hidden rounded-xl bg-surface-container-lowest shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-surface-container-low text-[11px] text-secondary uppercase tracking-wider h-10 select-none">
                <th className="pl-4 pr-2 font-semibold" scope="col">
                  Request
                </th>
                <th className="px-2 font-semibold" scope="col">
                  Category
                </th>
                <th className="px-2 font-semibold text-right" scope="col">
                  Budget
                </th>
                <th className="px-2 font-semibold" scope="col">
                  Required Date
                </th>
                <th className="px-2 font-semibold" scope="col">
                  Status
                </th>
                <th className="pl-2 pr-4 font-semibold text-right" scope="col">
                  Action
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-low/60">
              {paginatedRequests.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-4 text-center">
                    <p className="text-[14px] font-medium text-on-surface">
                      No purchase requests match your filters
                    </p>
                    <p className="text-[13px] text-secondary mt-1">
                      Adjust your search criteria or create a new purchase request.
                    </p>
                    <button
                      type="button"
                      onClick={() => openCreateForm()}
                      className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary transition-colors"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Request</span>
                    </button>
                  </td>
                </tr>
              ) : (
                paginatedRequests.map((pr) => {
                  const statusCfg = getStatusStyle(pr.status);
                  const action = getPrimaryAction(pr);
                  return (
                    <tr
                      key={pr.id}
                      className="hover:bg-surface-container-low/50 transition-colors group"
                    >
                      <td className="py-3.5 pl-4 pr-2">
                        <div className="flex flex-col min-w-[240px]">
                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[12px] font-semibold font-mono ${
                                (pr.status || '').toLowerCase() === 'draft' ? 'text-secondary' : 'text-primary'
                              }`}
                            >
                              {pr.id}
                            </span>
                            <span className="text-secondary" aria-hidden="true">
                              •
                            </span>
                            <span className="text-[14px] font-medium text-on-surface truncate max-w-[300px]">
                              {pr.title}
                            </span>
                          </div>
                          <span className="text-[11px] text-secondary mt-0.5">
                            Requested by {pr.requester} ({pr.department})
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-2 text-[13px] text-on-surface-variant whitespace-nowrap">
                        {pr.category}
                      </td>
                      <td className="py-3.5 px-2 text-[13px] font-mono font-semibold text-on-surface text-right whitespace-nowrap tabular-nums">
                        ${(pr.budget || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                      </td>
                      <td className="py-3.5 px-2 text-[13px] text-secondary whitespace-nowrap">
                        {pr.requiredDate}
                      </td>
                      <td className="py-3.5 px-2 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[12px] font-medium ${statusCfg.bg} ${statusCfg.text}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${statusCfg.dot}`} />
                          {pr.status || 'Draft'}
                        </span>
                      </td>
                      <td className="py-3.5 pl-2 pr-4 text-right whitespace-nowrap relative">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={action.onClick}
                            className={`px-2.5 py-1 rounded bg-surface-container-low hover:bg-surface-container text-[12px] font-medium transition-colors whitespace-nowrap cursor-pointer ${action.tone}`}
                          >
                            {action.label}
                          </button>
                          <button
                            type="button"
                            aria-label="Row actions"
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === pr.id ? null : pr.id))
                            }
                            className="p-1 rounded text-secondary hover:text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-[17px] h-[17px]" />
                          </button>
                        </div>

                        {openMenuId === pr.id && (
                          <div className="absolute right-4 top-12 w-44 bg-surface-container-lowest border border-outline-variant/40 rounded-lg shadow-lg py-1 z-30 text-left">
                            <button
                              type="button"
                              onClick={() => {
                                setRfqInspectPr(pr);
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-[12px] text-on-surface hover:bg-surface-container-low flex items-center gap-2"
                            >
                              <Eye className="w-3.5 h-3.5 text-secondary" />
                              <span>Inspect Details</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const nextNum = 100 + requests.length;
                                onAddRequest({
                                  ...pr,
                                  id: `PR-${nextNum}`,
                                  status: 'Draft',
                                  createdAt: 'Just now',
                                  poNumber: undefined,
                                });
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-[12px] text-on-surface hover:bg-surface-container-low flex items-center gap-2"
                            >
                              <Copy className="w-3.5 h-3.5 text-secondary" />
                              <span>Duplicate as Draft</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteRequest(pr.id);
                                setOpenMenuId(null);
                              }}
                              className="w-full px-3 py-1.5 text-[12px] text-error hover:bg-error-container/30 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove Request</span>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Table Footer / Pagination */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 px-4 py-3 bg-surface-container-lowest border-t border-surface-container-low">
          <span className="text-[12px] text-secondary tabular-nums">
            Showing{' '}
            <span className="font-medium text-on-surface">
              {filteredRequests.length === 0
                ? '0'
                : `${(safePage - 1) * pageSize + 1}–${Math.min(
                    safePage * pageSize,
                    filteredRequests.length
                  )}`}
            </span>{' '}
            of <span className="font-medium text-on-surface">{filteredRequests.length}</span>{' '}
            requests
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="flex items-center gap-1 h-8 px-3 rounded-lg bg-surface-container-low text-[12px] font-medium text-on-surface hover:bg-surface-container disabled:text-outline disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="flex items-center gap-1 h-8 px-3 rounded-lg bg-surface-container-low text-[12px] font-medium text-on-surface hover:bg-surface-container disabled:text-outline disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* AI Requisition Assistant Slide-out Drawer */}
      {aiDrawerOpen && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="AI Requisition Assistant">
          <div
            className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-xs"
            onClick={() => onSetAiDrawerOpen(false)}
          />
          <div className="absolute right-0 top-0 bottom-0 w-full max-w-md bg-surface-container-lowest shadow-xl flex flex-col">
            <div className="flex items-center justify-between p-4 bg-surface-container-low">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-primary" />
                <h2 className="text-[15px] font-semibold text-on-surface">
                  AI Requisition Assistant
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close drawer"
                onClick={() => onSetAiDrawerOpen(false)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 p-4 space-y-4 overflow-y-auto">
              <div className="p-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface-variant leading-relaxed">
                Paste notes, an email thread, or raw specs. ProcureFlow AI will automatically
                extract items, estimate budgets, and categorize suppliers.
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="ai-prompt-input"
                  className="text-[12px] font-medium text-on-surface block"
                >
                  Requirement Description
                </label>
                <textarea
                  id="ai-prompt-input"
                  rows={6}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="e.g. We urgently need 500 units of IP67 sealed connectors for the battery harness assembly line by next Friday..."
                  className="w-full p-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:ring-1 focus:ring-primary-container transition-all resize-none"
                />
              </div>

              <div className="space-y-2">
                <span className="text-[11px] font-semibold text-secondary uppercase tracking-wider block">
                  Suggested Prompts
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setAiPrompt(
                        'Urgent tooling replacement: 6 sets of hardened D2 precision stamping dies for Line 4 housing press, needed by Nov 29.'
                      )
                    }
                    className="px-2.5 py-1 rounded-full bg-surface-container text-[11px] font-medium text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                  >
                    + Urgent tooling replacement
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setAiPrompt(
                        'Recurring raw material order: 350 bags of Grade A Polypropylene resin granules for Q4 molding schedule.'
                      )
                    }
                    className="px-2.5 py-1 rounded-full bg-surface-container text-[11px] font-medium text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
                  >
                    + Recurring raw material order
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => onSetAiDrawerOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!aiPrompt.trim()}
                onClick={handleAiDraft}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-sm cursor-pointer"
              >
                <Wand2 className="w-4 h-4" />
                <span>Draft Request</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New / Edit Purchase Request Modal */}
      {newModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={editingDraft ? 'Edit Purchase Request' : 'New Purchase Request'}
        >
          <div className="w-full max-w-lg bg-surface-container-lowest rounded-xl shadow-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between shrink-0">
              <h2 className="text-[16px] font-semibold text-on-surface">
                {editingDraft ? `Edit Draft ${editingDraft.id}` : 'New Purchase Request'}
              </h2>
              <button
                type="button"
                onClick={() => {
                  onSetNewModalOpen(false);
                  setEditingDraft(null);
                }}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  Item / Requirement Title
                </label>
                <input
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="e.g. IP67 Sealed Battery Connectors"
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Category
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as PurchaseCategory)}
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Department
                  </label>
                  <input
                    type="text"
                    value={formDepartment}
                    onChange={(e) => setFormDepartment(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={formQuantity}
                    onChange={(e) => setFormQuantity(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] font-mono text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    value={formUnit}
                    onChange={(e) => setFormUnit(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-on-surface mb-1">
                    Budget (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={formBudget}
                    onChange={(e) => setFormBudget(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] font-mono text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  Required Delivery Date
                </label>
                <input
                  type="text"
                  value={formRequiredDate}
                  onChange={(e) => setFormRequiredDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-surface-container-low text-[13px] text-on-surface focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-on-surface mb-1">
                  Engineering / Quality Notes
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Optional tolerance specs, compliance requirements..."
                  className="w-full p-2.5 rounded-lg bg-surface-container-low text-[13px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary-container resize-none"
                />
              </div>

              {/* Technical Specifications (Optional) */}
              <div className="pt-3 border-t border-outline-variant/30">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <label className="block text-[12px] font-semibold text-on-surface">
                      Technical Specifications (Optional)
                    </label>
                    <p className="text-[11px] text-secondary">
                      Specify exact requirements (e.g. Grade: SS 304, Thickness: 2 mm) for automated quotation matching.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFormSpecs((prev) => [
                        ...prev,
                        { id: `spec-${Date.now()}-${prev.length}`, key: '', value: '' },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary-container px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Row</span>
                  </button>
                </div>

                {formSpecs.length === 0 ? (
                  <p className="text-[11px] text-outline italic py-1">
                    No technical specifications added yet. Click &quot;Add Row&quot; to specify grade, material, dimensions, finish, etc.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {formSpecs.map((spec, index) => (
                      <div key={spec.id} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={spec.key}
                          placeholder="Attribute (e.g. Grade)"
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormSpecs((prev) =>
                              prev.map((s) => (s.id === spec.id ? { ...s, key: val } : s))
                            );
                          }}
                          className="flex-1 h-8 px-2.5 rounded bg-surface-container-low text-[12px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary-container"
                        />
                        <input
                          type="text"
                          value={spec.value}
                          placeholder="Value (e.g. SS 304)"
                          onChange={(e) => {
                            const val = e.target.value;
                            setFormSpecs((prev) =>
                              prev.map((s) => (s.id === spec.id ? { ...s, value: val } : s))
                            );
                          }}
                          className="flex-1 h-8 px-2.5 rounded bg-surface-container-low text-[12px] text-on-surface placeholder:text-outline focus:outline-none focus:ring-1 focus:ring-primary-container"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFormSpecs((prev) => prev.filter((s) => s.id !== spec.id))
                          }
                          aria-label={`Remove specification ${index + 1}`}
                          className="p-1 rounded text-secondary hover:text-error hover:bg-surface-container transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => handleSaveRequest(false)}
                disabled={!formTitle.trim()}
                className="px-3.5 py-1.5 rounded-lg bg-surface-container text-[13px] font-medium text-on-surface hover:bg-surface-container-high disabled:opacity-50 cursor-pointer"
              >
                Save as Draft
              </button>
              <button
                type="button"
                onClick={() => handleSaveRequest(true)}
                disabled={!formTitle.trim()}
                className="px-4 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary disabled:opacity-50 cursor-pointer"
              >
                Submit Request
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Inspect PR / RFQ Modal */}
      {rfqInspectPr && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-inverse-surface/40 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Purchase Request Details"
        >
          <div className="w-full max-w-lg bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 bg-surface-container-low flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono font-semibold text-primary">
                  {rfqInspectPr.id}
                </span>
                <h2 className="text-[16px] font-semibold text-on-surface">
                  {rfqInspectPr.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setRfqInspectPr(null)}
                className="p-1 rounded-lg text-secondary hover:text-on-surface hover:bg-surface-container"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3 text-[13px]">
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] text-secondary block">Requester</span>
                  <span className="font-medium text-on-surface">
                    {rfqInspectPr.requester} ({rfqInspectPr.department})
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] text-secondary block">Authorized Budget</span>
                  <span className="font-semibold font-mono text-on-surface tabular-nums">
                    ${(rfqInspectPr.budget || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] text-secondary block">Batch Quantity</span>
                  <span className="font-medium text-on-surface tabular-nums">
                    {(rfqInspectPr.quantity || 0).toLocaleString()} {rfqInspectPr.unit || 'units'}
                  </span>
                </div>
                <div className="p-3 rounded-lg bg-surface-container-low">
                  <span className="text-[11px] text-secondary block">Required By</span>
                  <span className="font-medium text-on-surface">{rfqInspectPr.requiredDate}</span>
                </div>
              </div>

              {rfqInspectPr.status === 'RFQ in Progress' && (
                <div className="p-4 rounded-xl bg-surface-container-low space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-on-surface flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-primary" />
                      Active RFQ Bids (2 of 4 Received)
                    </span>
                    <span className="text-[11px] font-medium text-secondary">Closes in 2 days</span>
                  </div>
                  <div className="space-y-1.5 text-[12px]">
                    <div className="flex items-center justify-between bg-surface-container-lowest p-2 rounded-lg">
                      <span className="font-medium text-on-surface">Global Fasteners Corp</span>
                      <span className="font-mono text-tertiary font-semibold">$2,940.00 · Submitted</span>
                    </div>
                    <div className="flex items-center justify-between bg-surface-container-lowest p-2 rounded-lg">
                      <span className="font-medium text-on-surface">Precision Dynamics Ltd</span>
                      <span className="font-mono text-on-surface font-semibold">$3,180.00 · Submitted</span>
                    </div>
                  </div>
                </div>
              )}

              {rfqInspectPr.specifications && Object.keys(rfqInspectPr.specifications).length > 0 && (
                <div className="text-[13px] bg-surface-container-low/60 p-3 rounded-lg space-y-1.5">
                  <span className="text-[11px] font-semibold text-secondary uppercase block">
                    Technical Specifications
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(rfqInspectPr.specifications).map(([k, v]) => (
                      <span
                        key={k}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-container-high text-xs text-on-surface"
                      >
                        <span className="font-semibold">{k}:</span>
                        <span className="text-secondary">{String(v)}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {rfqInspectPr.notes && (
                <div className="text-[13px] text-on-surface-variant bg-surface-container-low/60 p-3 rounded-lg">
                  <span className="text-[11px] font-semibold text-secondary uppercase block mb-1">
                    Notes
                  </span>
                  {rfqInspectPr.notes}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-surface-container-low flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setRfqInspectPr(null);
                  setFindSuppliersPr(rfqInspectPr);
                }}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 text-[13px] font-medium hover:bg-blue-100 cursor-pointer border border-blue-200"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Find Suppliers</span>
              </button>
              {rfqInspectPr.status === 'RFQ in Progress' && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateRequest(rfqInspectPr.id, { status: 'Evaluation' });
                    setRfqInspectPr(null);
                    onNavigate('quotations', rfqInspectPr.id);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary-container text-on-primary text-[13px] font-medium hover:bg-primary cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Move to Quote Comparison</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setRfqInspectPr(null)}
                className="px-4 py-1.5 rounded-lg bg-surface-container text-on-surface text-[13px] font-medium hover:bg-surface-container-high cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supplier Intelligence Panel */}
      {findSuppliersPr && (
        <SupplierIntelligencePanel
          purchaseRequest={findSuppliersPr}
          onImported={async (_supplierId) => {
            if (onRefreshSuppliers) {
              await onRefreshSuppliers();
            }
          }}
          onViewSupplier={(supplierId) => {
            setFindSuppliersPr(null);
            onNavigate('suppliers', supplierId);
          }}
          onClose={() => setFindSuppliersPr(null)}
        />
      )}
    </div>
  );
};
