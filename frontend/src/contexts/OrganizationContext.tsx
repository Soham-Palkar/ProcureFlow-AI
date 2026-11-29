import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { apiClient, ApiError } from '../lib/api-client';

export interface OrganizationInfo {
  id: string;
  name: string;
  slug: string;
  industry: string | null;
  company_size: string | null;
  country: string | null;
  created_at?: string | null;
}

export interface UserMembership {
  membership_id: string;
  role: 'owner' | 'admin' | 'procurement_manager' | 'requester' | 'approver' | 'viewer';
  joined_at: string | null;
  organization: OrganizationInfo;
}

interface OrganizationContextType {
  memberships: UserMembership[];
  selectedOrg: OrganizationInfo | null;
  currentRole: string | null;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  switchOrganization: (orgId: string) => void;
  createOrganization: (data: {
    name: string;
    industry?: string;
    company_size?: string;
    country?: string;
  }) => Promise<OrganizationInfo>;
  refreshOrganizations: () => Promise<void>;
  retryLoadOrganizations: () => Promise<void>;
}

const OrganizationContext = createContext<OrganizationContextType | undefined>(undefined);

const ACTIVE_ORG_STORAGE_KEY = 'procureflow_active_org_id';

export const OrganizationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<OrganizationInfo | null>(null);
  const [currentRole, setCurrentRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Track the user ID for which memberships were fetched
  const fetchedForUserId = useRef<string | null>(null);

  const fetchMemberships = useCallback(async () => {
    // 1. If auth is still loading, wait! Do NOT mark initialized or change state
    if (authLoading) {
      return;
    }

    // 2. If auth has completed and user is not authenticated
    if (!user?.id) {
      setMemberships([]);
      setSelectedOrg(null);
      setCurrentRole(null);
      setLoading(false);
      setInitialized(true);
      setError(null);
      fetchedForUserId.current = null;
      return;
    }

    // 3. User is authenticated.
    // Skip if we already successfully fetched for this user ID
    if (fetchedForUserId.current === user.id) {
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const data: UserMembership[] = await apiClient('/api/organizations/me');
      const validMemberships = Array.isArray(data) ? data : [];
      setMemberships(validMemberships);
      fetchedForUserId.current = user.id;

      if (validMemberships.length > 0) {
        const savedOrgId = localStorage.getItem(ACTIVE_ORG_STORAGE_KEY);
        const matched = validMemberships.find((m) => m.organization.id === savedOrgId);
        const active = matched || validMemberships[0];

        setSelectedOrg(active.organization);
        setCurrentRole(active.role);
        localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, active.organization.id);
      } else {
        setSelectedOrg(null);
        setCurrentRole(null);
        localStorage.removeItem(ACTIVE_ORG_STORAGE_KEY);
      }
    } catch (err: any) {
      console.error('Failed to load user organizations:', err);
      // DO NOT clear memberships or treat an error as "0 organizations"!
      // Set the error so ProtectedRoute can present a Retry option rather than redirecting to Onboarding.
      const errMsg = err?.message || 'Failed to load organization memberships.';
      setError(errMsg);

      // If hard 401, allow refetch if session recovers
      if (err instanceof ApiError && err.status === 401) {
        fetchedForUserId.current = null;
      }
    } finally {
      setLoading(false);
      setInitialized(true);
    }
  }, [user?.id, authLoading]);

  useEffect(() => {
    if (!authLoading) {
      fetchMemberships();
    }
  }, [authLoading, user?.id, fetchMemberships]);

  const switchOrganization = (orgId: string) => {
    const matched = memberships.find((m) => m.organization.id === orgId);
    if (matched) {
      setSelectedOrg(matched.organization);
      setCurrentRole(matched.role);
      localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, matched.organization.id);
    }
  };

  const createOrganization = async (data: {
    name: string;
    industry?: string;
    company_size?: string;
    country?: string;
  }): Promise<OrganizationInfo> => {
    const res = await apiClient<{
      message: string;
      organization: OrganizationInfo;
      role: string;
    }>('/api/organizations/', {
      method: 'POST',
      body: data,
    });

    // Invalidate guard and fetch fresh memberships
    fetchedForUserId.current = null;
    await fetchMemberships();
    localStorage.setItem(ACTIVE_ORG_STORAGE_KEY, res.organization.id);
    setSelectedOrg(res.organization);
    setCurrentRole(res.role);
    return res.organization;
  };

  const refreshOrganizations = async () => {
    fetchedForUserId.current = null;
    await fetchMemberships();
  };

  const retryLoadOrganizations = async () => {
    fetchedForUserId.current = null;
    setInitialized(false);
    await fetchMemberships();
  };

  return (
    <OrganizationContext.Provider
      value={{
        memberships,
        selectedOrg,
        currentRole,
        loading,
        initialized,
        error,
        switchOrganization,
        createOrganization,
        refreshOrganizations,
        retryLoadOrganizations,
      }}
    >
      {children}
    </OrganizationContext.Provider>
  );
};

export const useOrganization = () => {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error('useOrganization must be used within an OrganizationProvider');
  }
  return context;
};
