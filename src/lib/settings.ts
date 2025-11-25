import { z } from 'zod';
import { secureLogger } from './secure-logger';
export const SETTINGS_STORAGE_KEY = 'keeta.settings';

export type WalletSettings = {
  autoLockMinutes: number;
  requirePasswordPerTransaction: boolean;
  allowUnlockedSeedPersistence: boolean;
  theme: WalletTheme;
  language: WalletLanguage;
  fontFamily: WalletFontFamily;
};

export type WalletTheme = 'dark' | 'light' | 'midnight' | 'dawn' | 'brutalist';
export type WalletLanguage = 'en' | 'es' | 'fr' | 'de';
export type WalletFontFamily = 'inter' | 'roboto' | 'mono' | 'rounded';

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  autoLockMinutes: 5,
  requirePasswordPerTransaction: false,
  allowUnlockedSeedPersistence: false,
  theme: 'dark',
  language: 'en',
  fontFamily: 'inter',
};

type SettingsStoragePayload = {
  [SETTINGS_STORAGE_KEY]?: WalletSettings;
};

const WalletSettingsSchema = z.object({
  autoLockMinutes: z.coerce.number().int().positive(),
  requirePasswordPerTransaction: z.coerce.boolean(),
  allowUnlockedSeedPersistence: z.coerce.boolean(),
  theme: z.enum(['dark', 'light', 'midnight', 'dawn', 'brutalist']).default('dark'),
  language: z.enum(['en', 'es', 'fr', 'de']).default('en'),
  fontFamily: z.enum(['inter', 'roboto', 'rounded', 'mono']).default('inter'),
});

const normalizeSettings = (stored: unknown): WalletSettings => {
  const merged = { ...DEFAULT_WALLET_SETTINGS, ...(stored as Record<string, unknown>) };
  const parsed = WalletSettingsSchema.safeParse(merged);
  if (!parsed.success) {
    secureLogger.warn('Invalid wallet settings detected, falling back to defaults.', parsed.error);
    return { ...DEFAULT_WALLET_SETTINGS };
  }
  const fontFamily = parsed.data.fontFamily === 'rounded' ? 'roboto' : parsed.data.fontFamily;
  return { ...parsed.data, fontFamily };
};

export async function getWalletSettings(): Promise<WalletSettings> {
  try {
    const result = await chrome.storage.local.get<SettingsStoragePayload>([SETTINGS_STORAGE_KEY]);
    const stored = result[SETTINGS_STORAGE_KEY];
    return normalizeSettings(stored);
  } catch (error) {
    secureLogger.warn('Failed to load wallet settings:', error);
    return { ...DEFAULT_WALLET_SETTINGS };
  }
}

export async function saveWalletSettings(
  updates: Partial<WalletSettings>
): Promise<WalletSettings> {
  const current = await getWalletSettings();
  const merged = { ...current, ...updates };
  const next = normalizeSettings(merged);

  await chrome.storage.local.set({
    [SETTINGS_STORAGE_KEY]: next,
  });

  return next;
}
