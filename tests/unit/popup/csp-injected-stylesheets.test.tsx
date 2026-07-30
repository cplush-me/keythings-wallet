import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger
} from '@keythings/extension-ui';

/**
 * Extension pages run under `style-src 'self'` (see the content_security_policy
 * in apps/extension/src/manifest-data.ts). Chrome blocks any <style> element, so
 * a component that injects one renders unstyled and logs
 * "Applying inline style violates ... style-src 'self'".
 *
 * Radix reaches react-remove-scroll — which appends a <style> through
 * react-style-singleton — only for its *modal* variants:
 *   - react-menu:   `RemoveScroll` is used only when disableOutsideScroll, which
 *                   MenuRootContentModal sets and MenuRootContentNonModal does not.
 *   - react-dialog: `RemoveScroll` lives inside DialogOverlayImpl, and
 *                   DialogOverlay returns null unless context.modal.
 *
 * So `modal={false}` is a real mitigation rather than a hopeful one, and this
 * asserts that at runtime instead of trusting the reading above. The canary
 * cases pin that the assertion is not vacuous: drop `modal={false}` and a
 * stylesheet really does appear.
 */

const headStyleCount = (): number => document.head.querySelectorAll('style').length;

/** Styles appended to <head> while `ui` is mounted. */
const injectedStyleCount = (ui: React.ReactElement): number => {
	const before = headStyleCount();
	render(ui);
	return (headStyleCount() - before);
};

afterEach(() => {
	cleanup();
});

describe('CSP: shared primitives must not inject a stylesheet', () => {
	it('DropdownMenu with modal={false} injects nothing — the messaging context menu', () => {
		const injected = injectedStyleCount(
			<DropdownMenu modal={false} open>
				<DropdownMenuTrigger>open</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Delete</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		);

		expect(injected).toBe(0);
	});

	it('Dialog with modal={false} injects nothing — the delete confirmation', () => {
		const injected = injectedStyleCount(
			<Dialog modal={false} open>
				<DialogContent>
					<DialogTitle>Delete message</DialogTitle>
				</DialogContent>
			</Dialog>
		);

		expect(injected).toBe(0);
	});

	it('canary: the same DropdownMenu in modal mode does inject one', () => {
		const injected = injectedStyleCount(
			<DropdownMenu modal open>
				<DropdownMenuTrigger>open</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>Delete</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		);

		expect(injected).toBeGreaterThan(0);
	});

	it('canary: the same Dialog in modal mode does inject one', () => {
		const injected = injectedStyleCount(
			<Dialog modal open>
				<DialogContent>
					<DialogTitle>Delete message</DialogTitle>
				</DialogContent>
			</Dialog>
		);

		expect(injected).toBeGreaterThan(0);
	});
});
