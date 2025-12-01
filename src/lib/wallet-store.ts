import { secureLogger } from './secure-logger';
export type WalletMeta = {
  id: string;
  name: string;
  address: string;
  network?: string;
};

const LIST_KEY = 'keeta.wallets.v1';
const ACTIVE_KEY = 'keeta.wallet.activeId';

type WalletListStoragePayload = { [LIST_KEY]?: unknown };
type ActiveWalletStoragePayload = { [ACTIVE_KEY]?: unknown };

type LocalStorageArea = chrome.storage.LocalStorageArea;

declare const browser: { storage?: { local?: LocalStorageArea }} | undefined;

const getLocalStorageArea = (): LocalStorageArea | null => {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return(chrome.storage.local);
  }

	if (browser?.storage?.local) {
		return(browser.storage.local);
	}

	return(null);
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normaliseWalletMeta = (candidate: unknown): WalletMeta | null => {
  if (!isRecord(candidate)) {
    return(null);
  }

  const id = isNonEmptyString(candidate.id) ? candidate.id.trim() : null;
  const name = isNonEmptyString(candidate.name) ? candidate.name.trim() : null;

  if (!id || !name) {
    return(null);
  }

  const address = isNonEmptyString(candidate.address) ? candidate.address.trim() : null;
  if (!address) {
    return(null);
  }

  const wallet: WalletMeta = { id, name, address };

  if (isNonEmptyString(candidate.network)) {
    wallet.network = candidate.network.trim();
  }

  return(wallet);
};

export async function loadWallets(): Promise<WalletMeta[]> {
  const storage = getLocalStorageArea();
  if (!storage) {
    secureLogger.warn('Wallet storage is unavailable; returning empty wallet list.');
    return([]);
  }

  try {
    const obj = await storage.get<WalletListStoragePayload>(LIST_KEY);
    const storedList = obj[LIST_KEY];

    if (!Array.isArray(storedList)) {
      return([]);
    }

    return(storedList
      .map((entry) => normaliseWalletMeta(entry))
      .filter((entry): entry is WalletMeta => entry !== null));
  } catch (error) {
    secureLogger.warn('Failed to load wallet metadata from storage:', error);
    return([]);
  }
}

export async function saveWallets(list: WalletMeta[]): Promise<void> {
  const storage = getLocalStorageArea();
  if (!storage) {
    throw(new Error('Wallet storage is unavailable'));
  }

  await storage.set({ [LIST_KEY]: list });
}

export async function getActiveId(): Promise<string | null> {
  const storage = getLocalStorageArea();
  if (!storage) {
    secureLogger.warn('Wallet storage is unavailable; returning no active wallet id.');
    return(null);
  }

  try {
    const obj = await storage.get<ActiveWalletStoragePayload>(ACTIVE_KEY);
    const value = obj[ACTIVE_KEY];
    return(isNonEmptyString(value) ? value.trim() : null);
  } catch (error) {
    secureLogger.warn('Failed to read active wallet id from storage:', error);
    return(null);
  }
}

export async function setActiveId(id: string | null): Promise<void> {
  const storage = getLocalStorageArea();
  if (!storage) {
    throw(new Error('Wallet storage is unavailable'));
  }

  if (id === null) {
    await storage.remove(ACTIVE_KEY);
  } else {
    await storage.set({ [ACTIVE_KEY]: id });
  }
}

