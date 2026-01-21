import { CapabilityTokenSchema, type CapabilityToken, type KeetaCapability } from '../lib/wallet-provider';
import { Schema, Either } from 'effect';

const isFiniteNumber = (value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value);

export const isValidCapability = (value: unknown): value is KeetaCapability =>
	value === 'read' || value === 'sign' || value === 'transact' || value === 'network';

const toTrimmedToken = (value: unknown): string | null => {
	if (typeof value !== 'string') {
		return(null);
	}
	const trimmed = value.trim();
	return(trimmed.length > 0 ? trimmed : null);
};

const toTimestamp = (value: unknown): number | null => (isFiniteNumber(value) ? value : null);

export interface NormaliseCapabilityTokenOptions {
	readonly now?: () => number;
}

const isObject = (v: unknown): v is { [key: string]: unknown } =>
	typeof v === 'object' && v !== null;

export const normaliseCapabilityTokens = (
	value: unknown,
	options: NormaliseCapabilityTokenOptions = {}
): CapabilityToken[] => {
	if (!Array.isArray(value)) {
		return ([]);
	}

	const now = options.now ?? (() => Date.now());
	const currentTime = now();

	return (value
		.map((entry) => {
			if (!isObject(entry)) {
				return (null);
			}

			const record = entry;
			const capability = record.capability;
			const token = toTrimmedToken(record.token);
			const grantedAt = toTimestamp(record.grantedAt) ?? currentTime;
			const rawExpiresAt = record.expiresAt;

			if (!isValidCapability(capability) || !token) {
				return (null);
			}

			if (rawExpiresAt === null) {
				const candidate = {
					capability,
					token,
					grantedAt,
					expiresAt: null
				};
				const result = Schema.validateEither(CapabilityTokenSchema)(candidate);
				return (Either.isRight(result) ? result.right : null);
			}

			const expiresAt = toTimestamp(rawExpiresAt);
			if (expiresAt === null || expiresAt <= currentTime) {
				// Invalid or already expired tokens should be ignored so they cannot be cached indefinitely.
				return (null);
			}

			const candidate = {
				capability,
				token,
				grantedAt,
				expiresAt
			};
			const result = Schema.validateEither(CapabilityTokenSchema)(candidate);
			return (Either.isRight(result) ? result.right : null);
		})
		.filter((entry): entry is CapabilityToken => entry !== null));
};

export type { CapabilityToken } from '../lib/wallet-provider';
