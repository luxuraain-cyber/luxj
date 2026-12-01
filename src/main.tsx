import {useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {AuthProvider} from './context/AuthContext';
import './index.css';

const LUXURAA_APEX_ORIGINS = ['https://www.luxuraa.in', 'https://luxuraa.in'];

function resolveSafeOpenerOrigins(): string[] {
  const origins = new Set<string>([window.location.origin]);
  if (LUXURAA_APEX_ORIGINS.includes(window.location.origin)) {
    for (const allowed of LUXURAA_APEX_ORIGINS) {
      origins.add(allowed);
    }
  }
  return Array.from(origins);
}

function SupabasePopupCallbackBridge() {
  useEffect(() => {
    if (!window.opener) return;
    const payload = {
      type: 'LUXURAA_SUPABASE_OAUTH_RESULT',
      search: window.location.search || '',
      hash: window.location.hash || '',
    };
    for (const targetOrigin of resolveSafeOpenerOrigins()) {
      try {
        window.opener.postMessage(payload, targetOrigin);
      } catch {
        // Ignore non-matching origin
      }
    }
    window.close();
  }, []);

  return (
    <div
      style={{
        fontFamily: 'system-ui, sans-serif',
        background: '#FDF5F2',
        color: '#522B14',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '32px',
        textAlign: 'center',
      }}
    >
      <p>Completing Google sign-in with Luxuraa...</p>
    </div>
  );
}

const normalizedPath = window.location.pathname.replace(/\/+$/, '');
const isPopupCallback = normalizedPath === '/auth/supabase-callback' && Boolean(window.opener);

if (!isPopupCallback && 'serviceWorker' in navigator) {
  registerSW({immediate: true});
}

createRoot(document.getElementById('root')!).render(
  isPopupCallback ? (
    <SupabasePopupCallbackBridge />
  ) : (
    <AuthProvider>
      <App />
    </AuthProvider>
  )
);

