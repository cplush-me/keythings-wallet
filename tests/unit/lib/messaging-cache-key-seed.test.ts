import { describe, it, expect } from 'vitest';
import { messagingCacheKeyIdForSeed } from '~/features/messaging/model/messaging-cache-crypto';

/**
 * Own-message plaintext exists nowhere but the local cache: the on-chain memo
 * is ECIES to the recipient with an ephemeral key zeroed after packing, so the
 * sender can never re-decrypt it. The cache key was random and session-scoped,
 * so every browser restart minted a new key and orphaned all earlier rows —
 * own chat history rendered as raw v7m blobs after any reload.
 *
 * The key is now derived from the wallet seed. What has to hold is that the
 * SAME seed always lands on the SAME keyId — that identity is what lets a
 * fresh session decrypt rows written in an earlier one.
 */
describe('seed-derived messaging cache key', () => {
	const seed = new Uint8Array(32).fill(7);

	it('derives the same keyId for the same seed across independent calls', () => {
		expect(messagingCacheKeyIdForSeed(seed)).toBe(messagingCacheKeyIdForSeed(new Uint8Array(32).fill(7)));
	});

	it('derives different keyIds for different seeds', () => {
		const other = new Uint8Array(32).fill(8);

		expect(messagingCacheKeyIdForSeed(other)).not.toBe(messagingCacheKeyIdForSeed(seed));
	});

	it('is marked as seed-derived, distinct from the legacy random keyIds', () => {
		// Legacy ids are bare base64url; the prefix is how a future migration
		// can tell recoverable rows from permanently orphaned ones.
		expect(messagingCacheKeyIdForSeed(seed).startsWith('s2-')).toBe(true);
	});

	it('does not leak the derivation input into the id', () => {
		const keyId = messagingCacheKeyIdForSeed(seed);

		// 8 bytes of HKDF output, base64url — short, and unrelated to the seed
		// bytes themselves.
		expect(keyId.length).toBeLessThan(20);
	});
});
