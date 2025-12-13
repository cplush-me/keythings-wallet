/**
 * Mobile adapters for wallet-core integration
 * These adapters bridge the wallet-core interfaces with React Native/Expo APIs
 */

import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { safeParseJsonSimple } from '../safe-json';

// Storage Adapter for general data (non-sensitive)
export const storageAdapter = {
    get: async (key: string): Promise<unknown> => {
        try {
            const value = await AsyncStorage.getItem(key);
            return value ? safeParseJsonSimple(value) : null;
        } catch {
            return null;
        }
    },
    set: async (key: string, value: unknown): Promise<void> => {
        await AsyncStorage.setItem(key, JSON.stringify(value));
    },
    remove: async (key: string): Promise<void> => {
        await AsyncStorage.removeItem(key);
    },
};

// Secure Storage Adapter for sensitive data (keys, secrets)
// Uses iOS Keychain / Android Keystore
export const secureStorageAdapter = {
    get: async (key: string): Promise<Uint8Array | null> => {
        try {
            const value = await SecureStore.getItemAsync(key);
            if (!value) {return null;}

            // Decode base64 to Uint8Array
            const binaryString = atob(value);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
                bytes[i] = binaryString.charCodeAt(i);
            }
            return bytes;
        } catch {
            return null;
        }
    },
    set: async (key: string, value: Uint8Array): Promise<void> => {
        // Encode Uint8Array to base64
        const binaryString = String.fromCharCode(...value);
        const base64 = btoa(binaryString);
        await SecureStore.setItemAsync(key, base64, {
            keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
        });
    },
    remove: async (key: string): Promise<void> => {
        await SecureStore.deleteItemAsync(key);
    },
};

// Crypto Adapter for secure random number generation
export const cryptoAdapter = {
    randomBytes: async (length: number): Promise<Uint8Array> => {
        return Crypto.getRandomBytesAsync(length);
    },
};

// Network Adapter wrapping fetch
export const networkAdapter = {
    fetch: async (
        url: string,
        init?: { method?: string; headers?: Record<string, string>; body?: string }
    ) => {
        const response = await fetch(url, init);
        return {
            ok: response.ok,
            status: response.status,
            json: () => response.json() as Promise<unknown>,
            text: () => response.text(),
        };
    },
};

// Combined adapters object matching WalletCoreAdapters interface
export const mobileAdapters = {
    storage: storageAdapter,
    secureStorage: secureStorageAdapter,
    crypto: cryptoAdapter,
    network: networkAdapter,
};

export type MobileAdapters = typeof mobileAdapters;
