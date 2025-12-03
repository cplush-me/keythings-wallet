import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import { DEFAULT_WALLET_SETTINGS, type WalletSettings } from '../../apps/extension/src/lib/settings';

// Re-create the schema here for testing purposes if not exported, 
// or import it if it was exported. 
// Since WalletSettingsSchema is not exported in settings.ts, we test the behavior via DEFAULT_WALLET_SETTINGS
// and by mocking the validation logic if we could, but for now let's check defaults.

describe('Wallet Settings - Layout Preference', () => {
    it('should have a default layout of "popup"', () => {
        expect(DEFAULT_WALLET_SETTINGS.defaultLayout).toBe('popup');
    });

    it('should allow "sidepanel" as a valid layout option in the type', () => {
        const settings: WalletSettings = {
            ...DEFAULT_WALLET_SETTINGS,
            defaultLayout: 'sidepanel',
        };
        expect(settings.defaultLayout).toBe('sidepanel');
    });

    it('should allow "popup" as a valid layout option in the type', () => {
        const settings: WalletSettings = {
            ...DEFAULT_WALLET_SETTINGS,
            defaultLayout: 'popup',
        };
        expect(settings.defaultLayout).toBe('popup');
    });
});
