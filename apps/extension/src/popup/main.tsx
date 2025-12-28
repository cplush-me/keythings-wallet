// CRITICAL: Import jitless Zod config FIRST before any modules
import '~/lib/zod-config';

import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import './styles.css';

import { DEFAULT_WALLET_SETTINGS, getWalletSettings } from '~/lib/settings';
import { recordDiagnosticEvent } from '~/lib/diagnostics';
import { secureLogger } from '~/lib/secure-logger';
import { applyWalletPreferencesToDom } from './applyWalletPreferences';
import { queryClient } from '~/lib/query-client';

const container = document.getElementById('root')!;
container.classList.add('keeta-theme');
const root = createRoot(container);

const applyDefaultPreferences = () => {
	applyWalletPreferencesToDom(container, DEFAULT_WALLET_SETTINGS);
};

void (async () => {
	try {
		const settings = await getWalletSettings();
		applyWalletPreferencesToDom(container, settings);
	} catch (error) {
		secureLogger.warn('Failed to apply saved preferences; falling back to defaults.', error);
		applyDefaultPreferences();
	}
})();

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
	<QueryClientProvider client={queryClient}>
		<App />
	</QueryClientProvider>
);

