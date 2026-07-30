import { Schema, Either } from 'effect';
import { secureLogger } from './secure-logger';
export const SETTINGS_STORAGE_KEY = 'keeta.settings';

export type WalletSettings = {
	autoLockMinutes: number;
	requirePasswordPerTransaction: boolean;
	theme: WalletTheme;
	language: WalletLanguage;
	fontFamily: WalletFontFamily;
	defaultLayout: WalletDefaultLayout;
	/** Off routes every message send through a transaction-style confirmation. */
	messagingAutoSend: boolean;
};

export type WalletTheme = 'dark' | 'dawn';
export type WalletLanguage = 'en' | 'es' | 'fr' | 'de';
export type WalletFontFamily = 'inter' | 'roboto' | 'mono';
export type WalletDefaultLayout = 'popup' | 'sidepanel';

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
	autoLockMinutes: 5,
	requirePasswordPerTransaction: false,
	theme: 'dawn',
	language: 'en',
	fontFamily: 'inter',
	defaultLayout: 'popup',
	messagingAutoSend: true
};

type SettingsStoragePayload = {
	[SETTINGS_STORAGE_KEY]?: WalletSettings;
};

const WalletSettingsSchema = Schema.Struct({
	autoLockMinutes: Schema.Number.pipe(Schema.int(), Schema.greaterThan(0)),
	requirePasswordPerTransaction: Schema.Boolean,
	theme: Schema.optional(Schema.Union(Schema.Literal('dark'), Schema.Literal('dawn'))),
	language: Schema.optional(Schema.Union(Schema.Literal('en'), Schema.Literal('es'), Schema.Literal('fr'), Schema.Literal('de'))),
	fontFamily: Schema.optional(Schema.Union(Schema.Literal('inter'), Schema.Literal('roboto'), Schema.Literal('mono'))),
	defaultLayout: Schema.optional(Schema.Union(Schema.Literal('popup'), Schema.Literal('sidepanel'))),
	messagingAutoSend: Schema.optional(Schema.Boolean)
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
	const parsed = Schema.validateEither(WalletSettingsSchema)(merged);
	if (Either.isLeft(parsed)) {
		secureLogger.warn('Invalid wallet settings detected, falling back to defaults.', parsed.left);
		return ({ ...DEFAULT_WALLET_SETTINGS });
	}
	const data = parsed.right;
	return ({
		autoLockMinutes: data.autoLockMinutes ?? DEFAULT_WALLET_SETTINGS.autoLockMinutes,
		requirePasswordPerTransaction: data.requirePasswordPerTransaction ?? DEFAULT_WALLET_SETTINGS.requirePasswordPerTransaction,
		theme: (data.theme ?? DEFAULT_WALLET_SETTINGS.theme),
		language: (data.language ?? DEFAULT_WALLET_SETTINGS.language),
		fontFamily: (data.fontFamily ?? DEFAULT_WALLET_SETTINGS.fontFamily),
		defaultLayout: (data.defaultLayout ?? DEFAULT_WALLET_SETTINGS.defaultLayout),
		messagingAutoSend: data.messagingAutoSend ?? DEFAULT_WALLET_SETTINGS.messagingAutoSend
	});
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
