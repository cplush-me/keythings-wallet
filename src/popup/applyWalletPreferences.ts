import type {
  WalletFontFamily,
  WalletSettings,
  WalletTheme
} from '~/lib/settings';

type AppearanceSettings = Pick<WalletSettings, 'theme' | 'language' | 'fontFamily'>;

// eslint-disable-next-line @typescript-eslint/consistent-indexed-object-style -- Union type cannot be used as index signature
const FONT_FAMILY_STACKS: Record<WalletFontFamily, string> = {
  roboto: "'Roboto', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  rounded: "'Roboto', system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
  mono: "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"
};

const resolveTheme = (theme: WalletTheme): WalletTheme =>
  theme === 'light' || theme === 'midnight' || theme === 'dawn' ? theme : 'dawn';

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
  root.classList.add('keeta-theme');
  root.dataset.theme = resolvedTheme;
  root.dataset.language = appearance.language;

  const fontStack = FONT_FAMILY_STACKS[appearance.fontFamily] ?? FONT_FAMILY_STACKS.roboto;
  const monoStack = appearance.fontFamily === 'mono' ? fontStack : FONT_FAMILY_STACKS.mono;

  root.style.setProperty('--font-sans', fontStack);
  root.style.setProperty('--font-mono', monoStack);
  root.style.fontFamily = fontStack;

  document.documentElement.lang = appearance.language as string;
};

export const walletFontFamilyStacks = FONT_FAMILY_STACKS;
