import Dexie, { type Table } from 'dexie';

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
  name: string;
  decimals: number;
  fieldType: string;
  metadata?: string;
  updatedAt: number;
}

export class KeetaDatabase extends Dexie {
  history!: Table<HistoryEntryDB>;
  tokens!: Table<TokenInfoDB>;

  constructor() {
    super('keeta-wallet-db');
    this.version(1).stores({
      history: '++id, [network+accountAddress], timestamp, fingerprint',
      tokens: 'address, [network+address]',
    });
  }
}

export const db = new KeetaDatabase();
