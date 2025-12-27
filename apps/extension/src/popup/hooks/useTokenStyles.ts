import { useEffect } from 'react';

/**
 * Token styles hook - now a no-op since token.css is bundled with main styles.
 *
 * Previously this hook dynamically loaded token.css via inline style injection,
 * which violated CSP `style-src 'self'` policy in Chrome extensions.
 *
 * The token.css file is now imported directly in styles.css, so all styles
 * are bundled together and loaded via a proper <link> element.
 */

let tokenStylesLoaded = false;

export const ensureTokenStyles = (): Promise<void> => {
	// Token styles are now bundled with main CSS - no dynamic loading needed
	tokenStylesLoaded = true;
	return (Promise.resolve());
};

export const useTokenStyles = (enabled: boolean): void => {
	useEffect(() => {
		if (enabled && !tokenStylesLoaded) {
			tokenStylesLoaded = true;
		}
	}, [enabled]);
};
