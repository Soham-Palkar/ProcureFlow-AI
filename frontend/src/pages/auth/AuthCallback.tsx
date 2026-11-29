import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';

export const AuthCallback: React.FC = () => {
  const navigate = useNavigate();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    // Primary handler: listen for SIGNED_IN / PASSWORD_RECOVERY events.
    // After an OAuth redirect, Supabase exchanges the code/token from the URL
    // hash/query params asynchronously. We must NOT call getSession() eagerly
    // before this exchange completes — it may return null and we'd navigate away
    // before the session is established, causing a re-auth loop.
    let navigated = false;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (navigated) return;

      if (event === 'SIGNED_IN' && session) {
        navigated = true;
        subscription.unsubscribe();
        navigate('/app', { replace: true });
      } else if (event === 'PASSWORD_RECOVERY') {
        navigated = true;
        subscription.unsubscribe();
        navigate('/reset-password', { replace: true });
      } else if (event === 'SIGNED_OUT') {
        navigated = true;
        subscription.unsubscribe();
        navigate('/login', { replace: true });
      }
    });

    // Fallback: if a session already exists (e.g. page refresh on /auth/callback),
    // the onAuthStateChange INITIAL_SESSION event fires synchronously with it.
    // This covers that case automatically — no extra getSession() call needed.

    // Safety timeout: if nothing happens after 10 s, show an error
    const timeout = setTimeout(() => {
      if (!navigated) {
        setErrorMessage('Authentication timed out. Please try signing in again.');
        subscription.unsubscribe();
      }
    }, 10000);

    return () => {
      subscription.unsubscribe();
      clearTimeout(timeout);
    };
  }, [navigate]);

  if (errorMessage) {
    return (
      <div className="min-h-screen bg-surface flex flex-col items-center justify-center p-4">
        <div className="bg-surface-container-lowest p-6 rounded-2xl border border-error-container max-w-md w-full text-center">
          <h2 className="text-lg font-bold text-on-surface mb-2">Authentication Failed</h2>
          <p className="text-xs text-error mb-4">{errorMessage}</p>
          <button
            onClick={() => navigate('/login', { replace: true })}
            className="px-4 py-2 bg-primary text-on-primary text-xs font-semibold rounded-lg hover:bg-primary-container"
          >
            Return to Login
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface flex flex-col items-center justify-center space-y-4">
      <div className="w-10 h-10 border-3 border-primary/20 border-t-primary rounded-full animate-spin" />
      <p className="text-[14px] font-medium text-secondary">Completing OAuth exchange...</p>
    </div>
  );
};
