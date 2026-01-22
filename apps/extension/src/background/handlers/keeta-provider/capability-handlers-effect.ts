import { Effect, Data } from 'effect';
import type { KeetaCapability } from '../../../lib/wallet-provider';
import { runBackgroundEffect } from '../../effect-runtime';

export class CapabilityHandlerError extends Data.TaggedError('CapabilityHandlerError')<{
	operation: string;
	message: string;
	cause?: unknown;
}> {}

interface CapabilityRequest {
	capabilities: KeetaCapability[];
}

interface CapabilityToken {
	token: string;
	capabilities: KeetaCapability[];
	expiresAt: number;
	issuedAt: number;
}

// ============================================================================
// Capability Handler Effects - Pure Effect definitions
// ============================================================================

interface CapabilitiesValue {
	capabilities?: unknown;
}

const isCapabilitiesValue = (value: unknown): value is CapabilitiesValue =>
	typeof value === 'object' && value !== null && 'capabilities' in value;

const toKeetaCapability = (value: string): KeetaCapability | null => {
	if (value === 'read' || value === 'sign' || value === 'transact' || value === 'network') {
		return (value);
	}
	return (null);
};

const parseRequestedCapabilities = (value: unknown): KeetaCapability[] => {
	if (value === undefined || value === null) {
		return (['read']);
	}

	if (typeof value === 'string') {
		const cap = toKeetaCapability(value);
		return (cap ? [cap] : ['read']);
	}

	if (Array.isArray(value)) {
		const capabilities: KeetaCapability[] = [];

		for (const entry of value) {
			if (typeof entry === 'string') {
				const cap = toKeetaCapability(entry);
				if (cap) {
					capabilities.push(cap);
				}
			}
		}

		return (capabilities.length > 0 ? capabilities : ['read']);
	}

	if (isCapabilitiesValue(value)) {
		const caps = value.capabilities;
		if (Array.isArray(caps)) {
			const capabilities: KeetaCapability[] = [];

			for (const entry of caps) {
				if (typeof entry === 'string') {
					const cap = toKeetaCapability(entry);
					if (cap) {
						capabilities.push(cap);
					}
				}
			}

			return (capabilities.length > 0 ? capabilities : ['read']);
		}
	}

	return (['read']);
};

const getRequestedCapabilitiesEffect = (value: unknown): Effect.Effect<KeetaCapability[], CapabilityHandlerError> =>
	Effect.succeed(parseRequestedCapabilities(value)).pipe(
		Effect.mapError((error: unknown) =>
			new CapabilityHandlerError({
				operation: 'parseRequestedCapabilities',
				message: error instanceof Error ? error.message : 'Unknown error',
				cause: error
			})
		)
	);

const validateCapabilitiesEffect = (capabilities: KeetaCapability[]): Effect.Effect<void, CapabilityHandlerError> =>
	Effect.gen(function* () {
		for (const cap of capabilities) {
			if (cap !== 'read' && cap !== 'sign' && cap !== 'transact' && cap !== 'network') {
				return (yield* Effect.fail(new CapabilityHandlerError({
					operation: 'validateCapabilities',
					message: `Invalid capability: ${cap}`
				})));
			}
		}
	});

const getDefaultCapabilitiesEffect = (): Effect.Effect<KeetaCapability[], CapabilityHandlerError> =>
	Effect.succeed([toKeetaCapability('read')].filter((cap): cap is KeetaCapability => cap !== null));

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const parseCapabilitiesAsync = async (value: unknown): Promise<KeetaCapability[]> => {
	return (await runBackgroundEffect(getRequestedCapabilitiesEffect(value)));
};

export const validateCapabilitiesAsync = async (capabilities: KeetaCapability[]): Promise<void> => {
	return (await runBackgroundEffect(validateCapabilitiesEffect(capabilities)));
};

export const getDefaultCapabilitiesAsync = async (): Promise<KeetaCapability[]> => {
	return (await runBackgroundEffect(getDefaultCapabilitiesEffect()));
};

export const isValidCapability = (capability: string): boolean => {
	const validCapabilities = ['read', 'transact', 'sign', 'network', 'allocate', 'publish'];
	return (validCapabilities.includes(capability));
};

export type { CapabilityRequest, CapabilityToken };
