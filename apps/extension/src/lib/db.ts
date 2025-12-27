import Dexie, { type Table } from 'dexie';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';

type DexieAddon = (db: Dexie) => void;

const getDexieAddons = (): DexieAddon[] => {
	const addons = Dexie.addons;
	if (!Array.isArray(addons)) {
		return ([]);
	}

	return (addons.filter((addon): addon is DexieAddon => typeof addon === 'function'));
};

export interface HistoryEntryDB {
	id?: number;
	network: 'test' | 'main';
	accountAddress: string;
	tokenAddress?: string;
	timestamp: number;
	data: unknown; // Serialized HistoryEntry
	fingerprint: string; // For deduplication
}

export interface TokenInfoDB {
	address: string;
	network: 'test' | 'main';
	ticker: string;
	currencyCode?: string;
	name: string;
	decimalPlaces: number;
	fieldType: string;
	metadata?: string;
	updatedAt: number;
}

export interface HistorySyncState {
	id?: number;  // auto-increment
	network: 'test' | 'main';
	accountAddress: string;
	lastSyncTimestamp: number;
	lastCursor: string | null;  // last block hash or ID for pagination
	hasMore: boolean;  // whether there are more records to fetch
}

export interface NetworkFeeQuoteDB extends BuilderNetworkFeeSummary {
	network: 'test' | 'main';
	updatedAt: number;
}

export interface ApprovedAccountDB {
	id: string;
	name: string;
	address: string;
	createdAt: number;
}

export interface AccountNameDB {
	address: string;
	name: string;
	createdAt: number;
}

export interface TokenInfoCacheEntryDB {
	cacheKey: string;
	infoMap: unknown;
	updatedAt: number;
}

export interface CreatedTokensCacheEntryDB {
	cacheKey: string;
	tokens: unknown;
	updatedAt: number;
}

export interface StorageAccountsCacheEntryDB {
	cacheKey: string;
	accounts: unknown;
	updatedAt: number;
}

// Messaging DB types
export interface MessageCacheDB {
	txHash: string;
	network: 'test' | 'main';
	participantAddress: string;   // Other party (not self)
	senderAddress: string;
	content: string;              // Encrypted cache payload (decrypted in background)
	timestamp: number;
	replyTo?: string;
	reaction?: string | null;
	isHidden?: boolean;
	pinnedAt?: number | null;
	isOwn: boolean;
	status: 'sending' | 'sent' | 'delivered' | 'failed';
	isEncrypted?: boolean;        // Whether the message was encrypted
}

export interface ConversationCacheDB {
	network: 'test' | 'main';
	participantAddress: string;
	participantName?: string;
	lastMessage: string;          // Encrypted cache payload (decrypted in background)
	lastTimestamp: number;
	unreadCount: number;
	updatedAt: number;
}

export class KeetaDatabase extends Dexie {
	history!: Table<HistoryEntryDB>;
	tokens!: Table<TokenInfoDB>;
	syncState!: Table<HistorySyncState>;
	networkFees!: Table<NetworkFeeQuoteDB>;
	approvedAccounts!: Table<ApprovedAccountDB>;
	approvedAccountNames!: Table<AccountNameDB>;
	blockedAccountNames!: Table<AccountNameDB>;
	tokenInfoCache!: Table<TokenInfoCacheEntryDB>;
	createdTokensCache!: Table<CreatedTokensCacheEntryDB>;
	storageAccountsCache!: Table<StorageAccountsCacheEntryDB>;
	messageCache!: Table<MessageCacheDB>;
	conversationCache!: Table<ConversationCacheDB>;

	constructor() {
		super('keeta-wallet-db', { addons: getDexieAddons() });
		this.version(1).stores({
			history: '++id, [network+accountAddress], timestamp, fingerprint',
			tokens: 'address, [network+address]'
		});
		this.version(2).stores({
			history: '++id, [network+accountAddress], timestamp, fingerprint',
			tokens: 'address, [network+address]',
			syncState: '++id, [network+accountAddress]'
		});
		this.version(3).stores({
			history: '++id, [network+accountAddress], timestamp, fingerprint',
			tokens: 'address, [network+address]',
			syncState: '++id, [network+accountAddress]',
			networkFees: '&network'
		});
		this.version(4).stores({
			history: '++id, [network+accountAddress], timestamp, fingerprint',
			tokens: 'address, [network+address]',
			syncState: '++id, [network+accountAddress]',
			networkFees: '&network',
			approvedAccounts: 'id, address',
			approvedAccountNames: 'address',
			blockedAccountNames: 'address',
			tokenInfoCache: '&cacheKey'
		});
		this.version(5).stores({
			createdTokensCache: '&cacheKey'
		});
		this.version(6).stores({
			storageAccountsCache: '&cacheKey'
		});
		this.version(7).stores({
			history: '++id, [network+accountAddress], [network+accountAddress+timestamp], timestamp, fingerprint'
		});
		this.version(8).stores({
			messageCache: 'txHash, [network+participantAddress], timestamp',
			conversationCache: '[network+participantAddress], updatedAt'
		});
		// v9: Add standalone participantAddress index (required for .where('participantAddress') queries)
		this.version(9).stores({
			messageCache: 'txHash, participantAddress, [network+participantAddress], timestamp',
			conversationCache: '[network+participantAddress], updatedAt'
		});
		// v10/v11 introduced ciphertext/signature indexes; v12 reverts to plaintext-only messaging.
		this.version(10).stores({
			messageCache: 'txHash, participantAddress, [network+participantAddress], timestamp',
			conversationCache: '[network+participantAddress], updatedAt'
		});
		this.version(11).stores({
			messageCache: 'txHash, participantAddress, [network+participantAddress], timestamp',
			conversationCache: '[network+participantAddress], updatedAt'
		});
		this.version(12).stores({
			messageCache: 'txHash, participantAddress, [network+participantAddress], timestamp',
			conversationCache: '[network+participantAddress], updatedAt'
		});
	}
}

export const db = new KeetaDatabase();
