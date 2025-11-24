import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_STORAGE_KEY, UNLOCKED_SEED_SESSION_KEY } from '~/lib/session-keys';
import { SETTINGS_STORAGE_KEY } from '~/lib/settings';

const LOCK_EXPIRY_STORAGE_KEY = 'keeta.session.lock-expiry';
const AUTO_LOCK_ALARM_NAME = 'keeta.session.auto-lock';
const TEST_ACCOUNT = 'TEST_PUBLIC_KEY';

type SessionControllerInstance = typeof import('~/background/session-controller')['sessionController'];

type StorageAreaMock = {
  get: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
};

const createStorageArea = (store: Map<string, unknown>): StorageAreaMock => ({
  get: vi.fn(async (keys?: string[] | Record<string, unknown>) => {
    if (!keys) {
      return Object.fromEntries(store);
    }

    if (Array.isArray(keys)) {
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        result[key] = store.get(key);
      }
      return result;
    }

    if (typeof keys === 'string') {
      return { [keys]: store.get(keys) };
    }

    const result: Record<string, unknown> = {};
    for (const key of Object.keys(keys)) {
      result[key] = store.has(key) ? store.get(key) : (keys as Record<string, unknown>)[key];
    }
    return result;
  }),
  set: vi.fn(async (items: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(items)) {
      store.set(key, value);
    }
  }),
  remove: vi.fn(async (keys: string | string[]) => {
    const entries = Array.isArray(keys) ? keys : [keys];
    for (const key of entries) {
      store.delete(key);
    }
  }),
});

const deleteChromeGlobal = () => {
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete (globalThis as Record<string, unknown>).chrome;
};

// Mock the unlocked seed cache to handle the test scenarios
let mockHasValidSeed = false;
let mockSessionStore: Map<string, unknown> | null = null;

const broadcastLockChange = vi.fn(async () => undefined);

// Mock the wallet provider handler
vi.mock('~/background/wallet-provider-handler', () => ({
  walletProviderHandler: {
    broadcastLockChange,
  },
}));

// Mock the unlocked seed cache
vi.mock('~/background/unlocked-seed-cache', () => ({
  restoreUnlockedSeedCache: vi.fn(async (allowPersistence: boolean) => {
    if (!allowPersistence || !mockHasValidSeed) return null;
    // Check if the session store has the legacy seed
    const legacySeed = mockSessionStore?.get(UNLOCKED_SEED_SESSION_KEY);
    if (Array.isArray(legacySeed)) {
      // Clear legacy seed as the real implementation does
      mockSessionStore?.delete(UNLOCKED_SEED_SESSION_KEY);
      return null;
    }
    // Return the expected object structure with seed and expiresAt
    return {
      seed: new Uint8Array([1, 2, 3, 4]),
      expiresAt: null,
    };
  }),
  persistUnlockedSeedCache: vi.fn(async () => undefined),
  clearUnlockedSeedCache: vi.fn(async () => {
    mockHasValidSeed = false;
    mockSessionStore?.delete(UNLOCKED_SEED_SESSION_KEY);
  }),
}));

describe('session auto-lock behaviour', () => {
  let sessionController: SessionControllerInstance;
  let localStore: Map<string, unknown>;
  let sessionStore: Map<string, unknown>;
  let alarmListener: ((alarm: chrome.alarms.Alarm) => void) | null;
  let alarmsCreate: ReturnType<typeof vi.fn>;
  let alarmsClear: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00Z'));
    vi.resetModules();
    deleteChromeGlobal();
    broadcastLockChange.mockClear();
    mockHasValidSeed = false;

    localStore = new Map();
    sessionStore = new Map();
    mockSessionStore = sessionStore;
    alarmListener = null;

    localStore.set(SETTINGS_STORAGE_KEY, {
      autoLockMinutes: 5,
      requirePasswordPerTransaction: false,
      allowUnlockedSeedPersistence: true,
    });

    const local = createStorageArea(localStore);
    const session = createStorageArea(sessionStore);

    alarmsClear = vi.fn(async () => true);
    alarmsCreate = vi.fn();
    const alarmsAddListener = vi.fn((listener: (alarm: chrome.alarms.Alarm) => void) => {
      alarmListener = listener;
    });

    vi.stubGlobal('chrome', {
      runtime: {
        id: 'test-extension',
        onMessage: { addListener: vi.fn() },
      },
      storage: {
        local,
        session,
      },
      alarms: {
        clear: alarmsClear,
        create: alarmsCreate,
        onAlarm: { addListener: alarmsAddListener },
      },
    } as unknown as typeof chrome);
  });

  afterEach(() => {
    deleteChromeGlobal();
    vi.useRealTimers();
  });

  it('locks the session immediately when a persisted expiry is already past', async () => {
    const expiredAt = Date.now() - 45 * 60 * 1000;

    localStore.set(SESSION_STORAGE_KEY, {
      account: { publicKeyString: TEST_ACCOUNT },
      network: 'test',
      isLocked: false,
      failedAttempts: 0,
      lockoutUntil: null,
      nextAttemptAllowedAt: null,
      walletId: 'wallet-id',
    });
    localStore.set(LOCK_EXPIRY_STORAGE_KEY, expiredAt);
    // Set legacy seed array - the restoreUnlockedSeedCache mock will detect and clear it
    sessionStore.set(UNLOCKED_SEED_SESSION_KEY, [1, 2, 3, 4]);

    // Enable mock to have a valid seed that will be restored
    mockHasValidSeed = true;

    ({ sessionController } = await import('~/background/session-controller'));

    const state = await sessionController.getState();

    expect(state.session?.isLocked).toBe(true);
    expect(state.hasUnlockedSeed).toBe(false);
    expect(localStore.get(LOCK_EXPIRY_STORAGE_KEY)).toBeUndefined();
    // The legacy seed should be cleared by the restoreUnlockedSeedCache mock
    expect(sessionStore.get(UNLOCKED_SEED_SESSION_KEY)).toBeUndefined();
    expect(broadcastLockChange).toHaveBeenCalledWith(true);
  });

  it('locks the wallet when the scheduled alarm fires', async () => {
    const futureExpiry = Date.now() + 60 * 60 * 1000;

    localStore.set(SESSION_STORAGE_KEY, {
      account: { publicKeyString: TEST_ACCOUNT },
      network: 'test',
      isLocked: false,
      failedAttempts: 0,
      lockoutUntil: null,
      nextAttemptAllowedAt: null,
      walletId: 'wallet-id',
    });
    localStore.set(LOCK_EXPIRY_STORAGE_KEY, futureExpiry);
    // Don't set legacy seed array - use the mock instead
    
    // Mock that we have a valid seed for this test
    mockHasValidSeed = true;

    ({ sessionController } = await import('~/background/session-controller'));

    const initialState = await sessionController.getState();
    expect(initialState.session?.isLocked).toBe(false);
    expect(alarmListener).toBeTypeOf('function');

    vi.setSystemTime(new Date(futureExpiry + 1000));
    await sessionController.handleLockAlarm({ name: AUTO_LOCK_ALARM_NAME } as chrome.alarms.Alarm);

    const lockedState = await sessionController.getState();
    expect(lockedState.session?.isLocked).toBe(true);
    expect(localStore.get(LOCK_EXPIRY_STORAGE_KEY)).toBeUndefined();
    expect(sessionStore.get(UNLOCKED_SEED_SESSION_KEY)).toBeUndefined();
    expect(broadcastLockChange).toHaveBeenCalledWith(true);
  });

  it('schedules a chrome alarm when a session is initialised', async () => {
    const futureExpiry = Date.now() + 5 * 60 * 1000;

    localStore.set(SESSION_STORAGE_KEY, {
      account: { publicKeyString: TEST_ACCOUNT },
      network: 'test',
      isLocked: false,
      failedAttempts: 0,
      lockoutUntil: null,
      nextAttemptAllowedAt: null,
      walletId: 'wallet-id',
    });
    localStore.set(LOCK_EXPIRY_STORAGE_KEY, futureExpiry);
    mockHasValidSeed = true;

    ({ sessionController } = await import('~/background/session-controller'));

    await vi.waitFor(() => {
      expect(alarmsCreate).toHaveBeenCalled();
    });

    const calls = alarmsCreate.mock.calls;
    const lastCall = calls[calls.length - 1];
    expect(lastCall?.[0]).toBe(AUTO_LOCK_ALARM_NAME);
    expect(lastCall?.[1]).toMatchObject({ when: futureExpiry });
  });

  it('touchSession refreshes the scheduled deadline when unlocked', async () => {
    localStore.set(SESSION_STORAGE_KEY, {
      account: { publicKeyString: TEST_ACCOUNT },
      network: 'test',
      isLocked: false,
      failedAttempts: 0,
      lockoutUntil: null,
      nextAttemptAllowedAt: null,
      walletId: 'wallet-id',
    });
    mockHasValidSeed = true;

    ({ sessionController } = await import('~/background/session-controller'));

    alarmsCreate.mockClear();

    const state = await sessionController.touchSession();
    expect(state.session?.isLocked).toBe(false);

    await vi.waitFor(() => {
      expect(alarmsCreate).toHaveBeenCalled();
    });

    const calls = alarmsCreate.mock.calls;
    const lastCall = calls[calls.length - 1];
    const [, alarmOptions] = lastCall ?? [];
    expect(alarmOptions).toBeTruthy();
    if (alarmOptions && typeof alarmOptions === 'object') {
      const when = (alarmOptions as chrome.alarms.AlarmCreateInfo).when;
      expect(typeof when).toBe('number');
      expect((when ?? 0) > Date.now()).toBe(true);
    }
  });
});
