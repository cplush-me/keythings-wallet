import '@testing-library/jest-dom/vitest';
import 'whatwg-fetch';
import { TextDecoder, TextEncoder } from 'util';
import { vi } from 'vitest';

// vi is already declared globally by vitest

declare global {
  // eslint-disable-next-line no-var -- Bun runtime available in tests when running under Bun
  var Bun:
    | {
        write(path: string, data: string): Promise<unknown>;
      }
    | undefined;
}

// Make vi available globally
type GlobalWithVi = typeof globalThis & { vi: typeof vi };
(globalThis as GlobalWithVi).vi = vi;

// Polyfill for crypto operations that might be missing in Node.js
import { webcrypto } from 'crypto';
import { sha3_256 } from '@noble/hashes/sha3.js';

// Ensure crypto is available globally
if (!globalThis.crypto) {
  globalThis.crypto = webcrypto as Crypto;
}

// Add sha3-256 support to crypto.subtle
if (globalThis.crypto && globalThis.crypto.subtle) {
  const subtle = globalThis.crypto.subtle as SubtleCrypto & { digest: SubtleCrypto['digest'] };
  const originalDigest = subtle.digest.bind(subtle);
  subtle.digest = function(algorithm: string | Algorithm, data: BufferSource) {
    const algorithmName = typeof algorithm === 'string' ? algorithm : algorithm.name;
    if (typeof algorithmName === 'string' && algorithmName.toLowerCase() === 'sha3-256') {
      // Use @noble/hashes for sha3-256
      const dataArray = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
      const hash = sha3_256.create().update(dataArray).digest();
      return Promise.resolve(hash.buffer);
    }
    // Fall back to original digest for other algorithms
    return originalDigest(algorithm, data);
  } as SubtleCrypto['digest'];
}

if (typeof globalThis.atob === 'undefined') {
  globalThis.atob = (data: string): string => Buffer.from(data, 'base64').toString('binary');
}

if (typeof globalThis.btoa === 'undefined') {
  globalThis.btoa = (data: string): string => Buffer.from(data, 'binary').toString('base64');
}

if (typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = TextEncoder as typeof globalThis.TextEncoder;
}

if (typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = TextDecoder as typeof globalThis.TextDecoder;
}

// Minimal in-memory IndexedDB mock to keep secure-store and dapp-request-store quiet in tests
if (typeof globalThis.indexedDB === 'undefined') {
  type Request<T = unknown> = {
    result?: T;
    error?: Error | null;
    onsuccess?: (event: { target: Request<T> }) => void;
    onerror?: () => void;
    onupgradeneeded?: (event: { target: { result: Database } }) => void;
  };

  type Store = Map<string, unknown>;
  type Database = {
    objectStoreNames: { contains: (name: string) => boolean };
    createObjectStore: (name: string) => void;
    transaction: (_name: string, _mode?: IDBTransactionMode) => {
      objectStore: () => {
        get: (key: string) => Request<unknown>;
        put: (value: { [key: string]: unknown }) => Request<unknown>;
        delete: (key: string) => Request<unknown>;
      };
    };
  };

  const stores = new Map<string, Store>();

  const ensureStore = (name: string): Store => {
    if (!stores.has(name)) {
      stores.set(name, new Map());
    }
    return stores.get(name)!;
  };

  const makeRequest = <T = unknown>(fn: (req: Request<T>) => void): Request<T> => {
    const req: Request<T> = { error: null };
    queueMicrotask(() => fn(req));
    return req;
  };

  const open = (_name: string, _version?: number): Request<IDBDatabase> => {
    const request = makeRequest<IDBDatabase>((req) => {
      const db: Database = {
        objectStoreNames: {
          contains: (storeName: string) => stores.has(storeName)
        },
        createObjectStore: (storeName: string) => {
          ensureStore(storeName);
          return {
            createIndex: () => undefined
          };
        },
        transaction: (storeName: string) => {
          const store = ensureStore(storeName);
          return {
            objectStore: () => ({
              get: (key: string) =>
                makeRequest((getReq) => {
                  getReq.result = store.get(key);
                  getReq.onsuccess?.({ target: getReq });
                }),
              put: (value: { [key: string]: unknown }) =>
                makeRequest((putReq) => {
                  const key =
                    (value.keyId as string | undefined) ??
                    (value.id as string | undefined) ??
                    (value.key as string | undefined) ??
                    `${Date.now()}-${Math.random()}`;
                  store.set(key, value);
                  putReq.result = undefined;
                  putReq.onsuccess?.({ target: putReq });
                }),
              delete: (key: string) =>
                makeRequest((delReq) => {
                  store.delete(key);
                  delReq.result = undefined;
                  delReq.onsuccess?.({ target: delReq });
                })
            })
          };
        }
      };

      req.result = db as unknown as IDBDatabase;
      req.onupgradeneeded?.({ target: { result: db } });
      req.onsuccess?.({ target: req });
    });

    return request;
  };

  globalThis.indexedDB = { open } as unknown as IDBFactory;
}

// Default chrome runtime mock to suppress noisy warnings in tests
if (typeof globalThis.chrome === 'undefined') {
  const noopAsync = async () => undefined;
  const storageArea = {
    get: async () => ({}),
    set: noopAsync,
    remove: noopAsync
  };

  const chromeStub = {
    runtime: {
      id: 'test-extension',
      onMessage: { addListener: () => undefined },
      sendMessage: (_message: unknown, callback?: (response: unknown) => void) => {
        const defaultState = {
          session: null,
          lockTimeoutMs: 0,
          hasMnemonic: false,
          hasUnlockedSeed: false
        };
        let response: unknown = { ok: true };
        if (typeof _message === 'object' && _message !== null && 'type' in _message) {
          const type = (_message as { type?: string }).type;
          if (type === 'keeta:session:get-state') {
            response = { ok: true, state: defaultState };
          } else if (type === 'keeta:session:get-secrets') {
            response = { ok: true, state: defaultState, secrets: { mnemonic: null, unlockedSeed: null } };
          }
        }
        if (callback) {
          queueMicrotask(() => callback(response));
        }
        return undefined;
      },
      lastError: undefined
    },
    storage: {
      local: storageArea,
      session: storageArea
    },
    alarms: {
      clear: async () => true,
      create: () => undefined,
      onAlarm: { addListener: () => undefined }
    },
    action: {
      openPopup: noopAsync
    },
    tabs: {
      query: async () => [],
      update: noopAsync,
      sendMessage: noopAsync,
      onRemoved: { addListener: () => undefined }
    },
    windows: {
      getAll: async () => [],
      update: async () => ({} as chrome.windows.Window),
      create: async () => ({ id: 1 } as chrome.windows.Window),
      get: async () => ({ id: 1 } as chrome.windows.Window),
      onRemoved: { addListener: () => undefined }
    }
  } as unknown as typeof chrome;

  (globalThis as Record<string, unknown>).chrome = chromeStub;
  // Some libraries reference global.chrome directly
  (global as unknown as Record<string, unknown>).chrome = chromeStub;
}
