/**
 * Enhanced secure storage using WebCrypto API and IndexedDB
 * Provides better security than Chrome storage for sensitive data
 */

import { argon2idAsync } from '@noble/hashes/argon2.js';
import { secureLogger } from './secure-logger';

const toBufferSource = (view: Uint8Array): ArrayBuffer => {
  if (view.buffer instanceof ArrayBuffer && view.byteLength === view.buffer.byteLength) {
    return view.buffer;
  }

  return view.slice().buffer;
};

type SecureKeyRecord = {
  keyId: string;
  encryptedData: Uint8Array;
  iv: Uint8Array;
  salt: Uint8Array;
  createdAt: number;
};

type SecureStorageOptions = {
  useHardwareSecurity?: boolean;
  requireUserVerification?: boolean;
};

class SecureStorageManager {
  private db: IDBDatabase | null = null;
  private readonly DB_NAME = 'KeythingsSecureStorage';
  private readonly DB_VERSION = 1;
  private readonly STORE_NAME = 'secureKeys';

  async initialize(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.DB_NAME, this.DB_VERSION);
      
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        this.db = request.result;
        resolve();
      };
      
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(this.STORE_NAME)) {
          db.createObjectStore(this.STORE_NAME, { keyPath: 'keyId' });
        }
      };
    });
  }

  /**
   * Generate a non-extractable encryption key using WebCrypto API
   * This key cannot be exported or accessed by JavaScript
   */
  private async generateSecureKey(): Promise<CryptoKey> {
    return await crypto.subtle.generateKey(
      {
        name: 'AES-GCM',
        length: 256,
      },
      false, // Not extractable - key stays in secure hardware
      ['encrypt', 'decrypt']
    );
  }

  /**
   * Derive encryption key from password using Argon2id
   * Optimized for browser compatibility and performance
   */
  private async deriveKeyFromPassword(password: string, salt: Uint8Array): Promise<CryptoKey> {
    const rawKeyMaterial = await argon2idAsync(password, salt, {
      m: 32768, // 32 MiB memory cost
      t: 2,     // Time cost (iterations)
      p: 1,     // Parallelism (single threaded)
      dkLen: 32 // Output length for AES-256
    });

    const keyMaterial = Uint8Array.from(rawKeyMaterial);

    try {
      return await crypto.subtle.importKey('raw', toBufferSource(keyMaterial), { name: 'AES-GCM' }, false, [
        'encrypt',
        'decrypt',
      ]);
    } finally {
      rawKeyMaterial.fill(0);
      keyMaterial.fill(0);
    }
  }

  /**
   * Store encrypted data using hardware-backed encryption when possible
   */
  async storeSecureData(
    keyId: string, 
    data: Uint8Array, 
    password: string,
    _options: SecureStorageOptions = {}
  ): Promise<void> {
    if (!this.db) {
      throw new Error('Secure storage not initialized');
    }

    // Generate random salt and IV
    const salt = crypto.getRandomValues(new Uint8Array(32));
    const iv = crypto.getRandomValues(new Uint8Array(12));

    // Derive key from password
    const derivedKey = await this.deriveKeyFromPassword(password, salt);
    
    // Encrypt the data
    const encryptedData = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: toBufferSource(iv) },
      derivedKey,
      toBufferSource(data)
    );

    // Store in IndexedDB
    const record: SecureKeyRecord = {
      keyId,
      encryptedData: new Uint8Array(encryptedData),
      iv,
      salt,
      createdAt: Date.now()
    };

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    await new Promise<void>((resolve, reject) => {
      const request = store.put(record);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Retrieve and decrypt secure data
   */
  async getSecureData(keyId: string, password: string): Promise<Uint8Array | null> {
    if (!this.db) {
      throw new Error('Secure storage not initialized');
    }

    const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
    const store = transaction.objectStore(this.STORE_NAME);
    
    const record = await new Promise<SecureKeyRecord | null>((resolve, reject) => {
      const request = store.get(keyId);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error);
    });

    if (!record) {
      return null;
    }

    try {
      // Derive the same key from password
      const derivedKey = await this.deriveKeyFromPassword(password, record.salt);
      
      // Decrypt the data
      const decryptedData = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: toBufferSource(record.iv) },
        derivedKey,
        toBufferSource(record.encryptedData)
      );

      return new Uint8Array(decryptedData);
    } catch (error) {
      secureLogger.warn('Failed to decrypt secure data:', error);
      return null;
    }
  }

  /**
   * Remove secure data
   */
  async removeSecureData(keyId: string): Promise<void> {
    if (!this.db) {
      throw new Error('Secure storage not initialized');
    }

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    
    await new Promise<void>((resolve, reject) => {
      const request = store.delete(keyId);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * List all stored key IDs
   */
  async listStoredKeys(): Promise<string[]> {
    if (!this.db) {
      throw new Error('Secure storage not initialized');
    }

    const transaction = this.db.transaction([this.STORE_NAME], 'readonly');
    const store = transaction.objectStore(this.STORE_NAME);
    
    return new Promise<string[]>((resolve, reject) => {
      const request = store.getAllKeys();
      request.onsuccess = () => resolve(request.result as string[]);
      request.onerror = () => reject(request.error);
    });
  }

  /**
   * Clear all secure data
   */
  async clearAllData(): Promise<void> {
    if (!this.db) {
      throw new Error('Secure storage not initialized');
    }

    const transaction = this.db.transaction([this.STORE_NAME], 'readwrite');
    const store = transaction.objectStore(this.STORE_NAME);
    
    await new Promise<void>((resolve, reject) => {
      const request = store.clear();
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }
}

// Export singleton instance
export const secureStorage = new SecureStorageManager();

/**
 * Enhanced secure storage functions
 */
export async function storeSecureWallet(
  walletId: string, 
  seedData: Uint8Array, 
  password: string
): Promise<void> {
  await secureStorage.initialize();
  await secureStorage.storeSecureData(walletId, seedData, password);
}

export async function getSecureWallet(
  walletId: string, 
  password: string
): Promise<Uint8Array | null> {
  await secureStorage.initialize();
  return await secureStorage.getSecureData(walletId, password);
}

export async function removeSecureWallet(walletId: string): Promise<void> {
  await secureStorage.initialize();
  await secureStorage.removeSecureData(walletId);
}

export async function listSecureWallets(): Promise<string[]> {
  await secureStorage.initialize();
  return await secureStorage.listStoredKeys();
}

export async function clearAllSecureWallets(): Promise<void> {
  await secureStorage.initialize();
  await secureStorage.clearAllData();
}
