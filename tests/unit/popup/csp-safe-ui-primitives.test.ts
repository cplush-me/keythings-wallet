import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * Extension pages run under `style-src 'self'` — see the
 * content_security_policy in apps/extension/src/manifest-data.ts. Chrome blocks
 * any <style> element there, so a primitive that injects one renders unstyled
 * and logs "Applying inline style violates ... style-src 'self'".
 *
 * Radix splits into two groups, verified against its source and asserted at
 * runtime by csp-injected-stylesheets.test.tsx:
 *
 *  - No escape hatch. react-select renders a <style> via
 *    dangerouslySetInnerHTML *and* always mounts react-remove-scroll;
 *    react-scroll-area renders one unconditionally. Neither can be made safe,
 *    so they are banned outright.
 *
 *  - Modal-gated. dialog and menu reach react-remove-scroll only through their
 *    modal variants (menu uses RemoveScroll only when disableOutsideScroll;
 *    DialogOverlay returns null unless context.modal). Both default to
 *    modal: true in Radix, so a call site has to opt out explicitly. Popover
 *    already defaults to modal: false, so it only has to not opt back in.
 *
 * React's `style` prop is unaffected throughout — it writes through CSSOM,
 * which style-src does not police. Use FieldSelect.tsx for dropdowns.
 */

/** Banned outright: these inject a stylesheet no matter how they are used. */
const NO_ESCAPE_HATCH = ['Select', 'ScrollArea'] as const;

/** Default to modal: true, so every root usage must opt out. */
const MUST_DISABLE_MODAL = ['Dialog', 'DropdownMenu', 'Sheet'] as const;

/** Default to modal: false, so a root usage must not turn it back on. */
const MUST_NOT_ENABLE_MODAL = ['Popover'] as const;

const UI_SPECIFIERS = ['@keythings/extension-ui', '~/shared/ui'] as const;

const EXTENSION_SRC = resolve(__dirname, '../../../apps/extension/src');

const collectSourceFiles = (directory: string): string[] => {
	const found: string[] = [];
	for (const entry of readdirSync(directory, { withFileTypes: true })) {
		const entryPath = join(directory, entry.name);
		if (entry.isDirectory()) {
			found.push(...collectSourceFiles(entryPath));
			continue;
		}
		if (/\.tsx?$/.test(entry.name)) {
			found.push(entryPath);
		}
	}
	return (found);
};

const posixPath = (filePath: string): string =>
	relative(EXTENSION_SRC, filePath).split(/[/\\]/).join('/');

/** Named bindings a source file pulls from the shared UI package. */
const importedUiBindings = (source: string): string[] => {
	const specifiers = UI_SPECIFIERS.map((specifier) =>
		specifier.replace(/[/\\^$*+?.()|[\]{}]/g, String.raw`\$&`)
	).join('|');
	const pattern = new RegExp(
		String.raw`import\s+(?:type\s+)?\{([\s\S]*?)\}\s*from\s*['"](?:${specifiers})['"]`,
		'g'
	);

	const bindings: string[] = [];
	for (const match of source.matchAll(pattern)) {
		const clause = match[1];
		if (clause === undefined) {
			continue;
		}
		for (const rawBinding of clause.split(',')) {
			// `type Foo`, `Foo as Bar` → the name resolved from the package is `Foo`.
			const name = rawBinding.replace(/^\s*type\s+/, '').split(/\s+as\s+/)[0]?.trim();
			if (name !== undefined && name !== '') {
				bindings.push(name);
			}
		}
	}
	return (bindings);
};

/**
 * The opening tag starting at `startIndex`, ending at the first `>` outside any
 * brace. Attribute values contain `>` themselves — `onOpenChange={(open) => …}`
 * — so tracking brace depth is what keeps the tag from being cut short.
 */
const openingTagAt = (source: string, startIndex: number): string => {
	let depth = 0;
	for (let index = startIndex; index < source.length; index += 1) {
		const character = source[index];
		if (character === '{') {
			depth += 1;
		} else if (character === '}') {
			depth -= 1;
		} else if (character === '>' && depth === 0) {
			return (source.slice(startIndex, index + 1));
		}
	}
	return (source.slice(startIndex));
};

/** Opening tags for `<Component` used as a JSX root (not `<ComponentContent`). */
const rootTags = (source: string, component: string): string[] => {
	const pattern = new RegExp(String.raw`<${component}(?=[\s/>])`, 'g');
	return ([...source.matchAll(pattern)]
		.map((match) => match.index)
		.filter((index): index is number => index !== undefined)
		.map((index) => openingTagAt(source, index)));
};

describe('extension pages only render CSP-safe UI primitives', () => {
	const sources = collectSourceFiles(EXTENSION_SRC).map((filePath) => ({
		path: posixPath(filePath),
		text: readFileSync(filePath, 'utf8')
	}));

	it('finds extension sources to scan', () => {
		expect(sources.length).toBeGreaterThan(0);
	});

	it('imports no primitive that always injects a stylesheet', () => {
		const offenders: string[] = [];

		for (const source of sources) {
			for (const binding of importedUiBindings(source.text)) {
				const banned = NO_ESCAPE_HATCH.find((prefix) => binding.startsWith(prefix));
				if (banned !== undefined) {
					offenders.push(`${source.path} imports ${binding}`);
				}
			}
		}

		expect(offenders).toEqual([]);
	});

	it('opts every modal-defaulting primitive out of modal mode', () => {
		const offenders: string[] = [];

		for (const source of sources) {
			for (const component of MUST_DISABLE_MODAL) {
				for (const tag of rootTags(source.text, component)) {
					if (!tag.includes('modal={false}')) {
						offenders.push(`${source.path}: <${component}> is missing modal={false}`);
					}
				}
			}
		}

		expect(offenders).toEqual([]);
	});

	it('never turns modal mode back on where it defaults off', () => {
		const offenders: string[] = [];

		for (const source of sources) {
			for (const component of MUST_NOT_ENABLE_MODAL) {
				for (const tag of rootTags(source.text, component)) {
					// A bare `modal` or `modal={true}`; `modal={false}` is fine.
					if (/\bmodal\b(?!=\{false\})/.test(tag)) {
						offenders.push(`${source.path}: <${component}> enables modal mode`);
					}
				}
			}
		}

		expect(offenders).toEqual([]);
	});
});
