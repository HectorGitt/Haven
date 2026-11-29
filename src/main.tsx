import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './styles.css';
import App from './App';
import { VerifyPage } from './components/VerifyPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalPage } from './components/LegalPage';
import { startMonitoring } from './services/monitoring';

startMonitoring();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('[HarvestSafe] Service worker registration warning:', err);
    });
  });
}

// Buyers scanning a crate QR land on /verify/{id}: a read-only page, not the grower app.
const verifyMatch = window.location.pathname.match(/^\/verify\/([a-z0-9]{8,64})\/?$/i);
const legalMatch = window.location.pathname.match(/^\/(privacy|terms)\/?$/);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      {verifyMatch ? (
        <VerifyPage passportId={verifyMatch[1]} />
      ) : legalMatch ? (
        <LegalPage page={legalMatch[1] as 'privacy' | 'terms'} />
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </StrictMode>
);
