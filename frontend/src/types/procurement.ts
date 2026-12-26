export type AppView =
  | 'overview'
  | 'purchase-requests'
  | 'rfqs'
  | 'suppliers'
  | 'quotations'
  | 'purchase-orders'
  | 'approvals'
  | 'analytics'
  | 'procurement-intelligence'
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
  id?: string;
  poNumber: string;
  prId: string;
  quotationId?: string | null;
  rfqId?: string | null;
  rfqNumber?: string | null;
  supplierName: string;
  itemSummary: string;
  quantity: string;
  totalAmount: number;
  currency?: string;
  deliveryDays?: number | null;
  issuedDate: string;
  expectedDelivery: string;
  paymentTerms: string;
  status: 'Draft' | 'Issued' | 'In Transit' | 'Delivered' | 'Cancelled';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected' | 'changes_requested' | string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdBy?: string | null;
  assignedApproverId?: string | null;
  revisionNumber?: number;
  resubmittedAt?: string | null;
  lastChangeRequestReason?: string | null;
  approvalId?: string | null;
  supplierDispatchStatus?:
    | 'not_sent'
    | 'pending'
    | 'sending'
    | 'sent'
    | 'failed'
    | 'reconciliation_required'
    | string;
  sentToSupplierAt?: string | null;
  currentDocumentId?: string | null;
  acknowledgementStatus?: 'not_sent' | 'pending' | 'acknowledged' | 'issue_raised' | string;
  acknowledgedAt?: string | null;
  shipmentStatus?: 'not_shipped' | 'in_transit' | 'delivery_reported' | 'delivered' | 'cancelled' | string;
  deliveredAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  lineItems?: Array<Record<string, any>>;
  notes?: string;
}

export interface BackendPurchaseOrderResponse {
  id: string;
  organization_id: string;
  supplier_id?: string | null;
  purchase_request_id?: string | null;
  quotation_id?: string | null;
  rfq_id?: string | null;
  po_number: string;
  total_amount: number | string;
  currency: string;
  delivery_days?: number | null;
  payment_terms?: string | null;
  notes?: string | null;
  line_items: Array<Record<string, any>>;
  status?: string | null;
  approval_status: string;
  approved_by?: string | null;
  approved_at?: string | null;
  created_by?: string | null;
  assigned_approver_id?: string | null;
  revision_number?: number;
  resubmitted_at?: string | null;
  last_change_request_reason?: string | null;
  sent_to_supplier_at?: string | null;
  supplier_dispatch_status: string;
  current_document_id?: string | null;
  acknowledgement_status?: string;
  acknowledged_at?: string | null;
  shipment_status?: string;
  delivered_at?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at?: string | null;
  supplier_name?: string | null;
  purchase_request_title?: string | null;
  rfq_number?: string | null;
  approval_id?: string | null;
}

export interface PODocumentMetadata {
  id: string;
  purchase_order_id: string;
  revision_number: number;
  document_type: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  sha256_checksum: string;
  generated_by?: string | null;
  generated_at?: string | null;
}

export interface PODispatchRecord {
  id: string;
  purchase_order_id: string;
  document_id?: string | null;
  supplier_id?: string | null;
  revision_number: number;
  recipient_email: string;
  dispatch_status:
    | 'not_sent'
    | 'pending'
    | 'sending'
    | 'sent'
    | 'failed'
    | 'reconciliation_required'
    | string;
  attempt_count: number;
  last_attempt_at?: string | null;
  sent_at?: string | null;
  provider?: string | null;
  provider_message_id?: string | null;
  failure_category?: string | null;
  error_message?: string | null;
  idempotency_key?: string | null;
  reconciled_at?: string | null;
  reconciled_by?: string | null;
  reconciliation_notes?: string | null;
  token_expires_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PODispatchAttemptRecord {
  id: string;
  dispatch_id: string;
  purchase_order_id: string;
  attempt_number: number;
  revision_number: number;
  recipient_email: string;
  provider: string;
  status: string;
  provider_message_id?: string | null;
  failure_category?: string | null;
  error_message?: string | null;
  idempotency_key?: string | null;
  reconciled_at?: string | null;
  reconciled_by?: string | null;
  reconciliation_notes?: string | null;
  attempted_by?: string | null;
  attempted_at?: string | null;
}

export interface PODispatchReconcilePayload {
  outcome: 'confirm_sent' | 'confirm_failed';
  provider_message_id?: string;
  notes: string;
}

export interface PODispatchActionResponse {
  purchase_order: BackendPurchaseOrderResponse;
  dispatch: PODispatchRecord;
  latest_attempt: PODispatchAttemptRecord;
}

export interface PODispatchHistoryResponse {
  purchase_order: BackendPurchaseOrderResponse;
  dispatches: PODispatchRecord[];
  attempts: PODispatchAttemptRecord[];
}

export interface POAcknowledgementRecord {
  id: string;
  purchase_order_id: string;
  revision_number: number;
  status: 'acknowledged' | 'issue_raised' | string;
  reason?: string | null;
  supplier_reference?: string | null;
  comments?: string | null;
  acknowledged_at?: string | null;
}

export interface POShipmentRecord {
  id: string;
  purchase_order_id: string;
  revision_number: number;
  shipment_reference: string;
  carrier: string;
  tracking_number: string;
  dispatched_at?: string | null;
  estimated_delivery_date?: string | null;
  shipment_notes?: string | null;
  supporting_document_name?: string | null;
  status: string;
  submitted_by_actor: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PODeliveryConfirmationRecord {
  id: string;
  purchase_order_id: string;
  shipment_id?: string | null;
  revision_number: number;
  source: 'supplier_report' | 'buyer_confirmation' | string;
  delivery_date: string;
  received_quantity?: number | string | null;
  line_item_receipts: Array<Record<string, any>>;
  notes?: string | null;
  proof_document_name?: string | null;
  confirmed_by_user_id?: string | null;
  confirmed_at?: string | null;
}

export interface POConfirmDeliveryPayload {
  delivery_date?: string;
  received_quantity?: number | string;
  notes?: string;
}

export interface POCancelPayload {
  reason: string;
  override_in_transit?: boolean;
}

export interface POExecutionOverviewResponse {
  purchase_order: BackendPurchaseOrderResponse;
  documents: PODocumentMetadata[];
  dispatches: PODispatchRecord[];
  dispatch_attempts: PODispatchAttemptRecord[];
  current_acknowledgement?: POAcknowledgementRecord | null;
  acknowledgements: POAcknowledgementRecord[];
  shipments: POShipmentRecord[];
  delivery_confirmations: PODeliveryConfirmationRecord[];
  audit_events: POAuditEvent[];
}

export interface SupplierPortalAcknowledgementSummary {
  revision_number: number;
  status: 'acknowledged' | 'issue_raised' | string;
  reason?: string | null;
  supplier_reference?: string | null;
  comments?: string | null;
  acknowledged_at?: string | null;
}

export interface SupplierPortalShipmentSummary {
  shipment_reference: string;
  carrier: string;
  tracking_number: string;
  dispatched_at?: string | null;
  estimated_delivery_date?: string | null;
  shipment_notes?: string | null;
  supporting_document_name?: string | null;
  status: string;
  created_at?: string | null;
}

export interface SupplierPortalDeliverySummary {
  revision_number: number;
  source: string;
  delivery_date: string;
  received_quantity?: number | string | null;
  notes?: string | null;
  proof_document_name?: string | null;
  confirmed_at?: string | null;
}

export interface SupplierPortalPOResponse {
  organization_name: string;
  supplier_name: string;
  po_number: string;
  issue_date?: string | null;
  revision_number: number;
  order_title: string;
  currency: string;
  total_amount: number | string;
  delivery_days?: number | null;
  payment_terms?: string | null;
  line_items: Array<Record<string, any>>;
  lifecycle_status?: string | null;
  acknowledgement_status: string;
  shipment_status: string;
  acknowledgement_deadline?: string | null;
  pdf_available: boolean;
  pdf_filename?: string | null;
  current_acknowledgement?: SupplierPortalAcknowledgementSummary | null;
  shipments: SupplierPortalShipmentSummary[];
  delivery_confirmations: SupplierPortalDeliverySummary[];
  can_acknowledge: boolean;
  can_submit_shipment: boolean;
  can_report_delivery: boolean;
}

export interface EligibleApprover {
  user_id: string;
  role: string;
  label: string;
}

export interface POApprovalCycle {
  id: string;
  cycle_number: number;
  decision?: string | null;
  assigned_to_user_id?: string | null;
  assigned_by_user_id?: string | null;
  assigned_at?: string | null;
  approver_user_id?: string | null;
  approver_name?: string | null;
  requested_by_user_id?: string | null;
  comments?: string | null;
  decided_at?: string | null;
  created_at?: string | null;
}

export interface POAuditEvent {
  id: string;
  actor_user_id?: string | null;
  actor_role?: string | null;
  action: string;
  previous_status?: string | null;
  new_status?: string | null;
  details: Record<string, any>;
  created_at?: string | null;
}

export interface POApprovalHistoryResponse {
  purchase_order: BackendPurchaseOrderResponse;
  approval_cycles: POApprovalCycle[];
  audit_events: POAuditEvent[];
}

export interface PendingPOApprovalItem {
  approval_id: string;
  cycle_number: number;
  decision: string;
  assigned_to_user_id?: string | null;
  assigned_by_user_id?: string | null;
  assigned_at?: string | null;
  requested_by_user_id?: string | null;
  comments?: string | null;
  created_at?: string | null;
  purchase_order: BackendPurchaseOrderResponse;
  supplier_name?: string | null;
  purchase_request_title?: string | null;
  purchase_request_budget?: number | string | null;
  rfq_number?: string | null;
  quotation_score?: number | string | null;
  quotation_rank?: number | null;
  quotation_compliance_status?: string | null;
  technical_compliance_summary: Record<string, any>;
  can_current_user_decide: boolean;
  blocked_reason?: string | null;
}

export interface POLineItemPayload {
  product_name: string;
  quantity: number;
  unit: string;
  unit_price: number | string;
  currency?: string;
  specifications?: Record<string, any>;
}

export interface POResubmitPayload {
  delivery_days?: number;
  payment_terms?: string;
  notes?: string;
  total_amount?: number | string;
  line_items?: POLineItemPayload[];
  resubmission_notes?: string;
  approver_user_id?: string;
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

// ===========================================================================
// Phase 5 — Deterministic Evaluation & AI Insights Types
// ===========================================================================

export interface TechnicalSpecDetail {
  specification: string;
  category: 'technical' | 'item_level';
  requested: any;
  quoted: any;
  status: 'matched' | 'mismatched' | 'missing' | 'not_comparable';
  explanation: string;
  is_mandatory?: boolean;
}

export interface TechnicalComplianceData {
  overall_status: 'compliant' | 'partially_compliant' | 'non_compliant' | 'not_comparable' | 'not_evaluable';
  is_eligible_for_ranking: boolean;
  is_disqualified: boolean;
  disqualification_reasons: string[];
  mandatory_spec_convention?: string;
  has_mandatory_specs?: boolean;
  total_specs: number;
  mandatory_specs_count?: number;
  optional_specs_count?: number;
  matched: number;
  mismatched: number;
  missing: number;
  not_comparable: number;
  match_percentage: number;
  mandatory_match_percentage?: number;
  spec_details?: TechnicalSpecDetail[];
  mandatory_details?: TechnicalSpecDetail[];
  optional_details?: TechnicalSpecDetail[];
  warnings?: string[];
  evaluated_at?: string;
}

export interface CommercialCriterionDetail {
  raw_value: any;
  normalized_value: any;
  score: number | null;
  included: boolean;
  configured_weight: number;
  effective_weight: number;
  reason: string;
}

export interface CommercialEvaluationData {
  scoring_version?: string;
  status: 'scored' | 'single_bid' | 'not_scored' | 'ineligible';
  currency: string;
  configured_weights: Record<string, number>;
  criteria: {
    price?: CommercialCriterionDetail;
    delivery?: CommercialCriterionDetail;
    warranty?: CommercialCriterionDetail;
    payment_terms?: CommercialCriterionDetail;
    [key: string]: CommercialCriterionDetail | undefined;
  };
  weighted_score: number | null;
  effective_weights: Record<string, number>;
  common_active_criteria?: string[];
  common_excluded_criteria?: Record<string, string>;
  warnings?: string[];
}

export interface QuotationRankingInfo {
  rank: number | null;
  is_recommended: boolean;
  comparison_status: 'competitive_evaluation' | 'single_bid' | 'no_eligible_quotations' | string;
  eligible_for_ranking?: boolean;
  eligibility_reasons?: string[];
  total_quotations_evaluated?: number;
  total_eligible_quotations?: number;
  total_disqualified_quotations?: number;
}

export interface QuotationRankingItem {
  quotation_id: string;
  supplier_id: string;
  supplier_name?: string;
  rank: number | null;
  is_recommended: boolean;
  comparison_status?: string;
  weighted_score: number | null;
  overall_status: string;
  is_eligible_for_ranking: boolean;
  is_disqualified: boolean;
  disqualification_reasons: string[];
  total_amount: number | null;
  currency: string;
  delivery_days: number | null;
  criteria_scores: Record<string, number | null>;
  effective_weights: Record<string, number>;
  warnings?: string[];
}

export interface EvaluationResultResponse {
  purchase_request_id: string;
  total_quotations: number;
  eligible_quotations: number;
  disqualified_quotations: number;
  comparison_status: 'competitive_evaluation' | 'single_bid' | 'no_eligible_quotations';
  recommended_quotation_id: string | null;
  common_effective_weights: Record<string, number>;
  common_active_criteria: string[];
  common_excluded_criteria: Record<string, string>;
  rankings: QuotationRankingItem[];
  quotations_evaluated: Record<string, any>;
  warnings: string[];
  evaluated_at: string;
}

export interface RecommendedQuotationExplanation {
  quotation_id?: string | null;
  supplier_name?: string | null;
  rank?: number | null;
  weighted_score?: number | null;
  explanation?: string | null;
}

export interface EvaluationExplanationResponse {
  status: string;
  comparison_status: 'competitive_evaluation' | 'single_bid' | 'no_eligible_quotations';
  executive_summary: string;
  recommended_quotation_explanation?: RecommendedQuotationExplanation | null;
  comparison_insights: string[];
  technical_findings: string[];
  commercial_tradeoffs: string[];
  risks_and_missing_information: string[];
  procurement_considerations: string[];
  limitations: string[];
  generated_at: string;
  model: string;
}

export interface BackendQuotation {
  id: string;
  supplier_id: string;
  purchase_request_id: string;
  total_amount: number | null;
  currency: string;
  delivery_days: number | null;
  warranty: string | null;
  payment_terms: string | null;
  document_path: string | null;
  status: string;
  analysis_status: string;
  analysis_result?: any;
  analyzed_at?: string | null;
  evaluation_result?: any;
  evaluation_status: string;
  evaluated_at?: string | null;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Phase 6.2: RFQ Distribution & Public Supplier Portal Types
// ---------------------------------------------------------------------------

export type RFQStatus = 'draft' | 'published' | 'closed' | 'expired' | 'cancelled';

export type RFQInvitationStatus =
  | 'pending'
  | 'sent'
  | 'delivery_failed'
  | 'viewed'
  | 'submitted'
  | 'declined'
  | 'expired'
  | 'revoked';

export interface RFQInvitation {
  id: string;
  organization_id: string;
  rfq_id: string;
  supplier_id: string;
  supplier_name?: string | null;
  supplier_email: string;
  status: RFQInvitationStatus;
  invited_at?: string | null;
  last_viewed_at?: string | null;
  submitted_at?: string | null;
  declined_at?: string | null;
  decline_reason?: string | null;
  reminder_count: number;
  last_reminded_at?: string | null;
  last_email_status?: string | null;
  last_email_error?: string | null;
  quotation_id?: string | null;
  created_at?: string | null;
}

export interface RFQRecord {
  id: string;
  organization_id: string;
  purchase_request_id: string;
  rfq_number: string;
  title: string;
  description?: string | null;
  category?: string | null;
  quantity: number;
  unit?: string | null;
  specifications: Record<string, any>;
  delivery_requirements?: string | null;
  required_by?: string | null;
  submission_deadline: string;
  status: RFQStatus;
  created_by: string;
  published_at?: string | null;
  closed_at?: string | null;
  closure_reason?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  invitation_count: number;
}

export interface RFQDetailRecord extends RFQRecord {
  invitations: RFQInvitation[];
}

export interface RFQListResponse {
  items: RFQRecord[];
  total: number;
}

export interface RFQPublishResponse {
  rfq: RFQDetailRecord;
  total_invitations: number;
  emails_sent: number;
  emails_failed: number;
  warnings: string[];
}

export interface RFQReminderResponse {
  invitation: RFQInvitation;
  email_sent: boolean;
  email_status: string;
  error?: string | null;
}

export interface RFQCreatePayload {
  purchase_request_id: string;
  title?: string;
  description?: string;
  category?: string;
  quantity?: number;
  unit?: string;
  specifications?: Record<string, any>;
  delivery_requirements?: string;
  required_by?: string;
  submission_deadline: string;
}

export interface SupplierPortalRFQ {
  rfq_number: string;
  title: string;
  description?: string | null;
  category?: string | null;
  quantity: number;
  unit?: string | null;
  specifications: Record<string, any>;
  delivery_requirements?: string | null;
  required_by?: string | null;
  submission_deadline: string;
  rfq_status: string;
  organization_name: string;
  supplier_name: string;
  invitation_status: RFQInvitationStatus | string;
  submitted_at?: string | null;
  declined_at?: string | null;
  can_submit: boolean;
  can_decline: boolean;
}

export interface SupplierPortalSubmissionResponse {
  message: string;
  rfq_number: string;
  invitation_status: string;
  submitted_at: string;
  analysis_status: string;
}

export interface SupplierPortalDeclineResponse {
  message: string;
  rfq_number: string;
  invitation_status: string;
  declined_at: string;
}

// ---------------------------------------------------------------------------
// Phase 7: Procurement Intelligence & Operational Insights Types
// ---------------------------------------------------------------------------

export type AnalyticsDatePreset = '30d' | '90d' | '6m' | '12m' | 'custom';

export interface DateWindowMetadata {
  preset: AnalyticsDatePreset | string;
  start_date: string;
  end_date: string;
  previous_start_date: string;
  previous_end_date: string;
}

export interface CurrencyAmountSummary {
  currency: string;
  total_spend: number | string;
  po_count: number;
  average_po_value: number | string;
  previous_total_spend?: number | string | null;
  percentage_change?: number | string | null;
  comparison_note?: string | null;
}

export interface MetricComparisonSummary {
  label: string;
  current_value: number | string;
  previous_value?: number | string | null;
  percentage_change?: number | string | null;
  comparison_note?: string | null;
  explanation: string;
}

export interface StatusCountItem {
  status: string;
  count: number;
}

export interface SpendTimeBucketItem {
  period: string;
  currency: string;
  total_spend: number | string;
  po_count: number;
}

export interface CategorySpendItem {
  category: string;
  currency: string;
  total_spend: number | string;
  po_count: number;
  share_percent: number | string;
}

export interface SupplierSpendItem {
  supplier_id?: string | null;
  supplier_name: string;
  currency: string;
  total_spend: number | string;
  po_count: number;
  share_percent: number | string;
}

export interface MonthlyActivityItem {
  month: string;
  purchase_requests_count: number;
  quotations_count: number;
  purchase_orders_count: number;
  delivered_pos_count: number;
}

export interface AnalyticsOverviewResponse {
  window: DateWindowMetadata;
  spend_basis_note: string;
  primary_currency?: string | null;
  spend_by_currency: CurrencyAmountSummary[];
  total_purchase_orders: MetricComparisonSummary;
  active_purchase_requests: MetricComparisonSummary;
  pending_approvals: MetricComparisonSummary;
  open_purchase_orders: MetricComparisonSummary;
  delivered_purchase_orders: MetricComparisonSummary;
  delayed_purchase_orders: MetricComparisonSummary;
  spend_over_time: SpendTimeBucketItem[];
  po_by_lifecycle_status: StatusCountItem[];
  spending_by_category: CategorySpendItem[];
  spending_by_supplier: SupplierSpendItem[];
  pr_by_status: StatusCountItem[];
  monthly_activity: MonthlyActivityItem[];
  has_data: boolean;
}

export interface PurchaseOrderSpendDetailItem {
  po_id: string;
  po_number: string;
  supplier_name: string;
  category: string;
  purchase_request_title?: string | null;
  currency: string;
  total_amount: number | string;
  approval_status: string;
  status: string;
  created_at?: string | null;
}

export interface SpendAnalysisResponse {
  window: DateWindowMetadata;
  spend_basis_note: string;
  applied_filters: Record<string, any>;
  totals_by_currency: CurrencyAmountSummary[];
  by_category: CategorySpendItem[];
  by_supplier: SupplierSpendItem[];
  by_status: StatusCountItem[];
  over_time: SpendTimeBucketItem[];
  records: PurchaseOrderSpendDetailItem[];
  total_records: number;
  page: number;
  page_size: number;
}

export interface SupplierPerformanceItem {
  supplier_id: string;
  supplier_name: string;
  supplier_status?: string | null;
  currency_totals: CurrencyAmountSummary[];
  awarded_po_count: number;
  delivered_po_count: number;
  outstanding_po_count: number;
  late_deliveries_count: number;
  on_time_eligible_count: number;
  on_time_delivery_rate?: number | string | null;
  average_delivery_days?: number | string | null;
  dispatched_count: number;
  acknowledged_count: number;
  issue_raised_count: number;
  acknowledgement_rate?: number | string | null;
  issue_frequency_rate?: number | string | null;
  average_dispatch_to_ack_hours?: number | string | null;
  composite_score?: number | string | null;
  performance_tier: string;
  exclusion_notes: string[];
}

export interface SupplierPerformanceResponse {
  window: DateWindowMetadata;
  formula_documentation: string;
  suppliers: SupplierPerformanceItem[];
  total_suppliers: number;
  page: number;
  page_size: number;
}

export interface SourcingAlertItem {
  code: string;
  title: string;
  description: string;
  entity_type: string;
  entity_id: string;
  reference_label: string;
  recommended_action: string;
}

export interface QuotationIntelligenceResponse {
  window: DateWindowMetadata;
  total_quotations_received: number;
  total_rfqs: number;
  average_quotations_per_rfq?: number | string | null;
  rfqs_with_no_responses: number;
  evaluated_quotations_count: number;
  eligible_quotations_count: number;
  disqualified_quotations_count: number;
  single_bid_events_count: number;
  competitive_events_count: number;
  average_price_variance_percent?: number | string | null;
  quotation_to_awarded_po_conversion_rate?: number | string | null;
  evaluation_outcomes: StatusCountItem[];
  sourcing_insights: SourcingAlertItem[];
}

export interface CycleTimeMetricItem {
  key: string;
  label: string;
  average_calendar_days?: number | string | null;
  sample_size: number;
  unit: string;
  note: string;
}

export interface ActiveProcessDurationItem {
  entity_type: string;
  entity_id: string;
  reference_label: string;
  title: string;
  current_status: string;
  elapsed_calendar_days: number | string;
  started_at: string;
}

export interface CycleTimeAnalysisResponse {
  window: DateWindowMetadata;
  calendar_day_note: string;
  metrics: CycleTimeMetricItem[];
  longest_active_processes: ActiveProcessDurationItem[];
}

export interface OperationalBottleneckItem {
  id: string;
  category: string;
  severity: 'high' | 'medium' | 'low' | string;
  what_happened: string;
  why_flagged: string;
  relevant_date?: string | null;
  entity_type: string;
  entity_id: string;
  reference_label: string;
  supplier_name?: string | null;
  recommended_next_action: string;
  target_view: AppView | string;
}

export interface BottlenecksResponse {
  generated_at: string;
  total_bottlenecks: number;
  items: OperationalBottleneckItem[];
}

export interface AnalyticsDataDictionaryItem {
  metric_name: string;
  source_tables: string[];
  calculation: string;
  relevant_statuses: string;
  time_basis: string;
  limitations: string;
}

export interface ReportsCatalogResponse {
  window: DateWindowMetadata;
  available_reports: Array<{
    report_type: string;
    title: string;
    description: string;
  }>;
  data_dictionary: AnalyticsDataDictionaryItem[];
}
