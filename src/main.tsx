import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary/ErrorBoundary';
import { ErrorToast } from './components/ErrorBoundary/ErrorToast';
import { LanguageProvider } from './utils/i18n';

const rootEl = document.getElementById('root');
if (!rootEl) {
  document.body.innerHTML = '<h1>Root element not found. Please refresh the page.</h1>';
} else {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary label="Initialization">
        <LanguageProvider>
          <App />
        </LanguageProvider>
      </ErrorBoundary>
      <ErrorToast />
    </StrictMode>
  );
}

if ('serviceWorker' in navigator && !('Capacitor' in window)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
