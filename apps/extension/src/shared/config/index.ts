export const APP_CONFIG = {
	NAME: 'Keeta',
	VERSION: '0.8.0-beta',
	MAX_POPUP_WIDTH: 400,
	MAX_POPUP_HEIGHT: 600
} as const;

/**
 * Path to the popup page inside the packaged extension.
 *
 * This is the path the build actually emits, which mirrors the source tree —
 * it is NOT `src/popup/index.html`. Both `manifest-data.ts` and any runtime
 * caller of `chrome.runtime.getURL` must use this constant, otherwise popup
 * detection silently matches nothing and the standalone-window fallback opens
 * a page that does not exist.
 */
export const POPUP_PAGE_PATH = 'apps/extension/src/popup/index.html';

/** Query flag that makes the popup page render as the side panel. */
export const SIDE_PANEL_VIEW_QUERY = '?view=sidepanel';

/** Path to the popup page when opened as the side panel. */
export const SIDE_PANEL_PAGE_PATH = `${POPUP_PAGE_PATH}${SIDE_PANEL_VIEW_QUERY}`;
