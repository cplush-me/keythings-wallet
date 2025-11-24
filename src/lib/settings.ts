import { secureLogger } from './secure-logger';
export const SETTINGS_STORAGE_KEY = 'keeta.settings';

export type WalletSettings = {
  autoLockMinutes: number;
  requirePasswordPerTransaction: boolean;
  allowUnlockedSeedPersistence: boolean;
};

export const DEFAULT_WALLET_SETTINGS: WalletSettings = {
  autoLockMinutes: 5,
  requirePasswordPerTransaction: false,
  allowUnlockedSeedPersistence: false,
};

type SettingsStoragePayload = {
  [SETTINGS_STORAGE_KEY]?: WalletSettings;
};

export async function getWalletSettings(): Promise<WalletSettings> {
  try {
    const result = await chrome.storage.local.get<SettingsStoragePayload>([SETTINGS_STORAGE_KEY]);
    const stored = result[SETTINGS_STORAGE_KEY];
    if (!stored) {
      return { ...DEFAULT_WALLET_SETTINGS };
    }

    const autoLockMinutes = Number(stored.autoLockMinutes);
    const requirePasswordPerTransaction = Boolean(stored.requirePasswordPerTransaction);
    const allowUnlockedSeedPersistence = Boolean(stored.allowUnlockedSeedPersistence);

    return {
      autoLockMinutes: Number.isFinite(autoLockMinutes) && autoLockMinutes > 0
        ? autoLockMinutes
        : DEFAULT_WALLET_SETTINGS.autoLockMinutes,
      requirePasswordPerTransaction,
      allowUnlockedSeedPersistence,
    };
  } catch (error) {
    secureLogger.warn('Failed to load wallet settings:', error);
    return { ...DEFAULT_WALLET_SETTINGS };
  }
}

export async function saveWalletSettings(
  updates: Partial<WalletSettings>
): Promise<WalletSettings> {
  const current = await getWalletSettings();
  const next: WalletSettings = {
    ...current,
    ...updates,
  };

  // Ensure minutes are always a positive integer fallback
  if (!Number.isFinite(next.autoLockMinutes) || next.autoLockMinutes <= 0) {
    next.autoLockMinutes = DEFAULT_WALLET_SETTINGS.autoLockMinutes;
  }

  next.requirePasswordPerTransaction = Boolean(next.requirePasswordPerTransaction);
  next.allowUnlockedSeedPersistence = Boolean(next.allowUnlockedSeedPersistence);

  await chrome.storage.local.set({
    [SETTINGS_STORAGE_KEY]: next,
  });

  return next;
}
