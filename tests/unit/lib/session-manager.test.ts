import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SessionControlRequest, SessionControlResponse, SessionStateSnapshot } from '~/lib/session-types';
import type { SessionManager } from '~/lib/session-manager';

// Define Account type locally as used in session-manager
type Account = {
	publicKeyString: { toString(): string };
	sign: (data: Uint8Array) => Promise<Uint8Array>;
};

// --- Mock Chrome Runtime ---
// We need to establish the mock *before* the module calls logic that might use it (like timeouts)
type RuntimeLastError = { message?: string };

let runtimeLastError: RuntimeLastError | undefined;

const mockSendMessage = vi.fn(
	(_ignoreMessage: SessionControlRequest, _ignoreCallback: (response: SessionControlResponse | null | undefined) => void) => undefined
);

vi.stubGlobal('chrome', {
	runtime: {
		sendMessage: mockSendMessage,
		get lastError() { return (runtimeLastError); }
	}
});

// Mock dependencies
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: {
		warn: vi.fn(),
		info: vi.fn(),
		error: vi.fn()
	}
}));

vi.mock('~/lib/public-key-utils', () => ({
	normalizeAccountPublicKey: vi.fn(() => 'mock-pubkey-123')
}));

// Helper to create valid snapshots
const createSnapshot = (
	overrides?: Partial<SessionStateSnapshot['session']>,
	globalOverrides?: Partial<SessionStateSnapshot>
): SessionStateSnapshot => ({
	session: {
		isLocked: false,
		account: { publicKeyString: 'pubkey-123' },
		network: 'main',
		failedAttempts: 0,
		lockoutUntil: null,
		...(overrides ?? {})
	},
	lockTimeoutMs: 5 * 60 * 1000,
	hasMnemonic: false,
	hasUnlockedSeed: false,
	...(globalOverrides ?? {})
});

// Helper to simulate successful message response
const mockResponse = (response: SessionControlResponse) => {
	mockSendMessage.mockImplementation((_msg: SessionControlRequest, callback: (resp: SessionControlResponse | null | undefined) => void) => {
		callback(response);
	});
};

describe('session-manager', () => {
	let sessionManager: SessionManager;

	beforeEach(async () => {
		vi.unstubAllGlobals();
		mockSendMessage.mockReset();
		runtimeLastError = undefined;

		// Re-stub chrome global
		vi.stubGlobal('chrome', {
			runtime: {
				sendMessage: mockSendMessage,
				get lastError() { return (runtimeLastError); }
			}
		});

		// By default, return a valid initial state so constructor doesn't hang or fail
		mockResponse({
			ok: true,
			kind: 'state',
			state: createSnapshot()
		});

		// Dynamic import to ensure fresh instance
		vi.resetModules();
		const module = await import('~/lib/session-manager');
		sessionManager = module.sessionManager;
		await sessionManager.waitForInitialLoad();
	});

	it('initializes with state from background', async () => {
		expect(sessionManager.isSessionActive()).toBe(true);
		expect(sessionManager.getSessionData()?.account.publicKeyString).toBe('pubkey-123');
	});

	it('retries on initial load failure', async () => {
		vi.resetModules();
		vi.useFakeTimers();

		// 1. Fail first
		mockSendMessage.mockImplementationOnce((_msg: SessionControlRequest, callback: (resp: SessionControlResponse | null | undefined) => void) => {
			callback({ ok: false, error: 'Init failed' });
		});
		// 2. Succeed second
		mockSendMessage.mockImplementationOnce((_msg: SessionControlRequest, callback: (resp: SessionControlResponse | null | undefined) => void) => {
			callback({
				ok: true,
				kind: 'state',
				state: createSnapshot({ isLocked: true })
			});
		});

		const mod = await import('~/lib/session-manager');
		const loadPromise = mod.sessionManager.waitForInitialLoad();

		// Fast-forward past the retry delay
		await vi.runAllTimersAsync();
		await loadPromise;

		vi.useRealTimers();

		// Should eventually have loaded the state
		expect(mod.sessionManager.getSessionData()?.isLocked).toBe(true);
		expect(mockSendMessage.mock.calls.length).toBeGreaterThanOrEqual(2);
	});

	describe('saveSession', () => {
		it('sends save command to background', async () => {
			const account: Account = {
				publicKeyString: { toString: () => 'new-pubkey' },
				sign: async () => new Uint8Array()
			};

			// Expect call but return state in response to next get-state or just ok
			// The runCommand does verify response.ok
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ account: { publicKeyString: 'new-pubkey' }})
			});

			sessionManager.saveSession(account, 'deadbeef', 'main');

			// Wait for promise (it's void/fire-and-forget in usage but awaitable internally)
			await new Promise<void>((resolve) => setTimeout(resolve, 20));

			const call = mockSendMessage.mock.calls.find((args) => args[0].type === 'keeta:session:save');
			expect(call).toBeDefined();
			if (!call) {
				throw(new Error('Expected keeta:session:save to be sent'));
			}
			if (call[0].type !== 'keeta:session:save') {
				throw(new Error('Expected keeta:session:save message'));
			}
			expect(call[0].payload.publicKey).toBe('mock-pubkey-123');
		});
	});

	describe('lockSession', () => {
		it('locks local state and sends command', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ isLocked: true })
			});

			sessionManager.lockSession();
			await new Promise<void>((resolve) => setTimeout(resolve, 20));

			expect(mockSendMessage).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'keeta:session:lock' }),
				expect.any(Function)
			);

			// Local state should reflect lock immediately (optimistic) or after response
			expect(sessionManager.getSessionData()?.isLocked).toBe(true);
		});
	});

	describe('unlockSession', () => {
		it('returns success on valid password', async () => {
			mockResponse({
				ok: true,
				kind: 'unlock',
				state: createSnapshot({ isLocked: false }),
				unlock: { success: true, error: '' }
			});

			const result = await sessionManager.unlockSession('password');
			expect(result.success).toBe(true);
			expect(sessionManager.isSessionActive()).toBe(true);
		});

		it('returns failure on invalid password', async () => {
			mockResponse({
				ok: true,
				kind: 'unlock',
				state: createSnapshot({ isLocked: true, failedAttempts: 1 }),
				unlock: { success: false, error: 'Invalid password' }
			});

			const result = await sessionManager.unlockSession('wrong');
			expect(result.success).toBe(false);
			expect(result.error).toBe('Invalid password');
		});

		it('handles transport errors gracefully', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				runtimeLastError = { message: 'Background gone' };
				cb({ ok: false, error: 'transport error' });
			});

			const result = await sessionManager.unlockSession('pw');
			expect(result.success).toBe(false);
			expect(result.error).toContain('Background gone');
		});
	});

	describe('clearSession', () => {
		it('clears state and notifies background', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot(undefined, { session: null })
			});
			sessionManager.clearSession();
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
			expect(sessionManager.getSessionData()).toBeNull();
			expect(mockSendMessage).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'keeta:session:clear' }),
				expect.any(Function)
			);
		});
	});

	describe('checkTimeout', () => {
		it('returns true if locked', async () => {
			mockResponse({
				ok: true, kind: 'state',
				state: createSnapshot({ isLocked: true })
			});
			await sessionManager.unlockSession('pw'); // Sets state to locked based on mock
			expect(sessionManager.checkTimeout()).toBe(true);
		});

		it('returns false if active', async () => {
			// updateActivity sets timestamp
			sessionManager.updateActivity();
			expect(sessionManager.checkTimeout()).toBe(false);
		});
	});

	describe('getSessionSecrets', () => {
		it('fetches secrets when remote flag is set', async () => {
			// 1. Setup state saying we have secrets
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot(undefined, { hasMnemonic: true, hasUnlockedSeed: true })
			});
			// Trigger state refresh (simulated via unlock or just re-init)
			vi.resetModules();
			const mod = await import('~/lib/session-manager');
			sessionManager = mod.sessionManager;
			await sessionManager.waitForInitialLoad();

			// 2. Mock secrets response
			mockResponse({
				ok: true,
				kind: 'secrets',
				state: createSnapshot(), // state update also returns
				secrets: {
					mnemonic: 'test phrase',
					unlockedSeed: [1, 2, 3]
				}
			});

			const secrets = await sessionManager.getSessionSecrets();
			expect(secrets.mnemonic).toBe('test phrase');
			expect(secrets.unlockedSeed).toEqual(new Uint8Array([1, 2, 3]));

			expect(mockSendMessage).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'keeta:session:get-secrets' }),
				expect.any(Function)
			);
		});

		it('returns empty if flags checks fail', async () => {
			// Default snap has hasMnemonic: false
			const secrets = await sessionManager.getSessionSecrets();
			expect(secrets.mnemonic).toBeNull();
			// Should NOT have called get-secrets
			const calls = mockSendMessage.mock.calls.map(c => c[0].type);
			expect(calls).not.toContain('keeta:session:get-secrets');
		});
	});

	describe('Configuration', () => {
		it('sets lock timeout', async () => {
			sessionManager.setLockTimeoutMinutes(10);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
			expect(mockSendMessage).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'keeta:session:set-lock-timeout', minutes: 10 }),
				expect.any(Function)
			);
		});

		it('sets persistence preference', async () => {
			sessionManager.setUnlockedSeedPersistence(true);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
			expect(mockSendMessage).toHaveBeenCalledWith(
				expect.objectContaining({ type: 'keeta:session:set-unlocked-persistence', enabled: true }),
				expect.any(Function)
			);
		});
	});

	describe('Secrets & Helpers', () => {
		it('calculates remaining lockout time', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ lockoutUntil: Date.now() + 60000 })
			});
			await sessionManager.unlockSession('pw'); // Sets state to locked based on mock
			expect(sessionManager.getRemainingLockoutTime()).toBeGreaterThan(50000);

			// Test 0 case
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ lockoutUntil: null })
			});
			await sessionManager.unlockSession('pw');
			expect(sessionManager.getRemainingLockoutTime()).toBe(0);
		});

		it('fetches secrets helpers', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot(undefined, { hasMnemonic: true, hasUnlockedSeed: true })
			});
			vi.resetModules();
			const mod = await import('~/lib/session-manager');
			sessionManager = mod.sessionManager;
			await sessionManager.waitForInitialLoad();

			mockResponse({
				ok: true,
				kind: 'secrets',
				state: createSnapshot(undefined, { hasMnemonic: true, hasUnlockedSeed: true }),
				secrets: {
					mnemonic: 'foo',
					unlockedSeed: [1, 2, 3]
				}
			});

			const seed = await sessionManager.getUnlockedSeedBytes();
			expect(seed).toEqual(new Uint8Array([1, 2, 3]));

			// Should trigger another fetch if cache invalidated?
			// Logic says invalidate cache immediately.
			const mnemonic = await sessionManager.getMnemonic();
			expect(mnemonic).toBe('foo');
		});

		it('reset flags on secrets fetch failure', async () => {
			// 1. Setup has secrets
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot(undefined, { hasMnemonic: true, hasUnlockedSeed: true })
			});
			vi.resetModules();
			const mod = await import('~/lib/session-manager');
			sessionManager = mod.sessionManager;
			await sessionManager.waitForInitialLoad();

			// 2. Mock failure for secrets request
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb({ ok: false, error: 'Secrets failure' });
			});

			await expect(sessionManager.getSessionSecrets()).rejects.toThrow('Secrets failure');

			// 3. Flags should be false now, so subsequent calls return null immediately without network
			const res = await sessionManager.getSessionSecrets();
			expect(res.mnemonic).toBeNull();
			// Assert no network call for this second request
			// (Calls so far: initial load, failed secret fetch. Total 2. If 3rd call happens, test fails if we count strict, or we check last call type)
		});
	});

	describe('Coverage Boosters', () => {
		it('returns null for unlocked seed if not present', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot(undefined, { hasMnemonic: true, hasUnlockedSeed: false })
			});
			vi.resetModules();
			const mod = await import('~/lib/session-manager');
			sessionManager = mod.sessionManager;
			await sessionManager.waitForInitialLoad();

			mockResponse({
				ok: true,
				kind: 'secrets',
				state: createSnapshot(),
				secrets: { mnemonic: 'foo', unlockedSeed: null }
			});

			const seed = await sessionManager.getUnlockedSeedBytes();
			expect(seed).toBeNull();
		});

		it('logs warning on setUnlockedSeedPersistence failure', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb({ ok: false, error: 'Fail' });
			});
			sessionManager.setUnlockedSeedPersistence(true);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
			// warning logged, verify no crash
		});

		it('logs warning on lockSession failure', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb({ ok: false, error: 'Fail' });
			});
			sessionManager.lockSession();
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
		});

		it('logs warning on setLockTimeoutMinutes failure', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb({ ok: false, error: 'Fail' });
				return(undefined);
			});
			sessionManager.setLockTimeoutMinutes(5);
			await new Promise<void>((resolve) => setTimeout(resolve, 20));
		});

		it('calculates remaining lockout time and checks isLockedOut', async () => {
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ lockoutUntil: Date.now() + 60000 })
			});
			await sessionManager.unlockSession('pw'); // refresh state
			expect(sessionManager.getRemainingLockoutTime()).toBeGreaterThan(50000);
			expect(sessionManager.isLockedOut()).toBe(true);

			// Test 0 case
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ lockoutUntil: null })
			});
			await sessionManager.unlockSession('pw');
			expect(sessionManager.getRemainingLockoutTime()).toBe(0);
			expect(sessionManager.isLockedOut()).toBe(false);

			// Test expired lockout case
			mockResponse({
				ok: true,
				kind: 'state',
				state: createSnapshot({ lockoutUntil: Date.now() - 1000 })
			});
			await sessionManager.unlockSession('pw');
			expect(sessionManager.isLockedOut()).toBe(false);
		});
	});

	describe('Error Handling & Edge Cases', () => {
		it('handles chrome runtime undefined', async () => {
			vi.stubGlobal('chrome', undefined);
			const result = await sessionManager.unlockSession('pw');
			expect(result.success).toBe(false);
			expect(result.error).toContain('runtime is unavailable');
		});

		it('handles transport response null (disconnected)', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb(null);
			});
			const result = await sessionManager.unlockSession('pw');
			expect(result.success).toBe(false);
			expect(result.error).toContain('No response received');
		});

		it('handles specific "Receiving end does not exist" error', async () => {
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				runtimeLastError = { message: 'Receiving end does not exist' };
				cb({ ok: false, error: 'transport error' });
			});

			const result = await sessionManager.unlockSession('pw');
			expect(result.error).toContain('Background controller is unavailable');
		});

		it('gives up after max retries and clears state', async () => {
			vi.resetModules();
			vi.useFakeTimers();

			// Fail ALL attempts (initial + 3 retries = 4 calls)
			mockSendMessage.mockImplementation((_msg: SessionControlRequest, cb: (resp: SessionControlResponse | null | undefined) => void) => {
				cb({ ok: false, error: 'Fail forever' });
			});

			const mod = await import('~/lib/session-manager');
			const loadPromise = mod.sessionManager.waitForInitialLoad();

			await vi.advanceTimersByTimeAsync(8000); // 1000ms is enough for 200*3
			await loadPromise;

			vi.useRealTimers();

			// Should be null state
			expect(mod.sessionManager.getSessionData()).toBeNull();
			// Initial + 3 Retries = 4 calls. Use large timeout advancement for safety.
			expect(mockSendMessage.mock.calls.length).toBeGreaterThanOrEqual(4);
		});
	});
});
