import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';

import type {
	StorageAdapter,
	SecureStorageAdapter,
	CryptoAdapter,
	NetworkAdapter,
	MessagingAdapter,
	NetworkRequestInit
} from '@keetanetwork/wallet-core';
import {
	createWalletCore,
	createUserClientForSeed,
	type WalletCoreInstance
} from '@keetanetwork/wallet-core';

interface JsonStoreShape {
	kv: { [key: string]: unknown };
	secure: { [key: string]: string };
}

const DEFAULT_STORE: JsonStoreShape = { kv: {}, secure: {}};

const resolveStorePath = (): string => path.join(process.cwd(), '.wallet-core-store.json');

const isJsonStoreShape = (val: unknown): val is JsonStoreShape => {
	if (typeof val !== 'object' || val === null) {return (false);}
	const kv = Reflect.get(val, 'kv');
	const secure = Reflect.get(val, 'secure');
	return (typeof kv === 'object' && kv !== null && typeof secure === 'object' && secure !== null);
};

async function readStore(): Promise<JsonStoreShape> {
	try {
		const file = await fs.readFile(resolveStorePath(), 'utf8');
		const parsed: unknown = JSON.parse(file);
		return (isJsonStoreShape(parsed) ? parsed : DEFAULT_STORE);
	} catch (error: unknown) {
		if (typeof error === 'object' && error !== null) {
			const code = Reflect.get(error, 'code');
			if (typeof code === 'string' && code === 'ENOENT') {
				return (DEFAULT_STORE);
			}
		}
		throw (error);
	}
}

async function writeStore(data: JsonStoreShape): Promise<void> {
	await fs.writeFile(resolveStorePath(), JSON.stringify(data, null, 2));
}

class JsonFileStorageAdapter implements StorageAdapter {
	private cache: JsonStoreShape | null = null;

	private async ensure(): Promise<JsonStoreShape> {
		if (this.cache) { return (this.cache); }
		this.cache = await readStore();
		return (this.cache);
	}

	private async persist(): Promise<void> {
		if (!this.cache) {
			return;
		}
		await writeStore(this.cache);
	}

	async get(key: string): Promise<unknown> {
		const store = await this.ensure();
		return (store.kv[key]);
	}

	async set(key: string, value: unknown): Promise<void> {
		const store = await this.ensure();
		store.kv[key] = value;
		await this.persist();
	}

	async remove(key: string): Promise<void> {
		const store = await this.ensure();
		delete store.kv[key];
		await this.persist();
	}
}

class JsonFileSecureStorageAdapter implements SecureStorageAdapter {
	private storage: JsonFileStorageAdapter;

	constructor(storage: JsonFileStorageAdapter) {
		this.storage = storage;
	}

	private async getStore(): Promise<JsonStoreShape> {
		return (await readStore());
	}

	async get(key: string): Promise<Uint8Array | null> {
		const store = await this.getStore();
		const base64 = store.secure[key];
		return (base64 ? Uint8Array.from(Buffer.from(base64, 'base64')) : null);
	}

	async set(key: string, value: Uint8Array): Promise<void> {
		const store = await this.getStore();
		store.secure[key] = Buffer.from(value).toString('base64');
		await writeStore(store);
	}

	async remove(key: string): Promise<void> {
		const store = await this.getStore();
		delete store.secure[key];
		await writeStore(store);
	}
}

class NodeCryptoAdapter implements CryptoAdapter {
	async randomBytes(length: number): Promise<Uint8Array> {
		return (crypto.randomBytes(length));
	}
}

class NodeNetworkAdapter implements NetworkAdapter {
	async fetch(input: string | URL | Request, init?: NetworkRequestInit) {
		const response = await fetch(input, init);
		return ({
			ok: response.ok,
			status: response.status,
			json: () => response.json(),
			text: () => response.text()
		});
	}
}


class EchoMessagingAdapter implements MessagingAdapter {
	async send(request: { method: string; params?: unknown }): Promise<unknown> {
		return ({ method: request.method, params: request.params ?? null });
	}
}

async function bootstrapWalletCore(): Promise<WalletCoreInstance> {
	const storage = new JsonFileStorageAdapter();
	const secureStorage = new JsonFileSecureStorageAdapter(storage);
	const walletCore = createWalletCore({
		adapters: {
			storage,
			secureStorage,
			crypto: new NodeCryptoAdapter(),
			network: new NodeNetworkAdapter(),
			messaging: new EchoMessagingAdapter()
		},
		onEvent(event) {
			console.log('[wallet-core event]', event);
		}
	});
	return (walletCore);
}

async function main() {
	const walletCore = await bootstrapWalletCore();
	const seed = crypto.randomBytes(32);
	const { client } = await createUserClientForSeed('main', seed);

	const balances = await walletCore.balances.getNormalizedBalances(client);
	console.log('Normalized balances:', balances);

	const history = await walletCore.history.fetchPage(client, { depth: 5 });
	console.log('History page:', history.records.length, 'records');
}

main().catch((error) => {
	console.error('Example host failed:', error);
	process.exit(1);
});
