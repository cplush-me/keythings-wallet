import { Schema, Either } from 'effect';
import { base64ToBytes, calculateAvatarBudget as calculateAvatarBudgetCore } from '@keetanetwork/wallet-core';
import type { ProfileAvatar, ProfileInfo } from '@keetanetwork/wallet-core';

export const PROFILE_DISPLAY_NAME_MAX = 50;
export const PROFILE_BIO_MAX = 280;

const DisplayNameSchema = Schema.String.pipe(Schema.trimmed(), Schema.maxLength(PROFILE_DISPLAY_NAME_MAX));
const BioSchema = Schema.String.pipe(Schema.trimmed(), Schema.maxLength(PROFILE_BIO_MAX));

const EncryptionKeySchema = Schema.String.pipe(Schema.minLength(1));

export const ProfileAvatarSchema = Schema.Struct({
	format: Schema.Union(Schema.Literal('svg'), Schema.Literal('webp')),
	data: Schema.String.pipe(Schema.minLength(1))
});

export const ProfileInfoSchema = Schema.Struct({
	displayName: Schema.optional(DisplayNameSchema),
	bio: Schema.optional(BioSchema),
	avatar: Schema.optional(ProfileAvatarSchema),
	encryptionKey: Schema.optional(Schema.String),
	rawMetadata: Schema.optional(Schema.String)
});

export const DEFAULT_PROFILE_INFO: ProfileInfo = {
	displayName: '',
	bio: '',
	avatar: undefined,
	encryptionKey: undefined,
	rawMetadata: undefined
};

const validateEncryptionKey = (value: unknown): string | undefined => {
	const parsed = Schema.validateEither(EncryptionKeySchema)(value);
	if (Either.isLeft(parsed)) {
		return (undefined);
	}
	try {
		const bytes = base64ToBytes(parsed.right);
		return (bytes.length === 32 ? parsed.right : undefined);
	} catch {
		return (undefined);
	}
};

const sanitizeAvatar = (displayName: string, value: unknown): ProfileAvatar | undefined => {
	const parsed = Schema.validateEither(ProfileAvatarSchema)(value);
	if (Either.isLeft(parsed)) {
		return (undefined);
	}

	const avatar = parsed.right;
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
	const parsed = Schema.validateEither(ProfileInfoSchema)(value);
	if (Either.isLeft(parsed)) {
		return ({ ...DEFAULT_PROFILE_INFO });
	}

	const data = parsed.right;
	return ({
		...DEFAULT_PROFILE_INFO,
		displayName: data.displayName ?? DEFAULT_PROFILE_INFO.displayName,
		bio: data.bio ?? DEFAULT_PROFILE_INFO.bio,
		avatar: sanitizeAvatar(data.displayName ?? '', data.avatar),
		encryptionKey: validateEncryptionKey(data.encryptionKey),
		rawMetadata: data.rawMetadata
	});
};
