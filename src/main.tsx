import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register Service Worker for offline PWA support (safe on any host/subpath)
try {
  registerSW({immediate: true});
} catch (err) {
  console.warn('PWA SW registration skipped:', err);
}

createRoot(document.getElementById('root')!).render(<App />);
