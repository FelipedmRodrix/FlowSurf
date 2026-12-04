import React from 'react';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Clean up any stale service worker cache from older builds that could serve a white screen on GitHub Pages
const SW_CLEAN_VERSION = 'fortalsurf_sw_clean_v6';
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
        if (key.startsWith('fortalsurf_forecast_') || key.startsWith('fortalsurf_overview_')) {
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
        <div className="min-h-screen bg-[#041d29] text-white flex flex-col items-center justify-center p-6 text-center">
          <h1 className="text-xl font-bold mb-2">
            FortalSurf — Atualizando dados da página
          </h1>
          <p className="text-sm text-sky-200 mb-4 max-w-md">
            Limpamos o cache antigo do navegador para carregar a nova versão da
            previsão de 30 dias.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-5 py-2.5 rounded-xl bg-teal-500 text-slate-950 font-bold text-sm hover:bg-teal-400 cursor-pointer"
          >
            Recarregar FortalSurf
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
