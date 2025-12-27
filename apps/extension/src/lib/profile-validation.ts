import { z } from 'zod';
import { base64ToBytes, calculateAvatarBudget as calculateAvatarBudgetCore } from '@keetanetwork/wallet-core';
import type { ProfileAvatar, ProfileInfo } from '@keetanetwork/wallet-core';

export const PROFILE_DISPLAY_NAME_MAX = 50;
export const PROFILE_BIO_MAX = 280;

const DisplayNameSchema = z.string().trim().max(PROFILE_DISPLAY_NAME_MAX);
const BioSchema = z.string().trim().max(PROFILE_BIO_MAX);

const EncryptionKeySchema = z.string().min(1);

export const ProfileAvatarSchema = z
	.object({
		format: z.enum(['svg', 'webp']),
		data: z.string().min(1)
	})
	.strip();

export const ProfileInfoSchema = z
	.object({
		displayName: DisplayNameSchema.catch(''),
		bio: BioSchema.catch(''),
		avatar: ProfileAvatarSchema.optional().catch(undefined),
		encryptionKey: z.string().optional(),
		rawMetadata: z.string().optional()
	})
	.strip();

export const DEFAULT_PROFILE_INFO: ProfileInfo = {
	displayName: '',
	bio: '',
	avatar: undefined,
	encryptionKey: undefined,
	rawMetadata: undefined
};

const validateEncryptionKey = (value: unknown): string | undefined => {
	const parsed = EncryptionKeySchema.safeParse(value);
	if (!parsed.success) {
		return (undefined);
	}
	try {
		const bytes = base64ToBytes(parsed.data);
		return (bytes.length === 32 ? parsed.data : undefined);
	} catch {
		return (undefined);
	}
};

const sanitizeAvatar = (displayName: string, value: unknown): ProfileAvatar | undefined => {
	const parsed = ProfileAvatarSchema.safeParse(value);
	if (!parsed.success) {
		return (undefined);
	}

	const avatar = parsed.data;
	if (avatar.format === 'svg') {
		// SVGs are not sanitized; reject to avoid injection surface.
		return (undefined);
	}

	const budget = calculateAvatarBudgetCore(displayName);
	if (avatar.data.length > budget) {
		return (undefined);
	}

	return (avatar);
};

export const normalizeProfileInfo = (value: unknown): ProfileInfo => {
	const parsed = ProfileInfoSchema.safeParse(value);
	if (!parsed.success) {
		return ({ ...DEFAULT_PROFILE_INFO });
	}

	const data = parsed.data;
	return ({
		...data,
		avatar: sanitizeAvatar(data.displayName, data.avatar),
		encryptionKey: validateEncryptionKey(data.encryptionKey)
	});
};
