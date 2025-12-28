import { z } from 'zod';
import { secureLogger } from './secure-logger';
export const SETTINGS_STORAGE_KEY = 'keeta.settings';

export type WalletSettings = {
	autoLockMinutes: number;
	requirePasswordPerTransaction: boolean;
	theme: WalletTheme;
	language: WalletLanguage;
	fontFamily: WalletFontFamily;
	defaultLayout: WalletDefaultLayout;
	hideMessageTransactions: boolean;
};

export type WalletTheme = 'dark' | 'dawn';
export type WalletLanguage = 'en' | 'es' | 'fr' | 'de';
export type WalletFontFamily = 'roboto' | 'mono' | 'rounded';
export type WalletDefaultLayout = 'popup' | 'sidepanel';

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
	autoLockMinutes: 5,
	requirePasswordPerTransaction: false,
	theme: 'dawn',
	language: 'en',
	fontFamily: 'roboto',
	defaultLayout: 'popup',
	hideMessageTransactions: true
};

type SettingsStoragePayload = {
	[SETTINGS_STORAGE_KEY]?: WalletSettings;
};

const WalletSettingsSchema = z.object({
	autoLockMinutes: z.coerce.number().int().positive(),
	requirePasswordPerTransaction: z.coerce.boolean(),
	theme: z.enum(['dark', 'dawn']).default('dawn'),
	language: z.enum(['en', 'es', 'fr', 'de']).default('en'),
	fontFamily: z.enum(['roboto', 'rounded', 'mono']).default('roboto'),
	defaultLayout: z.enum(['popup', 'sidepanel']).default('popup'),
	hideMessageTransactions: z.coerce.boolean().default(true)
});

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const normalizeSettings = (stored: unknown): WalletSettings => {
	const base = isRecord(stored) ? stored : {};
	// Migration: "midnight" theme was replaced by "dark"
	if (base.theme === 'midnight') {
		base.theme = 'dark';
	}
	if (base.theme === 'light') {
		base.theme = 'dawn';
	}
	const merged = { ...DEFAULT_WALLET_SETTINGS, ...base };
	const parsed = WalletSettingsSchema.safeParse(merged);
	if (!parsed.success) {
		secureLogger.warn('Invalid wallet settings detected, falling back to defaults.', parsed.error);
		return ({ ...DEFAULT_WALLET_SETTINGS });
	}
	const fontFamily = parsed.data.fontFamily === 'rounded' ? 'roboto' : parsed.data.fontFamily;
	return ({ ...parsed.data, fontFamily });
};

export async function getWalletSettings(): Promise<WalletSettings> {
	try {
		const result = await chrome.storage.local.get<SettingsStoragePayload>([SETTINGS_STORAGE_KEY]);
		const stored = result[SETTINGS_STORAGE_KEY];
		return (normalizeSettings(stored));
	} catch (error) {
		secureLogger.warn('Failed to load wallet settings:', error);
		return ({ ...DEFAULT_WALLET_SETTINGS });
	}
}

export async function saveWalletSettings(
	updates: Partial<WalletSettings>
): Promise<WalletSettings> {
	const current = await getWalletSettings();
	const merged = { ...current, ...updates };
	const next = normalizeSettings(merged);

	await chrome.storage.local.set({
		[SETTINGS_STORAGE_KEY]: next
	});

	return (next);
}
