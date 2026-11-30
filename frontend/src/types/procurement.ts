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

export type SupplierReviewStatus =
  | 'pending'
  | 'under_review'
  | 'changes_requested'
  | 'approved'
  | 'rejected';

export type ChecklistItemStatus = 'pending' | 'verified' | 'failed' | 'not_applicable';

export interface ChecklistItem {
  key: string;
  label: string;
  status: ChecklistItemStatus;
  notes?: string;
  verified_by?: string | null;
  verified_at?: string | null;
  is_mandatory: boolean;
}

export interface SupplierDocument {
  id: string;
  supplier_id: string;
  organization_id: string;
  document_type: string;
  title: string;
  file_name: string;
  file_size?: number;
  mime_type?: string;
  storage_path?: string;
  verification_status: string;
  notes?: string;
  uploaded_by?: string;
  uploaded_by_name?: string;
  uploaded_at?: string;
}

export interface SupplierAuditLog {
  id: string;
  supplier_id: string;
  organization_id: string;
  action: string;
  previous_status?: string | null;
  new_status?: string | null;
  reviewer_id?: string | null;
  reviewer_email?: string | null;
  reason?: string | null;
  created_at?: string;
}

export interface SupplierReviewDetail {
  id: string;
  supplier_id: string;
  organization_id: string;
  supplier_name: string;
  supplier_status: SupplierReviewStatus | string;
  supplier_category?: string;
  supplier_email?: string;
  supplier_phone?: string;
  supplier_website?: string;
  supplier_address?: string;
  supplier_gst_number?: string;
  legal_name?: string;
  business_registration_number?: string;
  country?: string;
  contact_person?: string;
  contact_type?: string;
  data_source?: string;
  is_contact_verified: boolean;
  bank_account_holder?: string;
  bank_name?: string;
  bank_account_number_masked?: string;
  bank_account_number_full?: string;
  bank_ifsc_code?: string;
  bank_document_ref?: string;
  internal_comments?: string;
  outstanding_issues?: string;
  checklist: ChecklistItem[];
  reviewed_by?: string;
  reviewer_name?: string;
  reviewed_at?: string;
  documents: SupplierDocument[];
  audit_logs: SupplierAuditLog[];
  created_at?: string;
  updated_at?: string;
}

export interface Supplier {
  id: string;
  vendorCode: string;
  name: string;
  initials: string;
  category: string;
  location: string;
  tier: 'Tier-1 Verified' | 'Preferred' | 'Standard' | 'Pending Review' | 'Under Review' | 'Changes Requested' | 'Approved' | 'Rejected' | string;
  rating: string;
  onTimeRate: string;
  activeOrders: number;
  complianceStatus: 'Compliant' | 'Certificate Expired' | 'Review Required' | 'Under Review' | 'Changes Requested' | 'Approved' | 'Rejected';
  status?: SupplierReviewStatus | 'active' | 'suspended' | string;
  website?: string;
  phone?: string;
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

// ---------------------------------------------------------------------------
// Phase 4 — Supplier Intelligence
// ---------------------------------------------------------------------------

export type DiscoverySessionStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'partial_failure'
  | 'failed';

export type CandidateImportStatus = 'pending_review' | 'imported' | 'rejected';

export interface DiscoverySession {
  id: string;
  organization_id: string;
  purchase_request_id: string;
  search_query: string;
  query_generation_method: string;
  status: DiscoverySessionStatus;
  candidates_found: number;
  candidates_imported: number;
  credits_consumed: number;
  search_credits: number;
  scrape_credits: number;
  error_message: string | null;
  partial_failure_detail: any | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface DiscoverySessionStatus_Response {
  session_id: string;
  status: DiscoverySessionStatus;
  candidates_found: number;
  credits_consumed: number;
  steps_completed: any[];
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface FieldEvidence {
  value: any;
  source_url: string;
  extraction_method: 'gemini_extracted' | 'olostep_snippet' | 'manual_entry';
  confidence: 'high' | 'medium' | 'low';
}

export interface DiscoveredSupplier {
  id: string;
  organization_id: string;
  session_id: string;
  source_url: string;
  source_domain: string;
  source_title: string | null;
  source_snippet: string | null;
  source_type: 'direct_company_website' | 'b2b_directory_listing' | 'industry_association' | 'unknown';
  company_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  website: string | null;
  country: string | null;
  description: string | null;
  certifications: string[];
  indicative_pricing: string | null;
  source_evidence: Record<string, FieldEvidence>;
  data_quality: Record<string, 'extracted' | 'unverified_claim' | 'independently_verified'>;
  scrape_status: 'pending' | 'ok' | 'scrape_failed' | 'blocked';
  scrape_error: string | null;
  is_duplicate: boolean;
  duplicate_of_supplier_id: string | null;
  duplicate_of_candidate_id: string | null;
  duplicate_match_method: string | null;
  import_status: CandidateImportStatus;
  imported_supplier_id: string | null;
  imported_at: string | null;
  created_at: string;
}

export interface DiscoveryUsage {
  month: string;
  sessions_count: number;
  sessions_limit: number;
  credits_estimated: number;
  credits_limit: number;
  sessions_remaining: number;
  credits_remaining: number;
}
