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
