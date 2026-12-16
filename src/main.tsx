import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __kinetikUpdateSW?: (reloadPage?: boolean) => Promise<void>;
  }
}

if ('serviceWorker' in navigator) {
  const updateSW = registerSW({
    immediate: true,
    onOfflineReady() {
      window.dispatchEvent(new CustomEvent('kinetik:pwa-offline-ready'));
    },
    onNeedRefresh() {
      window.dispatchEvent(new CustomEvent('kinetik:pwa-need-refresh'));
    },
    onRegisterError(err) {
      console.warn('Service worker registration skipped/failed:', err);
    },
  });
  window.__kinetikUpdateSW = updateSW;
}

createRoot(document.getElementById('root')!).render(<App />);
