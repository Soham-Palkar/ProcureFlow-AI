import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useOrganization } from '../../hooks/useOrganization';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ProtectedRouteProps {
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children }) => {
  const { user, loading: authLoading } = useAuth();
  const {
    memberships,
    loading: orgLoading,
    initialized: orgInitialized,
    error: orgError,
    retryLoadOrganizations,
  } = useOrganization();
  const location = useLocation();

  // 1. Wait for Supabase session restoration
  if (authLoading) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
        <p className="text-[14px] font-medium text-secondary">Securing workspace session...</p>
      </div>
    );
  }

  // 2. Unauthenticated -> redirect to login
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 3. Authenticated: Wait for organization membership initialization
  if (orgLoading || !orgInitialized) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
        <p className="text-[14px] font-medium text-secondary">Loading workspace...</p>
      </div>
    );
  }

  // 4. API or Network error loading organizations -> show error with retry, NOT onboarding!
  if (orgError) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4">
        <div className="bg-surface-container-lowest p-6 rounded-2xl border border-error-container max-w-md w-full text-center space-y-4 shadow-sm">
          <div className="w-12 h-12 rounded-full bg-error-container/40 text-error flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-on-surface">Unable to load workspace</h2>
          <p className="text-xs text-error">{orgError}</p>
          <div className="flex gap-3 justify-center pt-2">
            <button
              onClick={() => retryLoadOrganizations()}
              className="px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-surface-container-high text-on-surface text-xs font-semibold rounded-lg hover:bg-surface-container cursor-pointer"
            >
              Refresh Page
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 5. User genuinely has no organizations -> redirect to onboarding setup
  if (memberships.length === 0 && location.pathname !== '/onboarding/organization') {
    return <Navigate to="/onboarding/organization" replace />;
  }

  // 6. User already has organizations -> redirect away from onboarding setup to dashboard
  if (memberships.length > 0 && location.pathname === '/onboarding/organization') {
    return <Navigate to="/app" replace />;
  }

  return <>{children}</>;
};
