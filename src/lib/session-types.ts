export type SessionNetworkName = 'test' | 'main';

export interface SessionAccountSnapshot {
  publicKeyString: string;
}

export interface SessionData {
  account: SessionAccountSnapshot;
  network: SessionNetworkName;
  isLocked: boolean;
  failedAttempts: number;
  lockoutUntil: number | null;
  nextAttemptAllowedAt?: number | null;
  walletId?: string | null;
}

export interface SessionStateSnapshot {
  session: SessionData | null;
  lockTimeoutMs: number;
  hasMnemonic: boolean;
  hasUnlockedSeed: boolean;
}

export interface SessionSecretsSnapshot {
  mnemonic: string | null;
  unlockedSeed: number[] | null;
}

export interface SessionUnlockResult {
  success: boolean;
  error: string;
  remainingAttempts?: number;
}

export type SessionMismatchReason = 'account-mismatch' | 'seed-mismatch';

export type SessionControlRequest =
  | { type: 'keeta:session:get-state' }
  | { type: 'keeta:session:get-secrets' }
  | {
      type: 'keeta:session:save';
      payload: {
        publicKey: string;
        network: SessionNetworkName;
        seedHex: string | null;
        mnemonic?: string | null;
        walletId?: string | null;
      };
    }
  | { type: 'keeta:session:lock' }
  | { type: 'keeta:session:unlock'; password: string }
  | { type: 'keeta:session:clear' }
  | { type: 'keeta:session:touch' }
  | { type: 'keeta:session:set-lock-timeout'; minutes: number }
  | { type: 'keeta:session:set-unlocked-persistence'; enabled: boolean }
  | { type: 'keeta:session:record-mismatch'; reason: SessionMismatchReason }
  | { type: 'keeta:session:record-event'; event: string; details?: { [key: string]: unknown }};

export type SessionControlResponse =
  | { ok: true; kind: 'state'; state: SessionStateSnapshot }
  | { ok: true; kind: 'secrets'; state: SessionStateSnapshot; secrets: SessionSecretsSnapshot }
  | { ok: true; kind: 'unlock'; state: SessionStateSnapshot; unlock: SessionUnlockResult }
  | { ok: false; error: string };
