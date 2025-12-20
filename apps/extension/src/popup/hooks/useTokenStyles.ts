import { useEffect } from 'react';
import { secureLogger } from '~/lib/secure-logger';

const TOKEN_STYLE_ELEMENT_ID = 'keythings-token-page-styles';
let tokenStylesPromise: Promise<void> | null = null;

const injectTokenStyles = (cssText: string): void => {
	if (typeof document === 'undefined') {
		return;
	}

	const existing = document.getElementById(TOKEN_STYLE_ELEMENT_ID);
	if (existing) {
		if (!existing.textContent && cssText) {
			existing.textContent = cssText;
		}
		return;
	}

	const style = document.createElement('style');
	style.id = TOKEN_STYLE_ELEMENT_ID;
	style.textContent = cssText;
	document.head.append(style);
};

export const ensureTokenStyles = (): Promise<void> => {
	if (!tokenStylesPromise) {
		tokenStylesPromise = import('../styles/pages/token.css?inline')
			.then((module) => {
				const cssText = typeof module.default === 'string' ? module.default : '';
				if (cssText) {
					injectTokenStyles(cssText);
				}
			})
			.catch((error: unknown) => {
				tokenStylesPromise = null;
				secureLogger.error('[TokenStyles] Failed to load token styles chunk', error);
			});
	}
	return (tokenStylesPromise);
};

export const useTokenStyles = (enabled: boolean): void => {
	useEffect(() => {
		if (enabled) {
			void ensureTokenStyles();
		}
	}, [enabled]);
};
