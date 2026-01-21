// CRITICAL: Import jitless Zod config FIRST before any modules

import {
	decryptSeedEffect,
	encryptSeedEffect,
	migrateStoredSecretEffect,
	runSecureStoreEffect,
	secureStoreGetEffect,
	secureStoreRemoveEffect,
	secureStoreSetEffect,
	type DecryptedSecret,
	type NormalisedStoredSecret,
	type StoredSecret
} from '../lib/secure-store';
import { Schema, Either } from 'effect';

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

type SecureStoreRequestAction = {
	[K in SecureStoreOperation]: { operation: K; payload: StructuredPayloadMap[K] }
}[SecureStoreOperation];

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const SecureStoreOperationSchema = Schema.Union(
	Schema.Literal('secureStoreGet'),
	Schema.Literal('secureStoreSet'),
	Schema.Literal('secureStoreRemove'),
	Schema.Literal('encryptSeed'),
	Schema.Literal('decryptSeed'),
	Schema.Literal('migrateStoredSecret')
);

const SecureStoreRequestSchema = Schema.Struct({
	type: Schema.String,
	requestId: Schema.String,
	operation: SecureStoreOperationSchema,
	payload: Schema.Unknown
});

const isSecureStoreRequest = (value: unknown): value is SecureStoreRequest => {
	const result = Schema.decodeUnknownEither(SecureStoreRequestSchema)(value);
	return (Either.isRight(result) && result.right.type === SECURE_STORE_MESSAGE);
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
		return (false);
	}

	if (sender.id !== chrome.runtime.id) {
		return (false);
	}

	// Tab contexts (content scripts / pages)
	if (sender.tab && typeof sender.tab.id === 'number') {
		if (sender.frameId !== undefined && sender.frameId !== 0) {
			return (false);
		}

		if (typeof sender.origin !== 'string' || typeof sender.tab.url !== 'string') {
			return (false);
		}

		try {
			const tabOrigin = new URL(sender.tab.url).origin;
			return (tabOrigin === sender.origin);
		} catch {
			return (false);
		}
	}

	// Extension pages (popup/sidepanel/offscreen)
	if (typeof sender.origin === 'string' && sender.origin === extensionOrigin) {
		return (true);
	}
	if (typeof sender.url === 'string' && sender.url.startsWith(extensionBaseUrl)) {
		return (true);
	}

	return (false);
};

const toUint8Array = (value: unknown, context: string): Uint8Array => {
	if (value instanceof Uint8Array) {
		return (value);
	}

	if (ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer) {
		return (new Uint8Array(value.buffer.slice(0)));
	}

	if (Array.isArray(value)) {
		return (Uint8Array.from(value));
	}

	throw (new Error(`Expected ${context} to be a Uint8Array`));
};

const normalisePayload = (
	operation: SecureStoreOperation,
	payload: unknown
): SecureStoreRequestAction => {
	if (!isRecord(payload)) {
		throw (new Error('Invalid payload for secure store request'));
	}

	switch (operation) {
		case 'secureStoreGet':
		case 'secureStoreRemove': {
			const { key } = payload;
			if (typeof key !== 'string') {
				throw (new Error('Secure store key must be a string'));
			}
			if (operation === 'secureStoreGet') {
				return ({ operation: 'secureStoreGet', payload: { key }});
			}
			return ({ operation: 'secureStoreRemove', payload: { key }});
		}
		case 'secureStoreSet': {
			const { key, secret } = payload;
			if (typeof key !== 'string' || !isRecord(secret)) {
				throw (new Error('Invalid secure store set payload'));
			}
			// Validate with Effect Schema instead of assertion
			const StoredSecretSchema = Schema.Struct({
				saltB64: Schema.String.pipe(Schema.minLength(1)),
				ivB64: Schema.String.pipe(Schema.minLength(1)),
				dataB64: Schema.String.pipe(Schema.minLength(1)),
				version: Schema.optional(Schema.Number.pipe(Schema.int()))
			});
			const secretResult = Schema.decodeUnknownEither(StoredSecretSchema)(secret);
			if (Either.isLeft(secretResult)) {
				throw (new Error('Invalid secret format'));
			}
			const validatedSecret: StoredSecret = secretResult.right;
			return ({ operation: 'secureStoreSet', payload: { key, secret: validatedSecret }});
		}
		case 'encryptSeed': {
			const { seed, password, mnemonic } = payload;
			if (typeof password !== 'string') {
				throw (new Error('Password must be a string'));
			}
			const seedBytes = toUint8Array(seed, 'seed');
			const normalisedMnemonic = typeof mnemonic === 'string' ? mnemonic : undefined;
			return ({ operation: 'encryptSeed', payload: { seed: seedBytes, password, mnemonic: normalisedMnemonic }});
		}
		case 'decryptSeed': {
			const { secret, password } = payload;
			if (!isRecord(secret) || typeof password !== 'string') {
				throw (new Error('Invalid decrypt payload'));
			}
			const NormalisedStoredSecretSchema = Schema.Struct({
				saltB64: Schema.String.pipe(Schema.minLength(1)),
				ivB64: Schema.String.pipe(Schema.minLength(1)),
				dataB64: Schema.String.pipe(Schema.minLength(1)),
				version: Schema.optional(Schema.Number.pipe(Schema.int())),
				legacyMnemonic: Schema.optional(Schema.String)
			});
			const secretResult = Schema.decodeUnknownEither(NormalisedStoredSecretSchema)(secret);
			if (Either.isLeft(secretResult)) {
				throw (new Error('Invalid secret format'));
			}
			const validatedSecret: NormalisedStoredSecret = secretResult.right;
			return ({ operation: 'decryptSeed', payload: { secret: validatedSecret, password }});
		}
		case 'migrateStoredSecret': {
			const { key, password, secret } = payload;
			if (typeof key !== 'string' || typeof password !== 'string' || !isRecord(secret)) {
				throw (new Error('Invalid migrate payload'));
			}
			const StructuredDecryptedSecretSchema = Schema.Struct({
				seed: Schema.Union(Schema.instanceOf(Uint8Array), Schema.Array(Schema.Number)),
				seedHex: Schema.String,
				mnemonic: Schema.optional(Schema.String),
				needsMigration: Schema.Boolean
			});
			const secretResult = Schema.decodeUnknownEither(StructuredDecryptedSecretSchema)(secret);
			if (Either.isLeft(secretResult)) {
				throw (new Error('Invalid decrypted secret format'));
			}
			const decrypted = secretResult.right;
			return ({
				operation: 'migrateStoredSecret',
				payload: {
					key,
					password,
					secret: {
						...decrypted,
						seed: toUint8Array(decrypted.seed, 'secret.seed'),
						mnemonic: decrypted.mnemonic
					}
				}
			});
		}
		default: {
			throw (new Error(`Unsupported secure store operation: ${String(operation)}`));
		}
	}
};

const handleRequest = async (
	request: SecureStoreRequestAction
): Promise<unknown> => {
	switch (request.operation) {
		case 'secureStoreGet': {
			const { key } = request.payload;
			return (await runSecureStoreEffect(secureStoreGetEffect(key)));
		}
		case 'secureStoreSet': {
			const { key, secret } = request.payload;
			await runSecureStoreEffect(secureStoreSetEffect(key, secret));
			return (undefined);
		}
		case 'secureStoreRemove': {
			const { key } = request.payload;
			await runSecureStoreEffect(secureStoreRemoveEffect(key));
			return (undefined);
		}
		case 'encryptSeed': {
			const { seed, password, mnemonic } = request.payload;
			return (await runSecureStoreEffect(encryptSeedEffect(new Uint8Array(seed), password, mnemonic)));
		}
		case 'decryptSeed': {
			const { secret, password } = request.payload;
			return (await runSecureStoreEffect(decryptSeedEffect(secret, password)));
		}
		case 'migrateStoredSecret': {
			const { key, password, secret } = request.payload;
			const DecryptedSecretSchema = Schema.Struct({
				seed: Schema.instanceOf(Uint8Array),
				seedHex: Schema.String,
				mnemonic: Schema.optional(Schema.String),
				needsMigration: Schema.Boolean
			});
			const secretResult = Schema.decodeUnknownEither(DecryptedSecretSchema)(secret);
			if (Either.isLeft(secretResult)) {
				throw (new Error('Invalid decrypted secret format'));
			}
			const decrypted: DecryptedSecret = secretResult.right;
			await runSecureStoreEffect(migrateStoredSecretEffect(key, password, decrypted));
			return (undefined);
		}
		default: {
			const _exhaustiveCheck: never = request;
			throw (new Error(`Unhandled secure store operation: ${JSON.stringify(_exhaustiveCheck)}`));
		}
	}
};
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
	// Handle test message
	if (isRecord(message) && 'type' in message && typeof message.type === 'string') {
		const msgType = message.type;
		if (msgType === 'test-offscreen') {
			sendResponse({ test: 'offscreen document is working' });
			return (false);
		}
	}

	if (isSecureStorePing(message)) {
		if (!isTrustedSender(sender)) {
			sendResponse({ ok: false });
			return (false);
		}

		sendResponse({ ok: true });
		return (false);
	}

	// Handle any other message types
	if (isRecord(message) && 'type' in message) {
		// Keep handling to preserve compatibility for other message types.
	}

	if (!isSecureStoreRequest(message)) {
		return (false);
	}

	if (!isTrustedSender(sender)) {
		sendResponse({ requestId: message.requestId, ok: false, error: 'unauthorised-sender' });
		return (false);
	}

	let request: SecureStoreRequestAction;
	try {
		request = normalisePayload(message.operation, message.payload);
	} catch (error) {
		const errorMessage = error instanceof Error ? error.message : 'Invalid secure store payload';
		sendResponse({ requestId: message.requestId, ok: false, error: errorMessage });
		return (false);
	}

	void handleRequest(request)
		.then((result) => {
			sendResponse({ requestId: message.requestId, ok: true, result });
		})
		.catch((error: unknown) => {
			const errorMessage = error instanceof Error ? error.message : 'Secure store request failed';
			sendResponse({ requestId: message.requestId, ok: false, error: errorMessage });
		});

	return (true);
});

export { };
