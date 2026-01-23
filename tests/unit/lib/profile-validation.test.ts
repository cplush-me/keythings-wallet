import { describe, expect, it } from 'vitest';
import { bytesToBase64, calculateAvatarBudget } from '@keetanetwork/wallet-core';
import {
	normalizeProfileInfo,
	PROFILE_BIO_MAX,
	PROFILE_DISPLAY_NAME_MAX
} from '~/lib/profile-validation';

describe('normalizeProfileInfo', () => {
	it('returns defaults for invalid input', () => {
		const result = normalizeProfileInfo(null);

		expect(result.displayName).toBe('');
		expect(result.bio).toBe('');
		expect(result.avatar).toBeUndefined();
		expect(result.encryptionKey).toBeUndefined();
	});

	it('drops invalid encryption keys and svg avatars', () => {
		const result = normalizeProfileInfo({
			displayName: 'Alice',
			bio: 'Hello',
			avatar: { format: 'svg', data: '<svg></svg>' },
			encryptionKey: 'not-base64'
		});

		expect(result.avatar).toBeUndefined();
		expect(result.encryptionKey).toBeUndefined();
	});

	it('keeps valid webp avatars within budget', () => {
		const displayName = 'Alice';
		const budget = calculateAvatarBudget(displayName);
		const avatarData = 'a'.repeat(Math.min(10, budget));
		const keyBytes = new Uint8Array(32);
		keyBytes[0] = 7;
		const encryptionKey = bytesToBase64(keyBytes);

		const result = normalizeProfileInfo({
			displayName,
			bio: '',
			avatar: { format: 'webp', data: avatarData },
			encryptionKey
		});

		expect(result.avatar?.data).toBe(avatarData);
		expect(result.encryptionKey).toBe(encryptionKey);
	});

	it('drops over-budget avatar payloads', () => {
		const displayName = 'Alice';
		const budget = calculateAvatarBudget(displayName);
		// eslint-disable-next-line @typescript-eslint/restrict-plus-operands
		const avatarData = 'a'.repeat(budget + 1);

		const result = normalizeProfileInfo({
			displayName,
			bio: '',
			avatar: { format: 'webp', data: avatarData }
		});

		expect(result.avatar).toBeUndefined();
	});

	it('enforces displayName and bio length limits', () => {
		const result = normalizeProfileInfo({
			displayName: 'd'.repeat(PROFILE_DISPLAY_NAME_MAX + 1),
			bio: 'b'.repeat(PROFILE_BIO_MAX + 1)
		});

		expect(result.displayName).toBe('');
		expect(result.bio).toBe('');
	});
});
