import React from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Clean up any stale service worker cache from older builds so iOS PWA always gets latest layout
const SW_CLEAN_VERSION = 'flowsurf_sw_clean_v9';
try {
  if (
    typeof window !== 'undefined' &&
    localStorage.getItem(SW_CLEAN_VERSION) !== 'done'
  ) {
    localStorage.setItem(SW_CLEAN_VERSION, 'done');
    if ('caches' in window) {
      caches
        .keys()
        .then((keys) => {
          keys.forEach((k) => {
            if (k.includes('workbox') || k.includes('precache')) {
              caches.delete(k);
            }
          });
        })
        .catch(() => {});
    }
  }
} catch {
  // ignore storage errors
}

// Automatically reload once when a newly deployed Service Worker takes control on mobile PWA
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  let hasReloadedForSw = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hasReloadedForSw) return;
    hasReloadedForSw = true;
    window.location.reload();
  });
}

// Register Service Worker safely
try {
  registerSW({
    immediate: true,
    onRegisterError(err) {
      console.warn('PWA SW registration skipped:', err);
    },
  });
} catch (err) {
  console.warn('PWA SW registration skipped:', err);
}

class RootErrorBoundary extends React.Component<
  {children: React.ReactNode},
  {hasError: boolean; errorMsg: string}
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, errorMsg: ''};
  }

  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      errorMsg: error?.message || 'Erro inesperado ao renderizar.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('RootErrorBoundary caught error:', error);
    try {
      // Clear potentially corrupted forecast cache keys so reload starts fresh
      Object.keys(localStorage).forEach((key) => {
        if (
          key.startsWith('flowsurf_forecast_') ||
          key.startsWith('flowsurf_overview_') ||
          key.startsWith('fortalsurf_forecast_') ||
          key.startsWith('fortalsurf_overview_')
        ) {
          localStorage.removeItem(key);
        }
      });
    } catch {
      // ignore
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#18191c] text-white flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-xl font-bold mb-2">
            FlowSurf — Atualizando dados da página
          </h1>
          <p className="text-sm text-zinc-300 mb-4 max-w-md">
            Limpamos o cache antigo do navegador para carregar a nova versão da
            previsão de 30 dias.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-zinc-200 text-zinc-950 font-bold text-sm hover:bg-white cursor-pointer"
          >
            Recarregar FlowSurf
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
