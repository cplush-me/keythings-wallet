import { z } from 'zod';
import { secureLogger } from './secure-logger';
import { generateSecureIdentifier } from './secure-random';

export type ResolverRecord = {
  id: string;
  name: string;
  address: string;
  tradeableTokens?: string[];
  note?: string;
  createdAt: string;
  updatedAt?: string;
};

const RESOLVERS_KEY = 'keeta.resolvers.v1';

type StoredResolversShape = {
  [RESOLVERS_KEY]?: unknown;
};

const ResolverRecordSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  address: z.string().min(1),
  tradeableTokens: z.array(z.string().min(1)).optional(),
  note: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string().optional()
});

const isChromeStorageAvailable = (): chrome.storage.LocalStorageArea | null => {
  const storageObj = typeof chrome !== 'undefined' ? chrome.storage : undefined;
  if (!storageObj?.local) {
    return(null);
  }
  return(storageObj.local);
};

const readResolversRaw = async (): Promise<ResolverRecord[]> => {
  const storage = isChromeStorageAvailable();
  if (!storage) {
    return([]);
  }

  try {
    const data = await storage.get<StoredResolversShape>(RESOLVERS_KEY);
    const rawList = Array.isArray(data[RESOLVERS_KEY]) ? data[RESOLVERS_KEY] : [];
    if (!Array.isArray(rawList)) {
      return([]);
    }

    const resolvers: ResolverRecord[] = [];

    for (const entry of rawList) {
      const parsed = ResolverRecordSchema.safeParse(entry);
      if (!parsed.success) {
        continue;
      }

      const tradeableTokens = Array.isArray(parsed.data.tradeableTokens)
        ? parsed.data.tradeableTokens
            .map((value) => (typeof value === 'string' ? value.trim() : ''))
            .filter((value) => value.length > 0)
        : undefined;

      const noteRaw = parsed.data.note?.trim();
      const note = noteRaw && noteRaw.length > 0 ? noteRaw : undefined;

      const normalised: ResolverRecord = {
        ...parsed.data,
        name: parsed.data.name.trim(),
        address: parsed.data.address.trim(),
        note,
        tradeableTokens
      };

      resolvers.push(normalised);
    }

    return(resolvers);
  } catch (error) {
    secureLogger.warn('Failed to read resolvers from storage', error);
    return([]);
  }
};

const saveResolvers = async (resolvers: ResolverRecord[]): Promise<void> => {
  const storage = isChromeStorageAvailable();
  if (!storage) {
    return;
  }

  try {
    await storage.set({ [RESOLVERS_KEY]: resolvers });
  } catch (error) {
    secureLogger.warn('Failed to persist resolvers to storage', error);
    throw(error);
  }
};

export const getResolvers = async (): Promise<ResolverRecord[]> => await readResolversRaw();

export const addResolver = async (input: {
  name: string;
  address: string;
  note?: string;
  tradeableTokens?: string[];
}): Promise<ResolverRecord> => {
  const resolvers = await readResolversRaw();
  const now = new Date().toISOString();

  const tradeableTokens = Array.isArray(input.tradeableTokens)
    ? input.tradeableTokens
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter((value) => value.length > 0)
    : undefined;

  const noteRaw = input.note?.trim();
  const note = noteRaw && noteRaw.length > 0 ? noteRaw : undefined;

  const resolver: ResolverRecord = {
    id: generateSecureIdentifier('resolver', 12),
    name: input.name.trim(),
    address: input.address.trim(),
    note,
    tradeableTokens,
    createdAt: now,
    updatedAt: now
  };

  resolvers.push(resolver);
  await saveResolvers(resolvers);
  return(resolver);
};

export const updateResolver = async (
  id: string,
  updates: Partial<Pick<ResolverRecord, 'name' | 'address' | 'note' | 'tradeableTokens'>>
): Promise<ResolverRecord | null> => {
  const resolvers = await readResolversRaw();
  const index = resolvers.findIndex((resolver) => resolver.id === id);
  if (index === -1) {
    return(null);
  }

  const existing = resolvers[index];
  const next: ResolverRecord = {
    ...existing,
    ...('name' in updates && updates.name ? { name: updates.name.trim() } : {}),
    ...('address' in updates && updates.address ? { address: updates.address.trim() } : {}),
    ...('note' in updates
      ? {
          note: (() => {
            const raw = updates.note;
            if (typeof raw !== 'string') {return(undefined);}
            const trimmed = raw.trim();
            return(trimmed.length > 0 ? trimmed : undefined);
          })()
        }
      : {}),
    ...('tradeableTokens' in updates
      ? {
          tradeableTokens: Array.isArray(updates.tradeableTokens)
            ? updates.tradeableTokens
                ?.map((value) => (typeof value === 'string' ? value.trim() : ''))
                .filter((value) => value.length > 0)
            : undefined
        }
      : {}),
    updatedAt: new Date().toISOString()
  };

  resolvers[index] = next;
  await saveResolvers(resolvers);
  return(next);
};

export const removeResolver = async (id: string): Promise<boolean> => {
  const resolvers = await readResolversRaw();
  const next = resolvers.filter((resolver) => resolver.id !== id);
  if (next.length === resolvers.length) {
    return(false);
  }

  await saveResolvers(next);
  return(true);
};
