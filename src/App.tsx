import { useCallback, useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { Loader2 } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { LoginView } from './components/LoginView';
import { StaffDashboard } from './components/StaffDashboard';
import { api, setAuthToken } from './lib/api';
import type { AuthSession, SystemStatusResponse } from './types/attendance';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

export default function App() {
  const [status, setStatus] = useState<SystemStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Listen to Tier 1 & Tier 2 Google Maps Platform quota events
  useEffect(() => {
    const handleQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await api.getStatus();
      setStatus(res);
    } catch {
      setStatus(null);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  function handleAuthenticated(nextSession: AuthSession) {
    setAuthToken(nextSession.token);
    setSession(nextSession);
  }

  function handleLogout() {
    setAuthToken('');
    setSession(null);
    refreshStatus();
  }

  const content = loadingStatus ? (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center gap-2.5 text-sm text-slate-600">
      <Loader2 className="w-5 h-5 animate-spin text-sky-600" />
      <span>Loading...</span>
    </div>
  ) : !session ? (
    <LoginView
      status={status}
      onAuthenticated={handleAuthenticated}
      onRefreshStatus={refreshStatus}
    />
  ) : session.user.role === 'admin' ? (
    <AdminDashboard user={session.user} onLogout={handleLogout} />
  ) : (
    <StaffDashboard user={session.user} onLogout={handleLogout} />
  );

  const wrapped = GOOGLE_MAPS_API_KEY ? (
    <APIProvider
      apiKey={GOOGLE_MAPS_API_KEY}
      libraries={['marker']}
      language="en"
      region="IN"
    >
      {content}
    </APIProvider>
  ) : (
    content
  );

  return (
    <>
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {wrapped}
    </>
  );
}
