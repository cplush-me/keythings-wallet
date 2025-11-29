import {
  decryptSeed,
  encryptSeed,
  migrateStoredSecret,
  secureStoreGet,
  secureStoreRemove,
  secureStoreSet,
  type DecryptedSecret,
  type NormalisedStoredSecret,
  type StoredSecret
} from '../lib/secure-store';

const SECURE_STORE_MESSAGE = 'keeta:secure-store:request';
const SECURE_STORE_PING_MESSAGE = 'keeta:secure-store:ping';

type SecureStoreOperation =
  | 'secureStoreGet'
  | 'secureStoreSet'
  | 'secureStoreRemove'
  | 'encryptSeed'
  | 'decryptSeed'
  | 'migrateStoredSecret';

type SecureStoreRequest = {
  type: typeof SECURE_STORE_MESSAGE;
  requestId: string;
  operation: SecureStoreOperation;
  payload: unknown;
};

type StructuredDecryptedSecret = DecryptedSecret & { seed: Uint8Array | number[] };

type StructuredPayloadMap = {
  secureStoreGet: { key: string };
  secureStoreSet: { key: string; secret: StoredSecret };
  secureStoreRemove: { key: string };
  encryptSeed: { seed: Uint8Array | number[]; password: string; mnemonic?: string };
  decryptSeed: { secret: NormalisedStoredSecret; password: string };
  migrateStoredSecret: { key: string; password: string; secret: StructuredDecryptedSecret };
};

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSecureStoreRequest = (value: unknown): value is SecureStoreRequest => {
  if (!isRecord(value)) {
    return(false);
  }

  return(value.type === SECURE_STORE_MESSAGE &&
    typeof value.requestId === 'string' &&
    typeof value.operation === 'string' &&
    typeof value.payload !== 'undefined');
};

type SecureStorePingMessage = { type: typeof SECURE_STORE_PING_MESSAGE };

const isSecureStorePing = (value: unknown): value is SecureStorePingMessage =>
  isRecord(value) && value.type === SECURE_STORE_PING_MESSAGE;

const extensionBaseUrl = chrome.runtime.getURL('');
const extensionOrigin = extensionBaseUrl.endsWith('/')
  ? extensionBaseUrl.slice(0, -1)
  : extensionBaseUrl;

const isTrustedSender = (sender: chrome.runtime.MessageSender | undefined): boolean => {
  if (!sender) {
    // Messages dispatched via chrome.runtime.sendMessage within the same extension context may
    // present an undefined sender. Treat these as trusted to avoid rejecting legitimate requests.
    return(true);
  }

  if (sender.id === chrome.runtime.id) {
    return(true);
  }

  if (typeof sender.origin === 'string' && sender.origin === extensionOrigin) {
    return(true);
  }

  if (typeof sender.url === 'string' && sender.url.startsWith(extensionBaseUrl)) {
    return(true);
  }

  return(false);
};

const toUint8Array = (value: unknown, context: string): Uint8Array => {
  if (value instanceof Uint8Array) {
    return(value);
  }

  if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
    return(new Uint8Array(value.buffer.slice(0)));
  }

  if (Array.isArray(value)) {
    return(Uint8Array.from(value));
  }

  throw(new Error(`Expected ${context} to be a Uint8Array`));
};

const normalisePayload = <T extends SecureStoreOperation>(
  operation: T,
  payload: unknown
): StructuredPayloadMap[T] => {
  if (!isRecord(payload)) {
    throw(new Error('Invalid payload for secure store request'));
  }

  switch (operation) {
    case 'secureStoreGet':
    case 'secureStoreRemove': {
      const { key } = payload as { key?: unknown };
      if (typeof key !== 'string') {
        throw(new Error('Secure store key must be a string'));
      }
      return({ key } as StructuredPayloadMap[T]);
    }
    case 'secureStoreSet': {
      const { key, secret } = payload as { key?: unknown; secret?: unknown };
      if (typeof key !== 'string' || !isRecord(secret)) {
        throw(new Error('Invalid secure store set payload'));
      }
      return({ key, secret: secret as StoredSecret } as StructuredPayloadMap[T]);
    }
    case 'encryptSeed': {
      const { seed, password, mnemonic } = payload as {
        seed?: unknown;
        password?: unknown;
        mnemonic?: unknown;
      };
      if (typeof password !== 'string') {
        throw(new Error('Password must be a string'));
      }
      const seedBytes = toUint8Array(seed, 'seed');
      const normalisedMnemonic = typeof mnemonic === 'string' ? mnemonic : undefined;
      return({ seed: seedBytes, password, mnemonic: normalisedMnemonic } as StructuredPayloadMap[T]);
    }
    case 'decryptSeed': {
      const { secret, password } = payload as { secret?: unknown; password?: unknown };
      if (!isRecord(secret) || typeof password !== 'string') {
        throw(new Error('Invalid decrypt payload'));
      }
      return({ secret: secret as NormalisedStoredSecret, password } as StructuredPayloadMap[T]);
    }
    case 'migrateStoredSecret': {
      const { key, password, secret } = payload as {
        key?: unknown;
        password?: unknown;
        secret?: unknown;
      };
      if (typeof key !== 'string' || typeof password !== 'string' || !isRecord(secret)) {
        throw(new Error('Invalid migrate payload'));
      }
      const decrypted = secret as StructuredDecryptedSecret;
      return({
        key,
        password,
        secret: {
          ...decrypted,
          seed: toUint8Array(decrypted.seed, 'secret.seed')
        }
      } as StructuredPayloadMap[T]);
    }
    default: {
      throw(new Error(`Unsupported secure store operation: ${String(operation)}`));
    }
  }
};

const handleRequest = async (
  operation: SecureStoreOperation,
  payload: StructuredPayloadMap[SecureStoreOperation]
): Promise<unknown> => {
  switch (operation) {
    case 'secureStoreGet': {
      const { key } = payload as StructuredPayloadMap['secureStoreGet'];
      return(await secureStoreGet(key));
    }
    case 'secureStoreSet': {
      const { key, secret } = payload as StructuredPayloadMap['secureStoreSet'];
      await secureStoreSet(key, secret);
      return(undefined);
    }
    case 'secureStoreRemove': {
      const { key } = payload as StructuredPayloadMap['secureStoreRemove'];
      await secureStoreRemove(key);
      return(undefined);
    }
    case 'encryptSeed': {
      const { seed, password, mnemonic } = payload as StructuredPayloadMap['encryptSeed'];
      return(await encryptSeed(new Uint8Array(seed), password, mnemonic));
    }
    case 'decryptSeed': {
      const { secret, password } = payload as StructuredPayloadMap['decryptSeed'];
      return(await decryptSeed(secret, password));
    }
    case 'migrateStoredSecret': {
      const { key, password, secret } = payload as StructuredPayloadMap['migrateStoredSecret'];
      await migrateStoredSecret(key, password, secret as DecryptedSecret);
      return(undefined);
    }
    default: {
      throw(new Error(`Unhandled secure store operation: ${String(operation)}`));
    }
  }
};
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  // Handle test message
  if (message && typeof message === 'object' && 'type' in message && (message as { type: string }).type === 'test-offscreen') {
    sendResponse({ test: 'offscreen document is working' });
    return(false);
  }

  if (isSecureStorePing(message)) {
    if (!isTrustedSender(sender)) {
      sendResponse({ ok: false });
      return(false);
    }

    sendResponse({ ok: true });
    return(false);
  }

  // Handle any other message types
  if (message && typeof message === 'object' && 'type' in message) {
    // Keep handling to preserve compatibility for other message types.
  }

  if (!isSecureStoreRequest(message)) {
    return(false);
  }

  if (!isTrustedSender(sender)) {
    sendResponse({ requestId: message.requestId, ok: false, error: 'unauthorised-sender' });
    return(false);
  }

  let payload: StructuredPayloadMap[SecureStoreOperation];
  try {
    payload = normalisePayload(message.operation, message.payload);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Invalid secure store payload';
    sendResponse({ requestId: message.requestId, ok: false, error: errorMessage });
    return(false);
  }

  void handleRequest(message.operation, payload)
    .then((result) => {
      sendResponse({ requestId: message.requestId, ok: true, result });
    })
    .catch((error: unknown) => {
      const errorMessage = error instanceof Error ? error.message : 'Secure store request failed';
      sendResponse({ requestId: message.requestId, ok: false, error: errorMessage });
    });

  return(true);
});

export {};
