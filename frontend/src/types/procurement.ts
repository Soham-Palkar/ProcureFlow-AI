export type AppView =
  | 'overview'
  | 'purchase-requests'
  | 'suppliers'
  | 'quotations'
  | 'purchase-orders'
  | 'approvals'
  | 'analytics'
  | 'organization-settings';

export type PurchaseRequestStatus =
  | 'Draft'
  | 'Submitted'
  | 'RFQ in Progress'
  | 'Evaluation'
  | 'Pending Approval'
  | 'Approved'
  | 'PO Created'
  | 'Changes Requested'
  | 'Rejected';

export type PurchaseCategory =
  | 'Hardware & Enclosures'
  | 'Electronics'
  | 'Fasteners & Hardware'
  | 'Raw Materials'
  | 'Tooling'
  | 'Packaging';

export interface PurchaseRequest {
  id: string;
  title: string;
  sku?: string;
  quantity: number;
  unit: string;
  requester: string;
  requesterRole: string;
  department: string;
  costCenter: string;
  category: PurchaseCategory;
  budget: number;
  requiredDate: string;
  status: PurchaseRequestStatus;
  notes?: string;
  specifications?: Record<string, string>;
  createdAt: string;
  rfqSuppliersCount?: number;
  quotesReceivedCount?: number;
  poNumber?: string;
}

export interface VendorQuoteOption {
  id: string;
  supplierName: string;
  subtitle: string;
  score: number;
  isRecommended?: boolean;
  isDisqualified?: boolean;
  totalPrice: number;
  unitPrice: number;
  budgetDeltaText: string;
  specMatchTitle: string;
  specMatchDetail: string;
  specMet: boolean;
  deliveryDays: number;
  deliveryDate: string;
  deliveryTag: 'Earliest' | 'Acceptable' | 'Late (+4d)';
  complianceStatus: string;
  complianceDetail: string;
  complianceValid: boolean;
  warranty: string;
  hasStarWarranty?: boolean;
  paymentTerms: string;
  paymentTag?: string;
  paymentInvalid?: boolean;
  overallStatus: 'Recommended for Award' | 'Eligible Alternative' | 'Ineligible (Mandatory Mismatch)';
  overallCaption: string;
}

export interface QuotationEvaluation {
  prId: string;
  itemName: string;
  quantityText: string;
  allocatedBudget: number;
  evalRef: string;
  stageLabel: string;
  recommendedVendorId: string;
  recommendationSummary: {
    whyCompetitive: string;
    remainingRisk: string;
    actionBeforeProceeding: string;
  };
  vendors: VendorQuoteOption[];
  weights: {
    label: string;
    weight: string;
    tag: string;
    detail: string;
  }[];
}

export interface AuditStep {
  id: string;
  title: string;
  timestamp: string;
  description: string;
  state: 'completed' | 'current' | 'rejected' | 'changes';
}

export interface ApprovalRequest {
  id: string;
  prId: string;
  createdAgo: string;
  status: 'Waiting for Your Approval' | 'Approved & PO Authorized' | 'Changes Requested' | 'Rejected';
  authorizedBudget: number;
  proposedTotal: number;
  netSavings: number;
  savingsPercent: number;
  itemTitle: string;
  partSku: string;
  batchVolume: number;
  unitTarget: number;
  requester: string;
  requesterRole: string;
  department: string;
  costCenter: string;
  requiredOnSite: string;
  targetBuffer: string;
  supplierName: string;
  supplierInitials: string;
  supplierMeta: string;
  quotePdfName: string;
  matchScore: string;
  unitQuotedCost: number;
  committedDelivery: string;
  deliveryLeadNote: string;
  specs: string[];
  riskAssessments: {
    title: string;
    description: string;
    tone: 'positive' | 'info';
  }[];
  bids: {
    supplier: string;
    unitPrice: number;
    totalCost: number;
    leadTime: string;
    status: string;
    isRecommended?: boolean;
    isOverBudget?: boolean;
  }[];
  generatedPoNumber: string;
  approverNotes: string;
  timeline: AuditStep[];
}

export interface Supplier {
  id: string;
  vendorCode: string;
  name: string;
  initials: string;
  category: string;
  location: string;
  tier: 'Tier-1 Verified' | 'Preferred' | 'Standard';
  rating: string;
  onTimeRate: string;
  activeOrders: number;
  complianceStatus: 'Compliant' | 'Certificate Expired' | 'Review Required';
  isoCertificate: string;
  isoExpiry: string;
  paymentTerms: string;
  contactEmail: string;
}

export interface PurchaseOrder {
  poNumber: string;
  prId: string;
  supplierName: string;
  itemSummary: string;
  quantity: string;
  totalAmount: number;
  issuedDate: string;
  expectedDelivery: string;
  paymentTerms: string;
  status: 'Issued' | 'In Transit' | 'Delivered';
  notes?: string;
}

export interface ActivityItem {
  id: string;
  text: string;
  timeAgo: string;
  tone: 'primary' | 'tertiary' | 'neutral';
}

export interface MonthlySpendPoint {
  month: string;
  amount: number;
  ordersCount: number;
  topCategory: string;
  isPeak?: boolean;
}
