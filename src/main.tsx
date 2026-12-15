import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initPWAInstallCapture } from './lib/pwaInstall';
import { initAppUpdater } from './lib/appUpdater';
import AppUpdateBanner from './components/shared/AppUpdateBanner';
import { Toaster } from '@/components/ui/sonner';

// Capture PWA install prompt globally as early as possible
initPWAInstallCapture();
// Initialize hybrid app update detector & Service Worker lifecycle
initAppUpdater();

if (typeof document !== 'undefined' && window.location.pathname.startsWith('/admin')) {
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', '/manifest-admin.webmanifest');
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', 'Marina Op.');
}

// Suppress benign sandboxed Vite WebSocket warning events so they do not trigger unhandled rejection overlays
if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason?.message || String(reason || '');
    if (msg.includes('WebSocket') || msg.includes('websocket') || msg.includes('vite')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  window.addEventListener('error', (event) => {
    const msg = event.message || '';
    if (msg.includes('WebSocket') || msg.includes('websocket') || msg.includes('vite')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  });

  // Prevent iOS Safari pinch-zoom gesture events without blocking vertical scroll or rapid taps
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });

  // Global fetch interceptor to automatically attach authorization header
  const { fetch: originalFetch } = window;
  window.fetch = async (resource, config) => {
    const url = typeof resource === 'string'
      ? resource
      : resource instanceof URL
        ? resource.toString()
        : resource.url;

    if (url.startsWith('/api/') && !url.includes('/api/auth/')) {
      const newConfig = { ...(config || {}) };
      const headers = { ...(newConfig.headers || {}) } as Record<string, string>;

      // Clean up invalid Bearer null / Bearer undefined headers
      for (const k of Object.keys(headers)) {
        if (k.toLowerCase() === 'authorization') {
          const val = headers[k];
          if (!val || val === 'Bearer null' || val === 'Bearer undefined' || val === 'Bearer ') {
            delete headers[k];
          }
        }
      }

      const isClientAllowedRoute = url.startsWith('/api/client/') || 
                                   url.startsWith('/api/financeiro/asaas-status/') ||
                                   url.startsWith('/api/financeiro/transacoes/') ||
                                   url.startsWith('/api/financeiro/fatura/');

      const hasAuth = Object.keys(headers).some(k => k.toLowerCase() === 'authorization');
      const isProxyWithServiceAccount = url.startsWith('/api/calendar-proxy/') && headers['Authorization'] === 'Bearer service_account_active';

      if (!hasAuth || isProxyWithServiceAccount) {
        const adminToken = localStorage.getItem('admin_token');
        const clientToken = localStorage.getItem('client_token') || (window as any).__CLIENT_TOKEN__;

        const token = isClientAllowedRoute ? (clientToken || adminToken) : adminToken;
        if (token && token !== 'null' && token !== 'undefined') {
          headers['Authorization'] = `Bearer ${token}`;
        }
      }
      newConfig.headers = headers;
      const authHeaderKey = Object.keys(headers).find(k => k.toLowerCase() === 'authorization');
      const usedToken = authHeaderKey ? headers[authHeaderKey]?.replace(/^Bearer\s+/i, '') : null;

      const response = await originalFetch(resource, newConfig);
      if (response.status === 401) {
        if (isClientAllowedRoute) {
          // Apenas invalida a sessão do cliente se a rota principal (/api/client/me) rejeitar o token ATUALMENTE ativo
          if (url.startsWith('/api/client/me')) {
            const currentClientToken = localStorage.getItem('client_token') || (window as any).__CLIENT_TOKEN__;
            if (usedToken && (!currentClientToken || usedToken === currentClientToken)) {
              localStorage.removeItem('client_token');
              localStorage.removeItem('client_data');
              localStorage.removeItem('client_data_cache');
              delete (window as any).__CLIENT_TOKEN__;
              window.dispatchEvent(new CustomEvent('client-auth-expired'));
            }
          }
        } else {
          localStorage.removeItem('admin_token');
          localStorage.removeItem('admin_username');
          window.dispatchEvent(new CustomEvent('auth-expired'));
        }
      }
      return response;
    }

    const response = await originalFetch(resource, config);
    return response;
  };
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppUpdateBanner />
    <App />
    <Toaster position="bottom-right" richColors closeButton />
  </StrictMode>,
);
