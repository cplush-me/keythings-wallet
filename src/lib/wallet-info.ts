import { secureLogger } from './secure-logger';
const WALLETS_KEY = 'keeta.wallets.v1';
const ACTIVE_WALLET_ID_KEY = 'keeta.wallet.activeId';

type StoredWalletRecord = {
  id?: unknown;
  name?: unknown;
};

type WalletStorageShape = {
  [WALLETS_KEY]?: unknown;
  [ACTIVE_WALLET_ID_KEY]?: unknown;
};

const isChromeStorageAvailable = (): chrome.storage.LocalStorageArea | null => {
  const storageObj = typeof chrome !== 'undefined' ? chrome.storage : undefined;
  if (!storageObj?.local) {
    return(null);
  }
  return(storageObj.local);
};

const normaliseWalletRecord = (candidate: unknown): { id: string; name: string } | null => {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return(null);
  }
  const record = candidate as StoredWalletRecord;
  const id = typeof record.id === 'string' ? record.id : null;
  const nameValue = typeof record.name === 'string' ? record.name : null;
  if (!id) {
    return(null);
  }
  return({
    id,
    name: nameValue && nameValue.trim().length > 0 ? nameValue.trim() : 'Account 1'
  });
};

export const getActiveWalletName = async (): Promise<string> => {
  const storage = isChromeStorageAvailable();
  if (!storage) {
    return('Account 1');
  }

  try {
    const data = await storage.get<WalletStorageShape>([WALLETS_KEY, ACTIVE_WALLET_ID_KEY]);
    const walletsRaw = data[WALLETS_KEY];
    const activeId = typeof data[ACTIVE_WALLET_ID_KEY] === 'string' ? (data[ACTIVE_WALLET_ID_KEY]) : null;

    if (!Array.isArray(walletsRaw) || !activeId) {
      return('Account 1');
    }

    const wallets = walletsRaw
      .map((entry) => normaliseWalletRecord(entry))
      .filter((entry): entry is { id: string; name: string } => entry !== null);

    const active = wallets.find((wallet) => wallet.id === activeId);
    return(active?.name ?? wallets[0]?.name ?? 'Account 1');
  } catch (error) {
    secureLogger.warn('Failed to load wallet name from storage', error);
    return('Account 1');
  }
};
