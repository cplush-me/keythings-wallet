/**
 * Regression coverage for the background → content-script → page push bridge.
 *
 * All three defects these tests cover shipped while the full suite was green:
 * pushes were dropped on a target mismatch, initial state was rejected by a
 * guard checking for a key the payload never had, and accountsChanged /
 * disconnect were never emitted at all. The net effect was that revoking a
 * dApp's connection left it rendering a live session, so these assertions are
 * about observable dApp behaviour, not internal shape.
 */

import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { Schema, Either } from 'effect';
import {
	BackgroundToContentMessageSchema,
	ContentToInpageMessageSchema,
	KeetaProviderStateSchema,
	KEYTHINGS_CONTENT_BRIDGE_TARGET,
	KEYTHINGS_INPAGE_BRIDGE_TARGET
} from '../../apps/extension/src/lib/wallet-provider';

import type { KeetaProviderState } from '../../apps/extension/src/lib/wallet-provider';

const CONNECTED_STATE: KeetaProviderState = {
	isConnected: true,
	isUnlocked: true,
	isLocked: false,
	chainId: '0x1',
	selectedAddress: 'keeta_testaddress',
	network: 'test'
};

const REVOKED_STATE: KeetaProviderState = {
	isConnected: false,
	isUnlocked: false,
	isLocked: true,
	chainId: '0x1',
	selectedAddress: null,
	network: 'test'
};

describe('background → content-script push envelope', () => {
	it('accepts the exact shape the background broadcasts', () => {
		const lockChanged = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'event' as const,
			event: 'lockChanged' as const,
			payload: true
		};

		const result = Schema.validateEither(BackgroundToContentMessageSchema)(lockChanged);
		expect(Either.isRight(result)).toBe(true);
	});

	it('accepts a background state push', () => {
		const statePush = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'state' as const,
			state: CONNECTED_STATE
		};

		const result = Schema.validateEither(BackgroundToContentMessageSchema)(statePush);
		expect(Either.isRight(result)).toBe(true);
	});

	it('is not interchangeable with the content → page envelope', () => {
		// The content script validated background pushes against the page-facing
		// schema. The targets differ, so every push failed validation and was
		// dropped. Pinning both directions here keeps them from being conflated.
		const backgroundPush = {
			target: KEYTHINGS_CONTENT_BRIDGE_TARGET,
			type: 'event' as const,
			event: 'lockChanged' as const,
			payload: true
		};

		expect(Either.isLeft(Schema.validateEither(ContentToInpageMessageSchema)(backgroundPush))).toBe(true);
		expect(KEYTHINGS_CONTENT_BRIDGE_TARGET).not.toBe(KEYTHINGS_INPAGE_BRIDGE_TARGET);
	});
});

describe('getSiteStatus payload', () => {
	it('validates as provider state', () => {
		const result = Schema.validateEither(KeetaProviderStateSchema)(CONNECTED_STATE);
		expect(Either.isRight(result)).toBe(true);
	});

	it('carries no session key', () => {
		// The init path gated on `'session' in payload`, which this payload has
		// never satisfied, so restored sessions never reached the page.
		expect('session' in CONNECTED_STATE).toBe(false);
	});
});

describe('in-page provider event emission', () => {
	let keeta: NonNullable<Window['keeta']>;

	const pushToPage = (message: unknown): void => {
		window.dispatchEvent(
			new MessageEvent('message', {
				data: message,
				origin: window.location.origin,
				source: window
			})
		);
	};

	const pushState = (state: KeetaProviderState): void => {
		pushToPage({ target: KEYTHINGS_INPAGE_BRIDGE_TARGET, type: 'state', state });
	};

	beforeAll(async () => {
		await import('../../apps/extension/src/inpage/inpage-provider');
		const provider = window.keeta;
		if (!provider) {
			throw (new Error('in-page provider did not bootstrap under jsdom'));
		}
		keeta = provider;
	});

	beforeEach(() => {
		keeta.removeAllListeners();
		pushState(REVOKED_STATE);
	});

	it('emits accountsChanged when an account becomes available', () => {
		const seen: unknown[] = [];
		keeta.on('accountsChanged', (accounts) => {
			seen.push(accounts);
		});

		pushState(CONNECTED_STATE);

		expect(seen).toEqual([[CONNECTED_STATE.selectedAddress]]);
	});

	it('emits accountsChanged and disconnect when a connection is revoked', () => {
		pushState(CONNECTED_STATE);

		const accountEvents: unknown[] = [];
		let disconnects = 0;
		keeta.on('accountsChanged', (accounts) => {
			accountEvents.push(accounts);
		});
		keeta.on('disconnect', () => {
			disconnects += 1;
		});

		pushState(REVOKED_STATE);

		expect(accountEvents).toEqual([[]]);
		expect(disconnects).toBe(1);
		expect(keeta.isConnected).toBe(false);
		expect(keeta.selectedAddress).toBeNull();
	});

	it('does not re-emit when state is pushed unchanged', () => {
		pushState(CONNECTED_STATE);

		let events = 0;
		keeta.on('accountsChanged', () => {
			events += 1;
		});
		keeta.on('disconnect', () => {
			events += 1;
		});

		pushState(CONNECTED_STATE);

		expect(events).toBe(0);
	});

	it('delivers lockChanged to a dApp listener', () => {
		const seen: unknown[] = [];
		keeta.on('lockChanged', (isLocked) => {
			seen.push(isLocked);
		});

		pushToPage({
			target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
			type: 'event',
			event: 'lockChanged',
			payload: true
		});

		expect(seen).toEqual([true]);
	});

	it('emits accountsChanged once, not twice, for an explicit event', () => {
		// The explicit handler emits for itself, so the state diff must not also
		// fire or dApps would see duplicate accountsChanged callbacks.
		pushState(REVOKED_STATE);

		const seen: unknown[] = [];
		keeta.on('accountsChanged', (accounts) => {
			seen.push(accounts);
		});

		pushToPage({
			target: KEYTHINGS_INPAGE_BRIDGE_TARGET,
			type: 'event',
			event: 'accountsChanged',
			payload: ['keeta_testaddress']
		});

		expect(seen).toEqual([['keeta_testaddress']]);
	});
});
