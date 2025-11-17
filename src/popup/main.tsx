import React from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import App from './App';
import './styles.css';
import store from './store';
import { recordDiagnosticEvent } from '~/lib/diagnostics';
import { secureLogger } from '~/lib/secure-logger';

const container = document.getElementById('root')!;
const root = createRoot(container);

// Global error logging to capture runtime errors while keeping diagnostics in memory only
window.addEventListener('error', (ev) => {
  try {
    const stack = (ev && ev.error && ev.error.stack) || '';
    const message = ev.message || String(ev);
    const combined = stack ? `${message}\n${stack}` : message;
    recordDiagnosticEvent('error', message, stack || undefined);
     
    secureLogger.error('Global error captured:', combined);
  } catch (error) {
     
    secureLogger.error('Failed to record global error', error);
  }
});

window.addEventListener('unhandledrejection', (ev) => {
  try {
    const reason = ev.reason || ev;
    const message =
      typeof reason === 'string'
        ? reason
        : reason && typeof reason.message === 'string'
        ? reason.message
        : String(reason);
    const stack = reason && typeof reason.stack === 'string' ? reason.stack : undefined;
    const combined = stack ? `${message}\n${stack}` : message;
    recordDiagnosticEvent('unhandledrejection', message, stack);
     
    secureLogger.error('Unhandled rejection captured:', combined);
  } catch (error) {
     
    secureLogger.error('Failed to record unhandled rejection', error);
  }
});

root.render(
  <Provider store={store}>
    <App />
  </Provider>
);

