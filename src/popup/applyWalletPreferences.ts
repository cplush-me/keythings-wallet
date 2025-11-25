import type {
  WalletFontFamily,
  WalletSettings,
  WalletTheme,
} from '~/lib/settings';

type AppearanceSettings = Pick<WalletSettings, 'theme' | 'language' | 'fontFamily'>;

const FONT_FAMILY_STACKS: Record<WalletFontFamily, string> = {
  inter: "'Inter', system-ui, -apple-system, 'SF Pro Text', 'SF Pro Display', 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  roboto: "'Roboto', 'Inter', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  rounded: "'Roboto', 'Inter', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
};

const resolveTheme = (theme: WalletTheme): WalletTheme =>
  theme === 'light' || theme === 'midnight' || theme === 'dawn' || theme === 'brutalist' ? theme : 'dark';

export const applyWalletPreferencesToDom = (
  container: HTMLElement | null,
  appearance: AppearanceSettings,
): void => {
  if (typeof document === 'undefined') {
    return;
  }

  const root = container ?? document.getElementById('root');
  if (!root) {
    return;
  }

  const resolvedTheme = resolveTheme(appearance.theme);
  root.classList.add('keeta-theme');
  root.dataset.theme = resolvedTheme;
  root.dataset.language = appearance.language;

  const fontStack = FONT_FAMILY_STACKS[appearance.fontFamily] ?? FONT_FAMILY_STACKS.inter;
  const monoStack = appearance.fontFamily === 'mono' ? fontStack : FONT_FAMILY_STACKS.mono;

  root.style.setProperty('--font-sans', fontStack);
  root.style.setProperty('--font-mono', monoStack);
  root.style.fontFamily = fontStack;

  document.documentElement.lang = appearance.language as string;
};

export const walletFontFamilyStacks = FONT_FAMILY_STACKS;
