import { secureLogger } from './secure-logger';
export type WalletMeta = {
  id: string;
  name: string;
  address: string;
  network?: string;
};

const LIST_KEY = 'keeta.wallets.v1';
const ACTIVE_KEY = 'keeta.wallet.activeId';

type WalletListStoragePayload = Partial<{ [key: typeof LIST_KEY]: unknown }>;
type ActiveWalletStoragePayload = Partial<{ [key: typeof ACTIVE_KEY]: unknown }>;

type LocalStorageArea = chrome.storage.LocalStorageArea;

const getLocalStorageArea = (): LocalStorageArea | null => {
  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    return(chrome.storage.local);
  }

  const globalBrowser = (globalThis as typeof globalThis & {
    browser?: { storage?: { local?: LocalStorageArea }};
  }).browser;

  return(globalBrowser?.storage?.local ?? null);
};

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const normaliseWalletMeta = (candidate: unknown): WalletMeta | null => {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return(null);
  }

  const record = candidate as { [key: string]: unknown };
  const id = isNonEmptyString(record.id) ? record.id.trim() : null;
  const name = isNonEmptyString(record.name) ? record.name.trim() : null;

  if (!id || !name) {
    return(null);
  }

  const address = isNonEmptyString(record.address) ? record.address.trim() : null;
  if (!address) {
    return(null);
  }

  const wallet: WalletMeta = { id, name, address };

  if (isNonEmptyString(record.network)) {
    wallet.network = record.network.trim();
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

