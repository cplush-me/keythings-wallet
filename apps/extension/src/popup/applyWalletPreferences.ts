import type {
	WalletFontFamily,
	WalletSettings,
	WalletTheme
} from '~/lib/settings';

type AppearanceSettings = Pick<WalletSettings, 'theme' | 'language' | 'fontFamily'>;

const FONT_FAMILY_STACKS: { [key in WalletFontFamily]: string } = {
	roboto: "'Roboto', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
	rounded: "'Roboto', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
	mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"
};

const resolveTheme = (theme: WalletTheme): WalletTheme =>
	theme === 'dark' || theme === 'dawn' ? theme : 'dawn';

export const applyWalletPreferencesToDom = (
	container: HTMLElement | null,
	appearance: AppearanceSettings
): void => {
	if (typeof document === 'undefined') {
		return;
	}

	const root = container ?? document.getElementById('root');
	if (!root) {
		return;
	}

	const resolvedTheme = resolveTheme(appearance.theme);
	const fontStack = FONT_FAMILY_STACKS[appearance.fontFamily] ?? FONT_FAMILY_STACKS.roboto;
	const monoStack = appearance.fontFamily === 'mono' ? fontStack : FONT_FAMILY_STACKS.mono;

	const themedTargets = [
		root,
		document.documentElement,
		document.body
	].filter((target): target is HTMLElement => Boolean(target));

	for (const target of themedTargets) {
		target.classList.add('keeta-theme');
		target.dataset.theme = resolvedTheme;
		target.dataset.language = appearance.language;
		target.style.setProperty('--font-sans', fontStack);
		target.style.setProperty('--font-mono', monoStack);
		target.style.fontFamily = fontStack;
	}

	document.documentElement.lang = appearance.language;
};

export const walletFontFamilyStacks = FONT_FAMILY_STACKS;
