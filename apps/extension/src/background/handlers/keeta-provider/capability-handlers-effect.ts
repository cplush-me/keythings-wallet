import { Effect, Data } from 'effect';
import type { KeetaCapability } from '../../../lib/wallet-provider';
import type { KeetaNetworkName } from '@keetanetwork/wallet-core';
import { getSessionStateEffect } from '../../session-controller-effect';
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

const parseRequestedCapabilities = (value: unknown): KeetaCapability[] => {
	if (value === undefined || value === null) {
		return ['read'];
	}

	if (typeof value === 'string') {
		return [value as KeetaCapability];
	}

	if (Array.isArray(value)) {
		const capabilities: KeetaCapability[] = [];

		for (const entry of value) {
			if (typeof entry === 'string') {
				capabilities.push(entry as KeetaCapability);
			}
		}

		return capabilities.length > 0 ? capabilities : ['read'];
	}

	if (typeof value === 'object' && value !== null) {
		const caps = (value as { capabilities?: unknown }).capabilities;
		if (Array.isArray(caps)) {
			const capabilities: KeetaCapability[] = [];

			for (const entry of caps) {
				if (typeof entry === 'string') {
					capabilities.push(entry as KeetaCapability);
				}
			}

			return capabilities.length > 0 ? capabilities : ['read'];
		}
	}

	return ['read'];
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
				return yield* Effect.fail(new CapabilityHandlerError({
					operation: 'validateCapabilities',
					message: `Invalid capability: ${cap}`
				}));
			}
		}
	});

const getDefaultCapabilitiesEffect = (): Effect.Effect<KeetaCapability[], CapabilityHandlerError> =>
	Effect.succeed(['read'] as KeetaCapability[]);

// ============================================================================
// Async Wrapper Functions - Call from existing class methods
// ============================================================================

export const parseCapabilitiesAsync = async (value: unknown): Promise<KeetaCapability[]> => {
	return runBackgroundEffect(getRequestedCapabilitiesEffect(value));
};

export const validateCapabilitiesAsync = async (capabilities: KeetaCapability[]): Promise<void> => {
	return runBackgroundEffect(validateCapabilitiesEffect(capabilities));
};

export const getDefaultCapabilitiesAsync = async (): Promise<KeetaCapability[]> => {
	return runBackgroundEffect(getDefaultCapabilitiesEffect());
};

export const isValidCapability = (capability: string): boolean => {
	const validCapabilities = ['read', 'transact', 'sign', 'network', 'allocate', 'publish'];
	return validCapabilities.includes(capability);
};

export type { CapabilityRequest, CapabilityToken };
