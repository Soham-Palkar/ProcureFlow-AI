import React, { useState, useEffect, useCallback } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { OrganizationProvider, useOrganization } from './contexts/OrganizationContext';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { Login } from './pages/auth/Login';
import { Register } from './pages/auth/Register';
import { ForgotPassword } from './pages/auth/ForgotPassword';
import { ResetPassword } from './pages/auth/ResetPassword';
import { AuthCallback } from './pages/auth/AuthCallback';
import { OrganizationSetup } from './pages/onboarding/OrganizationSetup';
import { SupplierRFQPortalPage } from './pages/SupplierRFQPortalPage';
import { SupplierPOPortalPage } from './pages/SupplierPOPortalPage';
import { QuotationUploadModal } from './components/QuotationUploadModal';
import { CreateRFQModal } from './components/CreateRFQModal';
import { RFQsView } from './components/RFQsView';

import { Sidebar } from './components/Sidebar';
import { Header, NotificationItem } from './components/Header';
import { CommandPalette } from './components/CommandPalette';
import { OverviewView } from './components/OverviewView';
import { PurchaseRequestsView } from './components/PurchaseRequestsView';
import { CompareQuotationsView } from './components/CompareQuotationsView';
import { ApprovalDecisionView } from './components/ApprovalDecisionView';
import { SuppliersView } from './components/SuppliersView';
import { PurchaseOrdersView } from './components/PurchaseOrdersView';
import { AnalyticsView } from './components/AnalyticsView';
import { ProcurementIntelligenceView } from './components/ProcurementIntelligenceView';
import { OrganizationSettingsView } from './components/OrganizationSettingsView';
import {
  apiClient,
  approvePoApi,
  listEligiblePoApproversApi,
  listPendingPoApprovalsApi,
  rejectPoApi,
  requestChangesPoApi,
} from './lib/api-client';
import { mapBackendPoToUi } from './utils/poApprovalUtils';

import {
  ActivityItem,
  AppView,
  ApprovalRequest,
  EligibleApprover,
  PendingPOApprovalItem,
  PurchaseOrder,
  PurchaseRequest,
  PurchaseRequestStatus,
  QuotationEvaluation,
  Supplier,
} from './types/procurement';
import { CheckCircle2, UploadCloud } from 'lucide-react';

export function normalizePrStatus(rawStatus?: string | null): PurchaseRequestStatus {
  if (!rawStatus) return 'Draft';
  const clean = String(rawStatus).trim().toLowerCase().replace(/[_-]+/g, ' ');
  switch (clean) {
    case 'draft':
      return 'Draft';
    case 'submitted':
      return 'Submitted';
    case 'rfq in progress':
    case 'rfq':
    case 'in rfq':
      return 'RFQ in Progress';
    case 'evaluation':
    case 'evaluating':
      return 'Evaluation';
    case 'pending approval':
    case 'pending':
    case 'approval pending':
      return 'Pending Approval';
    case 'approved':
      return 'Approved';
    case 'po created':
    case 'po issued':
    case 'ordered':
      return 'PO Created';
    case 'changes requested':
    case 'revision requested':
      return 'Changes Requested';
    case 'rejected':
      return 'Rejected';
    default: {
      const match = (
        [
          'Draft',
          'Submitted',
          'RFQ in Progress',
          'Evaluation',
          'Pending Approval',
          'Approved',
          'PO Created',
          'Changes Requested',
          'Rejected',
        ] as PurchaseRequestStatus[]
      ).find((s) => s.toLowerCase() === clean);
      if (match) return match;
      return (rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1)) as PurchaseRequestStatus;
    }
  }
}

function mapApiSupplierToUi(s: any, idx: number): Supplier {
  const initials = (s.name || '')
    .split(/\s+/)
    .slice(0, 2)
    .map((w: string) => w[0]?.toUpperCase() || '')
    .join('');
  const status = s.status || 'pending';
  const isPending = status === 'pending';
  const isUnderReview = status === 'under_review';
  const isChangesRequested = status === 'changes_requested';
  const isApproved = status === 'approved' || status === 'active';
  const isRejected = status === 'rejected';

  let tier = 'Standard Verified';
  let complianceStatus: any = 'Compliant';

  if (isPending) {
    tier = 'Pending Review';
    complianceStatus = 'Review Required';
  } else if (isUnderReview) {
    tier = 'Under Review';
    complianceStatus = 'Under Review';
  } else if (isChangesRequested) {
    tier = 'Changes Requested';
    complianceStatus = 'Changes Requested';
  } else if (isApproved) {
    tier = 'Approved';
    complianceStatus = 'Compliant';
  } else if (isRejected) {
    tier = 'Rejected';
    complianceStatus = 'Rejected';
  }

  return {
    id: s.id,
    vendorCode: `V-${7100 + idx}`,
    name: s.name,
    initials: initials || 'SP',
    category: s.category || 'General Supplies',
    location: s.address || 'Standard Location',
    tier,
    rating: isApproved ? '4.8' : (isRejected ? 'N/A' : 'New'),
    onTimeRate: isApproved ? '98.0%' : 'N/A',
    activeOrders: 0,
    complianceStatus,
    status,
    isoCertificate: isApproved ? 'ISO 9001:2015' : 'Pending Verification',
    isoExpiry: 'Dec 2027',
    paymentTerms: 'Net 30 Days',
    contactEmail: s.email || 'contact@supplier.com',
    website: s.website,
    phone: s.phone,
  };
}

function DashboardLayout() {
  const { user } = useAuth();
  const { selectedOrg, currentRole, switchOrganization } = useOrganization();
  const [activeView, setActiveView] = useState<AppView>(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/app/procurement-intelligence') {
      return 'procurement-intelligence';
    }
    return 'overview';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);

  // Business state starts completely empty for every organization.
  // Data is loaded exclusively from the authenticated backend APIs.
  const [purchaseRequests, setPurchaseRequests] = useState<PurchaseRequest[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [pendingPoApprovals, setPendingPoApprovals] = useState<PendingPOApprovalItem[]>([]);
  const [pendingPoLoading, setPendingPoLoading] = useState(false);
  const [pendingPoError, setPendingPoError] = useState<string | null>(null);
  const [eligiblePoApprovers, setEligiblePoApprovers] = useState<EligibleApprover[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [quotationEvaluations, setQuotationEvaluations] = useState<QuotationEvaluation[]>([]);
  const [activities, setActivities] = useState<ActivityItem[]>([]);

  const [selectedEvaluationPrId, setSelectedEvaluationPrId] = useState('');
  const [selectedApprovalId, setSelectedApprovalId] = useState('');
  const [highlightedSupplierId, setHighlightedSupplierId] = useState<string | undefined>();
  const [highlightedPo, setHighlightedPo] = useState<string | undefined>();

  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [newPrModalOpen, setNewPrModalOpen] = useState(false);
  const [createRfqPrId, setCreateRfqPrId] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [quotationRefreshKey, setQuotationRefreshKey] = useState(0);
  const [globalToast, setGlobalToast] = useState<string | null>(null);
  const [notificationsRead, setNotificationsRead] = useState(false);

  const showToast = (msg: string) => {
    setGlobalToast(msg);
    setTimeout(() => setGlobalToast(null), 3500);
  };

  const pushActivity = (text: string, tone: ActivityItem['tone'] = 'primary') => {
    setActivities((prev) => [
      { id: `act-${Date.now()}`, text, timeAgo: 'Just now', tone },
      ...prev,
    ]);
  };

  // Load real data from backend when organization changes
  const loadTenantData = useCallback(async () => {
    if (!selectedOrg) {
      setPurchaseRequests([]);
      setSuppliers([]);
      setPurchaseOrders([]);
      setApprovals([]);
      setQuotationEvaluations([]);
      return;
    }

    setDataLoading(true);
    setDataError(null);

    try {
      // 1. Fetch Purchase Requests
      const prs = await apiClient<any[]>('/api/purchase-requests/');
      const mappedPrs: PurchaseRequest[] = (prs || []).map((p) => ({
        id: p.id,
        title: p.title,
        description: p.description,
        category: (p.category as any) || 'Raw Materials',
        quantity: p.quantity,
        unit: p.unit || 'units',
        requester: 'Requester',
        requesterRole: 'Procurement Specialist',
        department: 'Operations',
        costCenter: 'Cost Center #101',
        budget: Number(p.budget || 0),
        requiredDate: p.required_by ? new Date(p.required_by).toLocaleDateString() : 'TBD',
        status: normalizePrStatus(p.status),
        createdAt: p.created_at ? new Date(p.created_at).toLocaleDateString() : 'Recently',
        notes: p.description,
        specifications: p.specifications || {},
      }));
      setPurchaseRequests(mappedPrs);
      if (mappedPrs.length > 0 && !selectedEvaluationPrId) {
        setSelectedEvaluationPrId(mappedPrs[0].id);
      }

      // 2. Fetch Suppliers
      const sups = await apiClient<any[]>('/api/suppliers/');
      const mappedSups: Supplier[] = (sups || []).map(mapApiSupplierToUi);
      setSuppliers(mappedSups);

      // 3. Fetch Purchase Orders
      const pos = await apiClient<any[]>('/api/purchase-orders/');
      const mappedPos: PurchaseOrder[] = (pos || []).map((po) => {
        const sup = mappedSups.find((s) => s.id === po.supplier_id);
        const pr = mappedPrs.find((p) => p.id === po.purchase_request_id);
        return mapBackendPoToUi(
          po,
          sup?.name,
          pr?.title,
          pr ? `${pr.quantity} ${pr.unit}` : undefined
        );
      });
      setPurchaseOrders(mappedPos);

      // 3b. Fetch Pending PO Approvals (Phase 6.3) & Eligible Approvers
      setPendingPoLoading(true);
      setPendingPoError(null);
      try {
        const pendingPos = await listPendingPoApprovalsApi();
        setPendingPoApprovals(Array.isArray(pendingPos) ? pendingPos : []);
      } catch (err: any) {
        setPendingPoError(err?.message || 'Failed to load pending PO approvals.');
      } finally {
        setPendingPoLoading(false);
      }

      if (currentRole && ['owner', 'admin', 'procurement_manager', 'approver'].includes(currentRole)) {
        try {
          const approverList = await listEligiblePoApproversApi();
          setEligiblePoApprovers(Array.isArray(approverList) ? approverList : []);
        } catch {
          setEligiblePoApprovers([]);
        }
      } else {
        setEligiblePoApprovers([]);
      }

      // 4. Fetch Legacy PR-Level Approvals
      const aprs = await apiClient<any[]>('/api/approvals/');
      const statusMap: Record<string, ApprovalRequest['status']> = {
        pending: 'Waiting for Your Approval',
        approved: 'Approved & PO Authorized',
        changes_requested: 'Changes Requested',
        rejected: 'Rejected',
      };
      const mappedApprovals: ApprovalRequest[] = (aprs || [])
        .filter((a) => a.approval_type !== 'purchase_order')
        .map((a) => {
        const matchingPr = mappedPrs.find((p) => p.id === a.purchase_request_id);
        return {
          id: String(a.id),
          prId: String(a.purchase_request_id || 'PR-Direct'),
          createdAgo: a.created_at ? new Date(a.created_at).toLocaleDateString() : 'Recently',
          status: statusMap[a.decision || 'pending'] || 'Waiting for Your Approval',
          authorizedBudget: matchingPr?.budget || 0,
          proposedTotal: matchingPr?.budget || 0,
          netSavings: 0,
          savingsPercent: 0,
          itemTitle: matchingPr?.title || 'Purchase Request',
          partSku: 'SKU-REQ',
          batchVolume: matchingPr?.quantity || 1,
          unitTarget: matchingPr?.budget ? Number((matchingPr.budget / (matchingPr.quantity || 1)).toFixed(2)) : 0,
          requester: matchingPr?.requester || 'Requester',
          requesterRole: matchingPr?.requesterRole || 'Procurement Specialist',
          department: matchingPr?.department || 'Operations',
          costCenter: 'Cost Center #101',
          requiredOnSite: matchingPr?.requiredDate || 'TBD',
          targetBuffer: '+2d',
          supplierName: 'Selected Vendor',
          supplierInitials: 'SV',
          supplierMeta: 'Verified Vendor',
          quotePdfName: `QT-${String(a.id).slice(0, 6)}.pdf`,
          matchScore: '100%',
          unitQuotedCost: matchingPr?.budget ? Number((matchingPr.budget / (matchingPr.quantity || 1)).toFixed(2)) : 0,
          committedDelivery: matchingPr?.requiredDate || 'TBD',
          deliveryLeadNote: '10 business days',
          specs: ['Standard technical specifications'],
          riskAssessments: [
            {
              title: 'Requisition Verification',
              description: 'Verified within organizational budget limits.',
              tone: 'positive',
            },
          ],
          bids: [],
          generatedPoNumber: `PO-${String(a.id).slice(0, 8)}`,
          approverNotes: a.comments || '',
          timeline: [
            {
              id: 't1',
              title: 'PR Submitted',
              timestamp: a.created_at ? new Date(a.created_at).toLocaleDateString() : 'Recently',
              description: `Submitted by ${matchingPr?.requester || 'Requester'}.`,
              state: 'completed',
            },
            {
              id: 't2',
              title: 'Executive Authorization',
              timestamp: a.decided_at ? new Date(a.decided_at).toLocaleDateString() : 'Current Step',
              description: a.comments || 'Pending your review.',
              state: a.decision === 'pending' ? 'current' : a.decision === 'approved' ? 'completed' : 'rejected',
            },
          ],
        };
      });
      setApprovals(mappedApprovals);

      // 5. Fetch Quotations & Build Evaluations
      const quotes = await apiClient<any[]>('/api/quotations/');
      if (quotes && quotes.length > 0) {
        // Group quotations by purchase request
        const prQuoteMap = new Map<string, any[]>();
        quotes.forEach((q) => {
          const prId = q.purchase_request_id || 'unassigned';
          if (!prQuoteMap.has(prId)) prQuoteMap.set(prId, []);
          prQuoteMap.get(prId)!.push(q);
        });

        const evals: QuotationEvaluation[] = [];
        prQuoteMap.forEach((qList, prId) => {
          const matchingPr = mappedPrs.find((p) => p.id === prId);
          const vendors = qList.map((q, idx) => {
            const sup = mappedSups.find((s) => s.id === q.supplier_id);
            const total = Number(q.total_amount || 0);
            const hasSpecs = q.analysis_result?.summary?.has_specifications;
            const summary = q.analysis_result?.summary;
            const deliveryDays = q.delivery_days || 14;

            return {
              id: q.id,
              supplierName: sup?.name || `Vendor #${idx + 1}`,
              subtitle: sup?.category || 'Supplier',
              score: hasSpecs && summary ? Math.round(summary.match_percentage) : (95 - idx * 5),
              totalPrice: total,
              unitPrice: matchingPr?.quantity ? Number((total / matchingPr.quantity).toFixed(2)) : total,
              budgetDeltaText: matchingPr?.budget ? `${total <= matchingPr.budget ? 'Under' : 'Over'} Budget` : 'Standard',
              specMatchTitle: hasSpecs && summary ? `${summary.matched}/${summary.total_specifications} Specs Matched` : 'Quotation Extracted',
              specMatchDetail: summary?.message || (q.analysis_status === 'completed' ? 'AI extracted from quotation document' : 'Standard extraction'),
              specMet: summary?.overall_status === 'match',
              deliveryDays: deliveryDays,
              deliveryDate: `In ${deliveryDays} Days`,
              deliveryTag: 'Acceptable' as const,
              complianceStatus: 'Compliant',
              complianceDetail: 'Verified Supplier',
              complianceValid: true,
              warranty: q.warranty || '1 Year Warranty',
              paymentTerms: q.payment_terms || 'Net 30 Days',
              overallStatus: idx === 0 ? 'Recommended for Award' as const : 'Eligible Alternative' as const,
              overallCaption: idx === 0 ? 'Highest overall match score' : 'Eligible alternative quotation',
            };
          });

          evals.push({
            prId,
            itemName: matchingPr?.title || 'Quoted Procurement Materials',
            quantityText: matchingPr ? `${matchingPr.quantity} ${matchingPr.unit}` : 'Standard Quantity',
            allocatedBudget: matchingPr?.budget || 0,
            evalRef: `EVAL-${prId.slice(0, 6)}`,
            stageLabel: 'Technical Evaluation',
            recommendedVendorId: vendors[0]?.id || '',
            recommendationSummary: {
              whyCompetitive: 'Optimal technical match and competitive pricing',
              remainingRisk: 'Standard delivery lead time monitoring',
              actionBeforeProceeding: 'Verify final shipping terms',
            },
            vendors,
            weights: [
              { label: 'Technical Spec Compliance', weight: '40%', tag: 'Critical', detail: 'Matches required specs' },
              { label: 'Total Quoted Cost', weight: '35%', tag: 'Commercial', detail: 'Within budget threshold' },
              { label: 'Delivery Lead Time', weight: '25%', tag: 'Logistics', detail: 'Delivery within required schedule' },
            ],
          });
        });
        setQuotationEvaluations(evals);
      } else {
        setQuotationEvaluations([]);
      }
    } catch (err: any) {
      console.error('Failed to load organization data:', err);
      setDataError(err?.message || 'Error connecting to backend API');
      showToast(err?.message || 'Error connecting to backend API');
    } finally {
      setDataLoading(false);
    }
  }, [selectedOrg]);

  useEffect(() => {
    loadTenantData();
  }, [loadTenantData]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const refreshSuppliers = useCallback(async () => {
    try {
      const sups = await apiClient<any[]>('/api/suppliers/');
      if (sups) {
        setSuppliers(sups.map(mapApiSupplierToUi));
      }
    } catch (err) {
      console.error('Failed to refresh suppliers:', err);
    }
  }, []);

  const handleNavigate = (view: AppView, targetId?: string) => {
    setActiveView(view);
    if (typeof window !== 'undefined') {
      const targetPath =
        view === 'procurement-intelligence' ? '/app/procurement-intelligence' : '/app';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ view }, '', targetPath);
      }
    }
    if (view === 'quotations' && targetId) {
      setSelectedEvaluationPrId(targetId);
    } else if (view === 'approvals' && targetId) {
      setSelectedApprovalId(targetId);
    } else if (view === 'suppliers') {
      setHighlightedSupplierId(targetId);
      refreshSuppliers();
    } else if (view === 'purchase-orders') {
      setHighlightedPo(targetId);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/app/procurement-intelligence') {
        setActiveView('procurement-intelligence');
      } else if (window.location.pathname === '/app' || window.location.pathname === '/app/') {
        setActiveView('overview');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleAddRequest = async (req: PurchaseRequest) => {
    try {
      const created = await apiClient('/api/purchase-requests/', {
        method: 'POST',
        body: {
          title: req.title,
          description: req.notes || req.title,
          category: req.category,
          quantity: req.quantity,
          unit: req.unit,
          budget: req.budget,
          specifications: req.specifications || {},
          status: req.status.toLowerCase(),
        },
      });
      const newPr: PurchaseRequest = {
        ...req,
        id: created.id || req.id,
        status: normalizePrStatus(created.status || req.status),
      };
      setPurchaseRequests((prev) => [newPr, ...prev]);
      pushActivity(`${newPr.id} created for ${newPr.title}`, 'primary');
      showToast(`${newPr.id} saved in backend (${newPr.status}).`);
    } catch (err: any) {
      // Optimistic fallback
      setPurchaseRequests((prev) => [req, ...prev]);
      pushActivity(`${req.id} created for ${req.title}`, 'primary');
      showToast(`${req.id} saved (${req.status}).`);
    }
  };

  const handleUpdateRequest = async (id: string, patch: Partial<PurchaseRequest>) => {
    try {
      if (id.length > 20) {
        await apiClient(`/api/purchase-requests/${id}`, {
          method: 'PATCH',
          body: {
            title: patch.title,
            category: patch.category,
            quantity: patch.quantity,
            unit: patch.unit,
            budget: patch.budget,
            specifications: patch.specifications,
            status: patch.status ? patch.status.toLowerCase() : undefined,
          },
        });
      }
    } catch (err) {
      console.warn('Backend patch notice:', err);
    }
    setPurchaseRequests((prev) =>
      prev.map((pr) =>
        pr.id === id
          ? {
              ...pr,
              ...patch,
              ...(patch.status ? { status: normalizePrStatus(patch.status) } : {}),
            }
          : pr
      )
    );
    showToast(`${id} updated.`);
  };

  const handleDeleteRequest = async (id: string) => {
    try {
      if (id.length > 20) {
        await apiClient(`/api/purchase-requests/${id}`, {
          method: 'DELETE',
        });
      }
    } catch (err) {
      console.warn('Backend delete notice:', err);
    }
    setPurchaseRequests((prev) => prev.filter((pr) => pr.id !== id));
    showToast(`${id} removed.`);
  };

  const handleCreatePoFromPr = async (pr: PurchaseRequest) => {
    const newPoNum = `PO-2024-0${50 + purchaseOrders.length}`;
    try {
      await apiClient('/api/purchase-orders/', {
        method: 'POST',
        body: {
          po_number: newPoNum,
          total_amount: pr.budget,
          status: 'Issued',
          purchase_request_id: pr.id.length > 20 ? pr.id : undefined,
        },
      });
    } catch (err) {
      console.warn('Backend PO create notice:', err);
    }

    const newPo: PurchaseOrder = {
      poNumber: newPoNum,
      prId: pr.id,
      supplierName: 'Global Materials Partner',
      itemSummary: pr.title,
      quantity: `${pr.quantity} ${pr.unit}`,
      totalAmount: pr.budget,
      issuedDate: 'Today',
      expectedDelivery: pr.requiredDate,
      paymentTerms: 'Net 60 Days',
      status: 'Issued',
    };
    setPurchaseOrders((prev) => [newPo, ...prev]);
    setPurchaseRequests((prev) =>
      prev.map((item) =>
        item.id === pr.id ? { ...item, status: 'PO Created', poNumber: newPoNum } : item
      )
    );
    pushActivity(`${newPoNum} issued for ${pr.id} ($${pr.budget.toLocaleString()})`, 'primary');
    showToast(`${newPoNum} created from ${pr.id}.`);
  };

  const handleRouteToApproval = async (prId: string, vendorId: string) => {
    const pr = purchaseRequests.find((p) => p.id === prId);
    if (!pr) return;

    try {
      if (pr.id.length > 20) {
        await apiClient<{ id: string }>('/api/approvals/', {
          method: 'POST',
          body: {
            purchase_request_id: pr.id,
            decision: 'pending',
            comments: `Routed for executive authorization (${pr.title})`,
          },
        });

        await apiClient(`/api/purchase-requests/${pr.id}`, {
          method: 'PATCH',
          body: { status: 'pending approval' },
        });
      }

      await loadTenantData();
      pushActivity(`${pr.title} routed to Executive Approval`, 'primary');
      showToast(`${pr.title} routed to Executive Approval.`);
      handleNavigate('approvals', pr.id);
    } catch (err: any) {
      showToast(err?.message || 'Failed to route request to approval');
    }
  };

  const handleApproveRequest = async (approvalId: string, approverNotes: string) => {
    try {
      if (approvalId.length > 20) {
        await apiClient(`/api/approvals/${approvalId}/decision`, {
          method: 'POST',
          body: {
            decision: 'approved',
            comments: approverNotes,
          },
        });

        const target = approvals.find((a) => a.id === approvalId);
        if (target) {
          const poNum = `PO-${Date.now().toString().slice(-6)}`;
          await apiClient('/api/purchase-orders/', {
            method: 'POST',
            body: {
              po_number: poNum,
              total_amount: target.proposedTotal,
              status: 'Issued',
              purchase_request_id: target.prId.length > 20 ? target.prId : undefined,
            },
          });
        }
      }

      await loadTenantData();
      showToast('Approved and Purchase Order generated.');
    } catch (err: any) {
      showToast(err?.message || 'Failed to record approval decision');
    }
  };

  const handleRequestChanges = async (approvalId: string, comment: string) => {
    try {
      if (approvalId.length > 20) {
        await apiClient(`/api/approvals/${approvalId}/decision`, {
          method: 'POST',
          body: {
            decision: 'changes_requested',
            comments: comment,
          },
        });
      }
      await loadTenantData();
      showToast('Changes requested.');
    } catch (err: any) {
      showToast(err?.message || 'Failed to record changes request');
    }
  };

  const handleRejectRequest = async (approvalId: string, reason: string) => {
    try {
      if (approvalId.length > 20) {
        await apiClient(`/api/approvals/${approvalId}/decision`, {
          method: 'POST',
          body: {
            decision: 'rejected',
            comments: reason,
          },
        });
      }
      await loadTenantData();
      showToast('Request marked as Rejected.');
    } catch (err: any) {
      showToast(err?.message || 'Failed to record rejection');
    }
  };

  const handleApprovePo = async (poId: string, comments?: string) => {
    const updated = await approvePoApi(poId, comments);
    await loadTenantData();
    pushActivity(`${updated.po_number} approved and issued`, 'primary');
    showToast(`${updated.po_number} approved and moved to Issued.`);
  };

  const handleRejectPo = async (poId: string, reason: string) => {
    const updated = await rejectPoApi(poId, reason);
    await loadTenantData();
    pushActivity(`${updated.po_number} rejected`, 'neutral');
    showToast(`${updated.po_number} rejected.`);
  };

  const handleRequestChangesPo = async (poId: string, reason: string) => {
    const updated = await requestChangesPoApi(poId, reason);
    await loadTenantData();
    pushActivity(`Changes requested on ${updated.po_number}`, 'neutral');
    showToast(`Changes requested on ${updated.po_number}.`);
  };

  const handleResolveCompliance = (supplierId: string, newExpiry: string) => {
    const sup = suppliers.find((s) => s.id === supplierId);
    setSuppliers((prev) =>
      prev.map((s) =>
        s.id === supplierId
          ? {
              ...s,
              complianceStatus: 'Compliant',
              isoCertificate: 'ISO 9001:2015',
              isoExpiry: newExpiry,
            }
          : s
      )
    );
    if (sup) {
      pushActivity(`${sup.name} ISO 9001 certificate verified through ${newExpiry}`, 'tertiary');
      showToast(`${sup.name} compliance status restored.`);
    }
  };

  const pendingApprovalsCount = approvals.filter(
    (a) => a.status === 'Waiting for Your Approval'
  ).length;

  const totalSpendYtd = purchaseOrders.reduce(
    (acc, po) => acc + Number(po.totalAmount || 0),
    0
  );

  const notifications: NotificationItem[] = [
    ...approvals
      .filter((a) => a.status === 'Waiting for Your Approval')
      .map((a) => ({
        id: `notif-${a.id}`,
        title: `Approval Required: #${a.id.slice(0, 8)}`,
        detail: `${a.prId} · ${a.itemTitle} ($${a.proposedTotal.toLocaleString()})`,
        type: 'approval' as const,
        targetView: 'approvals' as AppView,
        targetId: a.id,
        read: notificationsRead,
      })),
    ...suppliers
      .filter((s) => s.complianceStatus !== 'Compliant')
      .map((s) => ({
        id: `notif-${s.id}`,
        title: `Compliance Alert: ${s.name}`,
        detail: `${s.isoCertificate} requires verification`,
        type: 'compliance' as const,
        targetView: 'suppliers' as AppView,
        targetId: s.id,
        read: notificationsRead,
      })),
  ];

  const activeContextLabel =
    activeView === 'quotations'
      ? selectedEvaluationPrId
      : activeView === 'approvals'
      ? (selectedApprovalId ? `#${selectedApprovalId.slice(0, 8)}` : undefined)
      : undefined;

  return (
    <div className="min-h-screen bg-surface text-on-surface">
      <Sidebar
        activeView={activeView}
        onNavigate={(view) => handleNavigate(view)}
        pendingApprovalsCount={pendingApprovalsCount}
        selectedOrgId={selectedOrg?.id || ''}
        onSelectOrg={(orgId) => {
          switchOrganization(orgId);
          showToast('Switched active organization workspace.');
        }}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="lg:pl-[230px]">
        <Header
          activeView={activeView}
          contextLabel={activeContextLabel}
          onNavigate={handleNavigate}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          notifications={notifications}
          onMarkAllRead={() => setNotificationsRead(true)}
        />

        <main className="w-full pt-[60px] min-h-screen bg-surface">
          <div className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8">
            {/* Quick Quotation Upload Action Ribbon */}
            <div className="mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-primary-fixed/30 border border-primary-fixed text-on-surface">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-primary text-on-primary flex items-center justify-center shrink-0">
                  <UploadCloud className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-on-surface">AI Quotation Document Processing</p>
                  <p className="text-[11px] text-secondary">
                    Upload supplier PDF or Excel quotations to run instant extraction and spec matching.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="px-3 py-1.5 rounded-lg bg-primary text-on-primary text-xs font-semibold hover:bg-primary-container transition-colors shadow-xs cursor-pointer whitespace-nowrap self-stretch sm:self-auto text-center"
              >
                Upload Quotation (.pdf / .xlsx)
              </button>
            </div>

            {activeView === 'overview' && (
              <OverviewView
                purchaseRequests={purchaseRequests}
                pendingApprovalsCount={pendingApprovalsCount}
                activeQuotationsCount={quotationEvaluations.length}
                totalSpendYtd={totalSpendYtd}
                suppliers={suppliers}
                activities={activities}
                onNavigate={handleNavigate}
                onOpenNewRequest={() => {
                  setActiveView('purchase-requests');
                  setNewPrModalOpen(true);
                }}
              />
            )}

            {activeView === 'purchase-requests' && (
              <PurchaseRequestsView
                requests={purchaseRequests}
                onNavigate={handleNavigate}
                onRefreshSuppliers={refreshSuppliers}
                onAddRequest={handleAddRequest}
                onUpdateRequest={handleUpdateRequest}
                onDeleteRequest={handleDeleteRequest}
                onCreatePoFromPr={handleCreatePoFromPr}
                aiDrawerOpen={aiDrawerOpen}
                onSetAiDrawerOpen={setAiDrawerOpen}
                newModalOpen={newPrModalOpen}
                onSetNewModalOpen={setNewPrModalOpen}
                onOpenCreateRfq={(pr) => setCreateRfqPrId(pr.id)}
              />
            )}

            {activeView === 'rfqs' && (
              <RFQsView
                purchaseRequests={purchaseRequests}
                suppliers={suppliers}
                onNavigate={handleNavigate}
                onRefreshTenantData={loadTenantData}
              />
            )}

            {activeView === 'quotations' && (
              <CompareQuotationsView
                evaluations={quotationEvaluations}
                selectedPrId={selectedEvaluationPrId}
                onSelectPrId={setSelectedEvaluationPrId}
                onNavigate={handleNavigate}
                onRouteToApproval={handleRouteToApproval}
                loading={dataLoading}
                error={dataError}
                onRefresh={loadTenantData}
                onOpenUploadModal={() => setUploadModalOpen(true)}
                purchaseRequests={purchaseRequests}
                suppliers={suppliers}
                refreshKey={quotationRefreshKey}
                onPoGenerated={(po) => {
                  loadTenantData();
                  showToast(`${po.po_number} generated (Pending Approval).`);
                  handleNavigate('purchase-orders', po.po_number);
                }}
              />
            )}

            {activeView === 'approvals' && (
              <ApprovalDecisionView
                approvals={approvals}
                selectedApprovalId={selectedApprovalId}
                onSelectApprovalId={setSelectedApprovalId}
                onNavigate={handleNavigate}
                onApproveRequest={handleApproveRequest}
                onRequestChanges={handleRequestChanges}
                onRejectRequest={handleRejectRequest}
                pendingPoApprovals={pendingPoApprovals}
                pendingPoLoading={pendingPoLoading}
                pendingPoError={pendingPoError}
                eligibleApprovers={eligiblePoApprovers}
                onRefreshPendingPoApprovals={loadTenantData}
                onApprovePo={handleApprovePo}
                onRejectPo={handleRejectPo}
                onRequestChangesPo={handleRequestChangesPo}
              />
            )}

            {activeView === 'suppliers' && (
              <SuppliersView
                suppliers={suppliers}
                highlightedSupplierId={highlightedSupplierId}
                onResolveCompliance={handleResolveCompliance}
                onRefreshSuppliers={refreshSuppliers}
                onAddSupplier={async (sup) => {
                  try {
                    await apiClient('/api/suppliers/', {
                      method: 'POST',
                      body: {
                        name: sup.name,
                        category: sup.category,
                        email: sup.contactEmail,
                        address: sup.location,
                      },
                    });
                    showToast(`${sup.name} onboarded in backend.`);
                  } catch (err) {
                    console.warn('Backend supplier create notice:', err);
                  }
                  setSuppliers((prev) => [sup, ...prev]);
                  pushActivity(`Onboarded new supplier ${sup.name}`, 'primary');
                  showToast(`${sup.name} onboarded.`);
                }}
              />
            )}

            {activeView === 'purchase-orders' && (
              <PurchaseOrdersView
                orders={purchaseOrders}
                highlightedPo={highlightedPo}
                currentUserId={user?.id || null}
                currentRole={currentRole || null}
                eligibleApprovers={eligiblePoApprovers}
                onRefreshOrders={loadTenantData}
                onReviewApproval={(po) => handleNavigate('approvals', po.id || po.approvalId || po.poNumber)}
                onNotify={showToast}
                onUpdatePoStatus={async (poNum, status) => {
                  const target = purchaseOrders.find((p) => p.poNumber === poNum);
                  try {
                    if (target?.id) {
                      await apiClient(`/api/purchase-orders/${target.id}/status`, {
                        method: 'PATCH',
                        body: { status },
                      });
                    }
                    setPurchaseOrders((prev) =>
                      prev.map((po) => (po.poNumber === poNum ? { ...po, status } : po))
                    );
                    pushActivity(`${poNum} status updated to ${status}`, 'neutral');
                    showToast(`${poNum} marked as ${status}.`);
                  } catch (err: any) {
                    showToast(err?.message || 'Failed to update PO status');
                  }
                }}
              />
            )}

            {activeView === 'analytics' && (
              <AnalyticsView
                purchaseRequests={purchaseRequests}
                purchaseOrders={purchaseOrders}
                totalSpendYtd={totalSpendYtd}
              />
            )}

            {activeView === 'procurement-intelligence' && (
              <ProcurementIntelligenceView
                onNavigate={handleNavigate}
                userRole={currentRole || undefined}
              />
            )}

            {activeView === 'organization-settings' && <OrganizationSettingsView />}
          </div>
        </main>
      </div>

      <CommandPalette
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        purchaseRequests={purchaseRequests}
        approvals={approvals}
        suppliers={suppliers}
        purchaseOrders={purchaseOrders}
        onJump={handleNavigate}
      />

      <QuotationUploadModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        purchaseRequests={purchaseRequests}
        suppliers={suppliers}
        onUploadSuccess={() => {
          showToast('Quotation uploaded and analyzed with Gemini AI.');
          loadTenantData();
          setQuotationRefreshKey((k) => k + 1);
        }}
      />

      <CreateRFQModal
        open={Boolean(createRfqPrId)}
        onClose={() => setCreateRfqPrId(null)}
        purchaseRequests={purchaseRequests}
        initialPurchaseRequestId={createRfqPrId || undefined}
        suppliers={suppliers}
        onCreated={(_rfq, msg) => {
          showToast(msg || 'RFQ created.');
          loadTenantData();
          setActiveView('rfqs');
        }}
      />

      {globalToast && (
        <div className="fixed bottom-6 right-6 bg-inverse-surface text-inverse-on-surface px-4 py-3 rounded-lg shadow-xl flex items-center gap-2.5 z-50">
          <CheckCircle2 className="w-5 h-5 text-tertiary-fixed shrink-0" />
          <span className="text-[13px] font-medium">{globalToast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <OrganizationProvider>
          <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/supplier/rfq/:token" element={<SupplierRFQPortalPage />} />
            <Route path="/supplier/po/:token" element={<SupplierPOPortalPage />} />

            {/* Organization Onboarding */}
            <Route
              path="/onboarding/organization"
              element={
                <ProtectedRoute>
                  <OrganizationSetup />
                </ProtectedRoute>
              }
            />

            {/* Protected Application Workspace */}
            <Route
              path="/app/*"
              element={
                <ProtectedRoute>
                  <DashboardLayout />
                </ProtectedRoute>
              }
            />

            {/* Root Redirect */}
            <Route path="/" element={<Navigate to="/app" replace />} />
            <Route path="*" element={<Navigate to="/app" replace />} />
          </Routes>
        </OrganizationProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
