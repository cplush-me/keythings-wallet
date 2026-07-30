import { describe, it, expect } from 'vitest'
import { manifestJson } from '~/manifest-data'
import { POPUP_PAGE_PATH, SIDE_PANEL_PAGE_PATH, SIDE_PANEL_VIEW_QUERY } from '~/shared/config'

/**
 * The background handler resolves the popup with
 * `chrome.runtime.getURL(POPUP_PAGE_PATH)` and then matches that URL against
 * live extension contexts. If the constant and the manifest ever disagree,
 * nothing throws — popup detection just silently matches nothing and the
 * standalone-window fallback opens a page that does not exist.
 *
 * These tests pin the two together so that drift fails the build instead.
 */
describe('popup page path', () => {
	it('matches the manifest action.default_popup', () => {
		expect(manifestJson.action.default_popup).toBe(POPUP_PAGE_PATH)
	})

	it('matches the manifest side_panel.default_path', () => {
		expect(manifestJson.side_panel.default_path).toBe(SIDE_PANEL_PAGE_PATH)
	})

	it('derives the side panel path from the popup path', () => {
		expect(SIDE_PANEL_PAGE_PATH).toBe(`${POPUP_PAGE_PATH}${SIDE_PANEL_VIEW_QUERY}`)
	})

	it('points at the path the build emits, not the source-relative one', () => {
		// The bundle is emitted under apps/extension/src/..., mirroring the
		// source tree. There is no `src/` directory at the root of dist/, so
		// the shorter path resolves to a URL that 404s.
		expect(POPUP_PAGE_PATH).toBe('apps/extension/src/popup/index.html')
		expect(POPUP_PAGE_PATH.startsWith('src/')).toBe(false)
	})

	it('is a relative extension path that getURL can resolve', () => {
		expect(POPUP_PAGE_PATH.startsWith('/')).toBe(false)
		expect(POPUP_PAGE_PATH).toMatch(/\.html$/)
		expect(POPUP_PAGE_PATH).not.toContain('?')
	})
})
