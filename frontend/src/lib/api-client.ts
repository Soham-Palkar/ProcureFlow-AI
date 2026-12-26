import { supabase } from './supabase';

const API_BASE_URL = (import.meta.env?.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '');

export class ApiError extends Error {
  status: number;
  data: any;

  constructor(message: string, status: number, data?: any) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  organizationId?: string | null;
  params?: Record<string, string | number | boolean | undefined>;
  body?: any;
}

export async function apiClient<T = any>(
  endpoint: string,
  options: RequestOptions = {}
): Promise<T> {
  const { organizationId, params, headers: customHeaders, body, ...restOptions } = options;

  let url = `${API_BASE_URL}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, val]) => {
      if (val !== undefined && val !== null) {
        searchParams.append(key, String(val));
      }
    });
    const qs = searchParams.toString();
    if (qs) {
      url += (url.includes('?') ? '&' : '?') + qs;
    }
  }

  const headers: Record<string, string> = {
    ...(customHeaders as Record<string, string>),
  };

  // Get current Supabase session token
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Attach organization ID header
  const orgId = organizationId || localStorage.getItem('procureflow_active_org_id');
  if (orgId) {
    headers['X-Organization-ID'] = orgId;
  }

  // Handle JSON vs FormData
  const isFormData = body instanceof FormData;
  let finalBody: BodyInit | null | undefined = undefined;

  if (isFormData) {
    finalBody = body;
  } else if (body !== undefined && body !== null) {
    if (typeof body === 'string') {
      // Body is already serialized string: do NOT stringify again
      finalBody = body;
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    } else if (typeof body === 'object') {
      // Plain object: serialize exactly once and set Content-Type
      finalBody = JSON.stringify(body);
      if (!headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    } else {
      finalBody = String(body);
    }
  }

  const response = await fetch(url, {
    ...restOptions,
    headers,
    body: finalBody,
  });

  // NOTE: No automatic refresh-and-retry on 401.
  // The Supabase SDK handles token refresh automatically in the background.
  // Retrying here caused an infinite loop: 401 → refresh → retry → 401 → ...
  // Callers (AuthContext / OrganizationContext) handle sign-out on persistent 401.

  if (!response.ok) {
    let errorDetail = response.statusText;
    let errorData = null;
    try {
      errorData = await response.json();
      if (errorData?.detail) {
        errorDetail = typeof errorData.detail === 'string'
          ? errorData.detail
          : JSON.stringify(errorData.detail);
      }
    } catch {
      // response wasn't JSON
    }
    throw new ApiError(errorDetail, response.status, errorData);
  }

  if (response.status === 204) {
    return {} as T;
  }

  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Phase 5: Quotation Evaluation & AI Explanation API Helpers
// ---------------------------------------------------------------------------

export async function evaluateQuotationsApi(
  purchaseRequestId: string,
  weights?: Record<string, number>
) {
  return apiClient<import('../types/procurement').EvaluationResultResponse>(
    `/api/purchase-requests/${purchaseRequestId}/evaluate-quotations`,
    {
      method: 'POST',
      body: weights ? weights : undefined,
    }
  );
}

export async function generateEvaluationExplanationApi(purchaseRequestId: string) {
  return apiClient<import('../types/procurement').EvaluationExplanationResponse>(
    `/api/purchase-requests/${purchaseRequestId}/generate-evaluation-explanation`,
    {
      method: 'POST',
    }
  );
}

export async function getQuotationsApi(purchaseRequestId?: string) {
  return apiClient<import('../types/procurement').BackendQuotation[]>(
    `/api/quotations/`,
    {
      method: 'GET',
      params: purchaseRequestId ? { purchase_request_id: purchaseRequestId } : undefined,
    }
  );
}

// ---------------------------------------------------------------------------
// Phase 6.2: Internal RFQ Management & Public Supplier Portal Helpers
// ---------------------------------------------------------------------------

export async function listRfqsApi(params?: {
  purchase_request_id?: string;
  status?: string;
}) {
  return apiClient<import('../types/procurement').RFQListResponse>(`/api/rfqs`, {
    method: 'GET',
    params,
  });
}

export async function getRfqApi(rfqId: string) {
  return apiClient<import('../types/procurement').RFQDetailRecord>(`/api/rfqs/${rfqId}`, {
    method: 'GET',
  });
}

export async function createRfqApi(
  payload: import('../types/procurement').RFQCreatePayload
) {
  return apiClient<import('../types/procurement').RFQDetailRecord>(`/api/rfqs`, {
    method: 'POST',
    body: payload,
  });
}

export async function addRfqInvitationsApi(rfqId: string, supplierIds: string[]) {
  return apiClient<import('../types/procurement').RFQInvitation[]>(
    `/api/rfqs/${rfqId}/invitations`,
    {
      method: 'POST',
      body: { supplier_ids: supplierIds },
    }
  );
}

export async function publishRfqApi(rfqId: string) {
  return apiClient<import('../types/procurement').RFQPublishResponse>(
    `/api/rfqs/${rfqId}/publish`,
    {
      method: 'POST',
    }
  );
}

export async function remindRfqInvitationApi(rfqId: string, invitationId: string) {
  return apiClient<import('../types/procurement').RFQReminderResponse>(
    `/api/rfqs/${rfqId}/invitations/${invitationId}/remind`,
    {
      method: 'POST',
    }
  );
}

export async function closeRfqApi(rfqId: string, reason?: string) {
  return apiClient<import('../types/procurement').RFQDetailRecord>(
    `/api/rfqs/${rfqId}/close`,
    {
      method: 'POST',
      body: reason ? { reason } : {},
    }
  );
}

async function publicPortalFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  const response = await fetch(url, init);

  if (!response.ok) {
    let errorDetail = response.statusText;
    let errorData = null;
    try {
      errorData = await response.json();
      if (errorData?.detail) {
        errorDetail =
          typeof errorData.detail === 'string'
            ? errorData.detail
            : JSON.stringify(errorData.detail);
      }
    } catch {
      // ignore non-JSON error
    }
    throw new ApiError(errorDetail, response.status, errorData);
  }

  return (await response.json()) as T;
}

export async function getSupplierPortalRfqApi(token: string) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalRFQ>(
    `/api/rfq-portal/${encodeURIComponent(token)}`,
    { method: 'GET' }
  );
}

export async function submitSupplierPortalQuotationApi(token: string, formData: FormData) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalSubmissionResponse>(
    `/api/rfq-portal/${encodeURIComponent(token)}/submit`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

export async function declineSupplierPortalRfqApi(token: string, reason?: string) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalDeclineResponse>(
    `/api/rfq-portal/${encodeURIComponent(token)}/decline`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reason ? { reason } : {}),
    }
  );
}

// ---------------------------------------------------------------------------
// Phase 6.3.1: Server-Side Purchase Order Generation & Retrieval Helpers
// ---------------------------------------------------------------------------

export async function generatePurchaseOrderApi(quotationId: string, notes?: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/generate`,
    {
      method: 'POST',
      body: {
        quotation_id: quotationId,
        ...(notes && notes.trim() ? { notes: notes.trim() } : {}),
      },
    }
  );
}

export async function listPurchaseOrdersApi() {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse[]>(
    `/api/purchase-orders/`,
    {
      method: 'GET',
    }
  );
}

export async function getPurchaseOrderApi(poId: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}`,
    {
      method: 'GET',
    }
  );
}

// ---------------------------------------------------------------------------
// Phase 6.3: Purchase Order Approval Workflow Helpers
// ---------------------------------------------------------------------------

export async function listEligiblePoApproversApi(excludeUserId?: string) {
  return apiClient<import('../types/procurement').EligibleApprover[]>(
    `/api/purchase-orders/approvers`,
    {
      method: 'GET',
      params: excludeUserId ? { exclude_user_id: excludeUserId } : undefined,
    }
  );
}

export async function listPendingPoApprovalsApi() {
  return apiClient<import('../types/procurement').PendingPOApprovalItem[]>(
    `/api/approvals/pending`,
    {
      method: 'GET',
    }
  );
}

export async function assignPoApproverApi(poId: string, approverUserId: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/assign-approver`,
    {
      method: 'POST',
      body: { approver_user_id: approverUserId },
    }
  );
}

export async function approvePoApi(poId: string, comments?: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/approve`,
    {
      method: 'POST',
      body: comments && comments.trim() ? { comments: comments.trim() } : {},
    }
  );
}

export async function rejectPoApi(poId: string, reason: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/reject`,
    {
      method: 'POST',
      body: { reason: reason.trim() },
    }
  );
}

export async function requestChangesPoApi(poId: string, reason: string) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/request-changes`,
    {
      method: 'POST',
      body: { reason: reason.trim() },
    }
  );
}

export async function resubmitPoApi(
  poId: string,
  payload: import('../types/procurement').POResubmitPayload
) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/resubmit`,
    {
      method: 'POST',
      body: payload,
    }
  );
}

export async function getPoApprovalHistoryApi(poId: string) {
  return apiClient<import('../types/procurement').POApprovalHistoryResponse>(
    `/api/purchase-orders/${poId}/approval-history`,
    {
      method: 'GET',
    }
  );
}

// ---------------------------------------------------------------------------
// Phase 6.4: PO PDF Generation, Dispatch, Delivery & Supplier Portal Helpers
// ---------------------------------------------------------------------------

export async function generatePoPdfApi(poId: string) {
  return apiClient<import('../types/procurement').PODocumentMetadata>(
    `/api/purchase-orders/${poId}/generate-pdf`,
    { method: 'POST' }
  );
}

export async function listPoDocumentsApi(poId: string) {
  return apiClient<import('../types/procurement').PODocumentMetadata[]>(
    `/api/purchase-orders/${poId}/documents`,
    { method: 'GET' }
  );
}

export async function downloadPoPdfBlobApi(poId: string): Promise<{ blob: Blob; filename: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  const orgId = localStorage.getItem('procureflow_active_org_id');
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (orgId) headers['X-Organization-ID'] = orgId;

  const response = await fetch(`${API_BASE_URL}/api/purchase-orders/${poId}/pdf`, {
    method: 'GET',
    headers,
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errData = await response.json();
      if (errData?.detail) detail = String(errData.detail);
    } catch {
      // ignore non-json
    }
    throw new ApiError(detail, response.status);
  }
  const cd = response.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const blob = await response.blob();
  return { blob, filename: match?.[1] || `PO-${poId.slice(0, 8)}.pdf` };
}

export async function dispatchPoApi(poId: string) {
  return apiClient<import('../types/procurement').PODispatchActionResponse>(
    `/api/purchase-orders/${poId}/dispatch`,
    { method: 'POST' }
  );
}

export async function retryPoDispatchApi(poId: string) {
  return apiClient<import('../types/procurement').PODispatchActionResponse>(
    `/api/purchase-orders/${poId}/dispatch/retry`,
    { method: 'POST' }
  );
}

export async function reconcilePoDispatchApi(
  poId: string,
  payload: import('../types/procurement').PODispatchReconcilePayload
) {
  return apiClient<import('../types/procurement').PODispatchActionResponse>(
    `/api/purchase-orders/${poId}/dispatch/reconcile`,
    { method: 'POST', body: payload }
  );
}

export async function getPoDispatchHistoryApi(poId: string) {
  return apiClient<import('../types/procurement').PODispatchHistoryResponse>(
    `/api/purchase-orders/${poId}/dispatch-history`,
    { method: 'GET' }
  );
}

export async function confirmPoDeliveryApi(
  poId: string,
  payload: import('../types/procurement').POConfirmDeliveryPayload = {}
) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/confirm-delivery`,
    { method: 'POST', body: payload }
  );
}

export async function cancelPoApi(
  poId: string,
  payload: import('../types/procurement').POCancelPayload
) {
  return apiClient<import('../types/procurement').BackendPurchaseOrderResponse>(
    `/api/purchase-orders/${poId}/cancel`,
    { method: 'POST', body: payload }
  );
}

export async function getPoExecutionOverviewApi(poId: string) {
  return apiClient<import('../types/procurement').POExecutionOverviewResponse>(
    `/api/purchase-orders/${poId}/shipment`,
    { method: 'GET' }
  );
}

// Public Token-Gated Supplier PO Portal (never sends buyer JWT or X-Organization-ID)
export async function getSupplierPoPortalApi(token: string) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalPOResponse>(
    `/api/supplier/po/${encodeURIComponent(token)}`,
    { method: 'GET' }
  );
}

export async function downloadSupplierPoPdfBlobApi(token: string): Promise<{ blob: Blob; filename: string }> {
  const response = await fetch(`${API_BASE_URL}/api/supplier/po/${encodeURIComponent(token)}/pdf`, {
    method: 'GET',
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errData = await response.json();
      if (errData?.detail) detail = String(errData.detail);
    } catch {
      // ignore non-json
    }
    throw new ApiError(detail, response.status);
  }
  const cd = response.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const blob = await response.blob();
  return { blob, filename: match?.[1] || 'purchase_order.pdf' };
}

export async function acknowledgeSupplierPoApi(
  token: string,
  payload: { supplier_reference?: string; comments?: string } = {}
) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalAcknowledgementSummary>(
    `/api/supplier/po/${encodeURIComponent(token)}/acknowledge`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function raiseIssueSupplierPoApi(
  token: string,
  payload: { reason: string; supplier_reference?: string; comments?: string }
) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalAcknowledgementSummary>(
    `/api/supplier/po/${encodeURIComponent(token)}/raise-issue`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }
  );
}

export async function submitSupplierShipmentApi(token: string, formData: FormData) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalShipmentSummary>(
    `/api/supplier/po/${encodeURIComponent(token)}/shipment`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

export async function submitSupplierDeliveryReportApi(token: string, formData: FormData) {
  return publicPortalFetch<import('../types/procurement').SupplierPortalDeliverySummary>(
    `/api/supplier/po/${encodeURIComponent(token)}/delivery-report`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

// ---------------------------------------------------------------------------
// Phase 7: Procurement Intelligence & Operational Insights API Helpers
// ---------------------------------------------------------------------------

export interface AnalyticsQueryParams {
  preset?: string;
  start_date?: string;
  end_date?: string;
  currency?: string;
  category?: string;
  status?: string;
  sort_by?: string;
  sort_dir?: 'asc' | 'desc';
  page?: number;
  page_size?: number;
}

export async function getAnalyticsOverviewApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').AnalyticsOverviewResponse>(
    `/api/analytics/overview`,
    { method: 'GET', params: params as any }
  );
}

export async function getSpendAnalysisApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').SpendAnalysisResponse>(
    `/api/analytics/spend`,
    { method: 'GET', params: params as any }
  );
}

export async function getSupplierPerformanceApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').SupplierPerformanceResponse>(
    `/api/analytics/suppliers`,
    { method: 'GET', params: params as any }
  );
}

export async function getQuotationIntelligenceApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').QuotationIntelligenceResponse>(
    `/api/analytics/quotations`,
    { method: 'GET', params: params as any }
  );
}

export async function getCycleTimeAnalysisApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').CycleTimeAnalysisResponse>(
    `/api/analytics/cycle-times`,
    { method: 'GET', params: params as any }
  );
}

export async function getOperationalBottlenecksApi() {
  return apiClient<import('../types/procurement').BottlenecksResponse>(
    `/api/analytics/bottlenecks`,
    { method: 'GET' }
  );
}

export async function getReportsCatalogApi(params: AnalyticsQueryParams = {}) {
  return apiClient<import('../types/procurement').ReportsCatalogResponse>(
    `/api/analytics/reports`,
    { method: 'GET', params: params as any }
  );
}

export async function downloadAnalyticsCsvApi(
  reportType: string,
  params: AnalyticsQueryParams = {}
): Promise<{ blob: Blob; filename: string }> {
  const { data: sessionData } = await supabase.auth.getSession();
  const token = sessionData?.session?.access_token;
  const orgId = localStorage.getItem('procureflow_active_org_id');
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (orgId) headers['X-Organization-ID'] = orgId;

  const sp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') sp.append(k, String(v));
  });
  const qs = sp.toString();
  const url = `${API_BASE_URL}/api/analytics/export/${encodeURIComponent(reportType)}${qs ? `?${qs}` : ''}`;
  const response = await fetch(url, { method: 'GET', headers });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const errData = await response.json();
      if (errData?.detail) detail = String(errData.detail);
    } catch {
      // ignore non-json
    }
    throw new ApiError(detail, response.status);
  }
  const cd = response.headers.get('content-disposition') || '';
  const match = cd.match(/filename="([^"]+)"/i);
  const blob = await response.blob();
  return { blob, filename: match?.[1] || `procureflow-${reportType}.csv` };
}
