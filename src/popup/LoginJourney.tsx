import React from 'react';
import { generateMnemonic } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';

import type { DecryptedSecret } from '~/lib/secure-store';
import {
  decryptSeed,
  encryptSeed,
  migrateStoredSecret,
  secureStoreGet,
  secureStoreSet,
} from '~/lib/secure-store';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { getActiveId, loadWallets, saveWallets, setActiveId, type WalletMeta } from '~/lib/wallet-store';
import { normaliseMnemonic, accountFromSeed, hexStringToBytes } from '~/lib/keeta-utils';
import { isWalletNameDuplicate, nextAvailableName } from '~/lib/wallet-name-utils';
import { parseSecretInput } from '~/lib/secret-parsing';
import { copyTextToClipboardSecure, CLIPBOARD_CLEAR_DELAY_MS } from '~/lib/clipboard';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from './hooks/useSlidingPanels';
import { v4 as uuidv4 } from 'uuid';
import { BackButton, Button, Input } from '~/components/ui';
import ActionButton from './components/ActionButton';

import {
  ArrowLeft,
  Download,
  ShieldCheck,
  Sparkles,
  Eye,
  EyeOff,
  Check,
  Fingerprint,
  Wallet,
  Unlock,
  Loader2,
  Plus,
  KeySquare,
  ListChecks,
  WandSparkles,
  CheckCircle2,
} from 'lucide-react';
import { secureLogger } from '~/lib/secure-logger';

const isTestEnvironment = typeof (globalThis as { vitest?: unknown }).vitest !== 'undefined';

type Step = 'landing' | 'create' | 'backup' | 'challenge' | 'import' | 'unlock';

const STEP_FLOW: Step[] = ['landing', 'create', 'backup', 'challenge', 'import', 'unlock'];

const waitForNextFrame = () =>
  new Promise<void>(resolve => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => {
        resolve();
      });
      return;
    }

    setTimeout(resolve, 0);
  });

function getSecureRandomInt(maxExclusive: number): number {
  if (maxExclusive <= 0) {
    throw new Error('Maximum value must be positive');
  }
  const cryptoObj = globalThis.crypto || (globalThis as { msCrypto?: Crypto }).msCrypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error('Secure random generator is unavailable');
  }

  const randomBuffer = new Uint32Array(1);
  const maxUint32 = 0xffffffff;
  const limit = Math.floor((maxUint32 + 1) / maxExclusive) * maxExclusive;

  let value = maxUint32;
  while (value >= limit) {
    cryptoObj.getRandomValues(randomBuffer);
    value = randomBuffer[0];
  }

  return value % maxExclusive;
}

function generateUniqueRandomIndices(count: number, upperBound: number): number[] {
  const indices = new Set<number>();
  while (indices.size < count) {
    indices.add(getSecureRandomInt(upperBound));
  }
  return Array.from(indices);
}

type PasswordRequirement = {
  label: string;
  test: (value: string) => boolean;
};

const PASSWORD_REQUIREMENTS: readonly PasswordRequirement[] = [
  { label: '12+ chars', test: (value) => value.length >= 12 },
  { label: 'lowercase', test: (value) => /[a-z]/.test(value) },
  { label: 'uppercase', test: (value) => /[A-Z]/.test(value) },
  { label: 'number', test: (value) => /[0-9]/.test(value) },
  { label: 'symbol', test: (value) => /[^A-Za-z0-9]/.test(value) },
];

const PASSWORD_REQUIREMENTS_SCHEMA = PASSWORD_REQUIREMENTS.reduce<z.ZodString>(
  (schema, requirement) => schema.refine(requirement.test, { message: requirement.label }),
  z.string(),
);

const PASSWORD_BONUS_REQUIREMENTS: readonly PasswordRequirement[] = [
  { label: '16+ chars', test: (value) => value.length >= 16 },
];

/**
 * Enhanced Password Strength Validation
 * 
 * Implements industry-standard password strength requirements following
 * NIST SP 800-63B and OWASP guidelines for cryptocurrency wallets.
 * 
 * Minimum Requirements (Score >= 6):
 * - At least 12 characters (enforced regardless of complexity)
 * - Mix of lowercase and uppercase letters
 * - At least one number
 * - At least one special character
 * - Bonus points for 16+ character passwords
 * 
 * Security rationale:
 * - 12-char minimum provides ~70 bits of entropy with mixed character sets
 * - Protects against dictionary attacks and credential stuffing
 * - Balances security with usability for wallet protection
 * 
 * @param password - Password string to evaluate
 * @returns Score (0-7) and user-friendly feedback for missing requirements
 */
const getPasswordStrength = (password: string): { score: number; feedback: string; valid: boolean } => {
  const baseScore = PASSWORD_REQUIREMENTS.reduce(
    (total, requirement) => total + (requirement.test(password) ? 1 : 0),
    0,
  );
  const bonusScore = PASSWORD_BONUS_REQUIREMENTS.reduce(
    (total, requirement) => total + (requirement.test(password) ? 1 : 0),
    0,
  );
  const score = baseScore + bonusScore;
  const validation = PASSWORD_REQUIREMENTS_SCHEMA.safeParse(password);
  if (validation.success) {
    const strongFeedback = bonusScore > 0 ? 'Strong (16+ chars)' : 'Strong';
    return { score, feedback: strongFeedback, valid: true };
  }

  const missing = validation.error.issues.map((issue) => issue.message);
  const uniqueMissing = Array.from(new Set(missing));
  return { score, feedback: uniqueMissing.join(', '), valid: false };
};

/**
 * Check if password meets minimum security requirements
 * 
 * Enforces:
 * - Score >= 6 (strong password)
 * - Minimum 12 characters (non-negotiable)
 * 
 * This prevents users from creating weak passwords that could
 * compromise their wallet security even if encrypted with strong Argon2.
 * 
 * @param password - Password to validate
 * @returns true if password meets all security requirements
 */
const isPasswordStrong = (password: string): boolean => PASSWORD_REQUIREMENTS_SCHEMA.safeParse(password).success;

// Password input component with visibility toggle and strength indicator
const PasswordInput: React.FC<{
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  showPassword: boolean;
  onToggleVisibility: () => void;
  onKeyPress?: (event: React.KeyboardEvent) => void;
  showStrength?: boolean;
}> = ({ id, value, onChange, placeholder, showPassword, onToggleVisibility, onKeyPress, showStrength = false }) => {
  const strength = showStrength ? getPasswordStrength(value) : null;
  const strengthClass = strength
    ? strength.valid
      ? 'password-strength-strong'
      : strength.score >= 3
        ? 'password-strength-medium'
        : 'password-strength-weak'
    : '';

  return (
    <div>
      <div className="password-input-container">
        <Input
          id={id}
          type={showPassword ? 'text' : 'password'}
          className="glass-input input-full"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyPress={onKeyPress}
        />
        <Button
          type="button"
          className="password-toggle-btn"
          onClick={onToggleVisibility}
          title={showPassword ? 'Hide password' : 'Show password'}
          variant="surface"
          size="compact"
        >
          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
        </Button>
      </div>
      {showStrength && (
        <div className={`password-strength ${strengthClass}`}>
          <div className="password-strength-bar">
            {strength && value ? (
              <div className={`password-strength-fill password-strength-fill--${
                strength.valid ? 'strong' : strength.score >= 3 ? 'medium' : 'weak'
              }`} />
            ) : null}
          </div>
          <span>{strength && value ? strength.feedback : ''}</span>
        </div>
      )}
    </div>
  );
};

const shortIdentifier = (value: string) => {
  if (!value) return '';
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
};

const AVATAR_VIDEO_URL = new URL('../../icons/animated2.mp4', import.meta.url).href;

const DEFAULT_NETWORK: WalletMeta['network'] = 'test';
const MAX_WALLETS = 3;
const WALLET_LIMIT_MESSAGE =
  'You can store up to 3 wallets on this device. To add another, delete a wallet from Wallet Settings first.';

const deriveAddressFromSeed = async (seedInput: string): Promise<string | undefined> => {
  try {
    // Prefer SDK passphrase path for string inputs via canonical wrapper
    const account = await accountFromSeed(seedInput, 0);
    const address = KeetaNet.lib.Account.toPublicKeyString(account);
    return typeof address === 'string' ? address : undefined;
  } catch (err) {
    secureLogger.warn('deriveAddressFromSeed failed', err);
    return undefined;
  }
};

const buildWalletMeta = async (
  id: string,
  name: string,
  seedInput: string,
  network: WalletMeta['network'] = DEFAULT_NETWORK,
): Promise<WalletMeta> => ({
  id,
  name,
  address: (await deriveAddressFromSeed(seedInput)) || '',
  network,
});

export default function LoginJourney({ onDone }: { onDone?: () => void }) {
  const { connect, account, loading, network: activeNetwork } = useKeeta(
    state => ({
      connect: state.connect,
      account: state.account,
      loading: state.loading,
      network: state.network,
    }),
    shallow,
  );

  const {
    active: currentStep,
    previous: previousStep,
    direction,
    animating,
    goTo: goToStepInternal,
    scheduleAfterTransition,
  } = useSlidingPanels<Step>({
    initial: 'landing',
    order: STEP_FLOW,
    duration: SLIDING_PANEL_TRANSITION_DURATION,
  });
  const [wallets, setWallets] = React.useState<WalletMeta[]>([]);
  const [selectedWalletId, setSelectedWalletId] = React.useState<string | null>(null);
  const [mnemonic, setMnemonic] = React.useState<string | null>(null);

  const [createName, setCreateName] = React.useState('');
  const [createPassword, setCreatePassword] = React.useState('');
  const [createConfirm, setCreateConfirm] = React.useState('');

  const [importText, setImportText] = React.useState('');
  const [importName, setImportName] = React.useState('');
  const [importPassword, setImportPassword] = React.useState('');
  const [importConfirm, setImportConfirm] = React.useState('');

  const [unlockPassword, setUnlockPassword] = React.useState('');

  const [error, setError] = React.useState<string | null>(null);
  const [banner, setBanner] = React.useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Landing page wallet limit notice
  const [showWalletLimitNotice, setShowWalletLimitNotice] = React.useState(false);

  const [createNameTouched, setCreateNameTouched] = React.useState(false);
  const [importNameTouched, setImportNameTouched] = React.useState(false);

  // Password visibility states
  const [showCreatePassword, setShowCreatePassword] = React.useState(false);
  const [showCreateConfirm, setShowCreateConfirm] = React.useState(false);
  const [showImportPassword, setShowImportPassword] = React.useState(false);
  const [showImportConfirm, setShowImportConfirm] = React.useState(false);
  const [showUnlockPassword, setShowUnlockPassword] = React.useState(false);

  // Copy to clipboard states
  const [showCopyNotification, setShowCopyNotification] = React.useState(false);
  const copyTimeoutRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  // Password matching states
  const [passwordMatchStatus, setPasswordMatchStatus] = React.useState<'none' | 'match' | 'mismatch'>('none');
  const [importPasswordMatchStatus, setImportPasswordMatchStatus] = React.useState<'none' | 'match' | 'mismatch'>('none');

  // Recovery phrase validation state
  const [recoveryPhraseError, setRecoveryPhraseError] = React.useState<string | null>(null);

  // Landing avatar state
  const [avatarLoadError, setAvatarLoadError] = React.useState(false);
  
  // Wallet name validation states
  const [createNameError, setCreateNameError] = React.useState<string | null>(null);
  const [importNameError, setImportNameError] = React.useState<string | null>(null);
  
  // Challenge step states
  const [challengeWords, setChallengeWords] = React.useState<{ word: string; position: number }[]>([]);
  const [challengeAnswers, setChallengeAnswers] = React.useState<{ [key: number]: string }>({});
  const [challengeComplete, setChallengeComplete] = React.useState(false);

  // Wallet dropdown state

  const hasReachedWalletLimit = wallets.length >= MAX_WALLETS;

  const applyWallets = React.useCallback((list: WalletMeta[], preferredId?: string | null) => {
    setWallets(list);
    setSelectedWalletId((prev) => {
      if (preferredId && list.some((wallet) => wallet.id === preferredId)) {
        return preferredId;
      }

      if (prev && list.some((wallet) => wallet.id === prev)) {
        return prev;
      }

      return list[0]?.id ?? null;
    });
  }, []);

  const validateCreateWalletName = React.useCallback((name: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setCreateNameError(null);
      return false;
    }

    if (isWalletNameDuplicate(wallets, trimmedName)) {
      setCreateNameError('Wallet name already exists');
      return false;
    }

    setCreateNameError(null);
    return true;
  }, [wallets]);

  const validateImportWalletName = React.useCallback((name: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setImportNameError(null);
      return false;
    }

    if (isWalletNameDuplicate(wallets, trimmedName)) {
      setImportNameError('Wallet name already exists');
      return false;
    }

    setImportNameError(null);
    return true;
  }, [wallets]);

  React.useEffect(() => {
    let ignore = false;
    (async () => {
      const [list, activeId] = await Promise.all([loadWallets(), getActiveId()]);
      if (ignore) return;
      applyWallets(list, activeId);
      if (!createNameTouched) {
        setCreateName(nextAvailableName(list));
      }
      if (!importNameTouched) {
        setImportName(nextAvailableName(list));
      }
    })();
    return () => {
      ignore = true;
    };
  }, [applyWallets, createNameTouched, importNameTouched]);

  // Re-validate wallet names when wallets list changes
  React.useEffect(() => {
    if (createNameTouched) {
      validateCreateWalletName(createName);
    }
    if (importNameTouched) {
      validateImportWalletName(importName);
    }
  }, [wallets, createName, importName, createNameTouched, importNameTouched, validateCreateWalletName, validateImportWalletName]);

  React.useEffect(() => {
    setError(null);
  }, [currentStep]);

  React.useEffect(() => {
    if (currentStep !== 'landing') {
      setShowWalletLimitNotice(false);
    }
  }, [currentStep]);

  React.useEffect(() => {
    if (currentStep === 'landing') {
      setAvatarLoadError(false);
    }
  }, [currentStep]);

  const goToStep = React.useCallback((next: Step) => goToStepInternal(next), [goToStepInternal]);

  const goHome = React.useCallback(() => {
    const changed = goToStep('landing');
    setBusy(false);
    if (!changed) {
      setMnemonic(null);
      return;
    }
    scheduleAfterTransition(() => {
      setMnemonic(null);
      setPasswordMatchStatus('none');
      setImportPasswordMatchStatus('none');
      setRecoveryPhraseError(null);
      setCreateNameError(null);
      setImportNameError(null);
      setShowCopyNotification(false);
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    });
  }, [goToStep, scheduleAfterTransition]);

  const goBack = React.useCallback(() => {
    // Import step should always go back to landing page
    if (currentStep === 'import') {
      goHome();
      return;
    }
    
    // Unlock step should always go back to landing page
    if (currentStep === 'unlock') {
      goHome();
      return;
    }
    
    const currentIndex = STEP_FLOW.indexOf(currentStep);
    if (currentIndex > 0) {
      const previousStep = STEP_FLOW[currentIndex - 1];
      goToStep(previousStep);
    } else {
      // If we're at the first step, go home
      goHome();
    }
  }, [currentStep, goToStep, goHome]);

  // Cleanup timeout on unmount
  React.useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) {
        clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  const ensurePasswordStrength = (value: string) => isPasswordStrong(value);

  // Handle Enter key press
  const handleKeyPress = (event: React.KeyboardEvent, action: () => void) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      
      // Validate for create step
      if (action === handleStartCreate && !arePasswordsValid()) {
        return;
      }
      
      action();
    }
  };

  const handleStartCreate = () => {
    if (wallets.length >= MAX_WALLETS) {
      setError(WALLET_LIMIT_MESSAGE);
      return;
    }

    const trimmedName = createName.trim();
    if (!trimmedName) {
      setError('Give your wallet a name before continuing.');
      return;
    }
    if (createNameError) {
      setError('Please fix the wallet name error before continuing.');
      return;
    }
    if (!createPassword) {
      setError('Create a password before continuing.');
      return;
    }
    if (!createConfirm) {
      setError('Confirm your password before continuing.');
      return;
    }
    if (!arePasswordsValid()) {
      setError('Passwords do not match.');
      return;
    }
    if (!ensurePasswordStrength(createPassword)) {
      const strength = getPasswordStrength(createPassword);
      setError(`Weak password. Need: ${strength.feedback}`);
      return;
    }
    const phrase = generateMnemonic(english, 256);
    setMnemonic(phrase);
    goToStep('backup');
  };

  const handleConfirmBackup = async () => {
    if (!mnemonic) return;
    setBusy(true);
    await waitForNextFrame();
    setError(null);

    try {
      // Generate challenge words (3 random positions from the mnemonic)
      const words = mnemonic.split(' ');
      const uniquePositions = generateUniqueRandomIndices(3, words.length);

      setChallengeWords(uniquePositions.map(pos => ({ word: words[pos], position: pos })));
      
      // Reset challenge state
      setChallengeAnswers({});
      setChallengeComplete(false);
      
      goToStep('challenge');
    } catch (err) {
      secureLogger.error('Failed to generate challenge:', err);
      setError('Failed to generate challenge. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleChallengeComplete = async () => {
    if (!mnemonic) return;
    setBusy(true);
    await waitForNextFrame();
    setError(null);
    if (wallets.length >= MAX_WALLETS) {
      setError(WALLET_LIMIT_MESSAGE);
      setBusy(false);
      return;
    }
    let seedBytes: Uint8Array | null = null;
    
    try {
      const trimmedName = createName.trim();
      const normalisedMnemonic = normaliseMnemonic(mnemonic);
      // Use Keeta SDK's native seedFromPassphrase instead of BIP39 mnemonicToEntropy
      const keetaSeed = await KeetaNet.lib.Account.seedFromPassphrase(normalisedMnemonic, { asString: true }) as string;
      seedBytes = hexStringToBytes(keetaSeed);
      const stored = await encryptSeed(seedBytes, createPassword, normalisedMnemonic);
      const id = uuidv4();
      await secureStoreSet(id, stored);
      const walletMeta = await buildWalletMeta(id, trimmedName, normalisedMnemonic, activeNetwork ?? DEFAULT_NETWORK);
      const updated = [...wallets, walletMeta];
      await saveWallets(updated);
      await setActiveId(id);
      applyWallets(updated, id);
      setMnemonic(null);
      setCreatePassword('');
      setCreateConfirm('');
      setCreateNameTouched(false);
      setImportNameTouched(false);
      const nextName = nextAvailableName(updated);
      setCreateName(nextName);
      setImportName(nextName);
      try {
        await connect?.(normalisedMnemonic, { walletId: id });
        onDone?.();
      } catch (connectErr) {
        secureLogger.error('connect failed after create', connectErr);
        setBanner({
          type: 'error',
          message:
            'Wallet created and stored, but we could not connect automatically. Use "Unlock saved wallet" with your password.',
        });
        goHome();
      }
    } catch (err) {
      secureLogger.error('finishCreate', err);
      setError('We could not finish creating your wallet. Please try again.');
    } finally {
      if (seedBytes) seedBytes.fill(0);
      setBusy(false);
    }
  };

  const handleImport = async () => {
    // Show loading spinner immediately on click for instant feedback
    setBusy(true);
    setError(null);
    setRecoveryPhraseError(null);
    
    if (wallets.length >= MAX_WALLETS) {
      setError(WALLET_LIMIT_MESSAGE);
      setBusy(false);
      return;
    }
    
    // Validate inputs after setting busy state
    if (!validateRecoveryPhrase(importText)) {
      setBusy(false);
      return;
    }
    const trimmedName = importName.trim();
    if (!trimmedName) {
      setError('Name your wallet so you can recognise it later.');
      setBusy(false);
      return;
    }
    if (importNameError) {
      setError('Please fix the wallet name error before continuing.');
      setBusy(false);
      return;
    }
    if (!importPassword.trim()) {
      setError('Please enter a password to secure your wallet.');
      setBusy(false);
      return;
    }
    if (!ensurePasswordStrength(importPassword)) {
      const strength = getPasswordStrength(importPassword);
      setError(`Weak password. Need: ${strength.feedback}`);
      setBusy(false);
      return;
    }
    if (!areImportPasswordsValid()) {
      setError('Passwords do not match.');
      setBusy(false);
      return;
    }
    
    // All validations passed, proceed with import
    await waitForNextFrame();
    
    let seedBytes: Uint8Array | null = null;
    try {
      const parsed = await parseSecretInput(importText);
      seedBytes = parsed.bytes;
      // const seedHex = parsed.seedHex;
      const stored = await encryptSeed(seedBytes, importPassword, parsed.mnemonic);
      const id = uuidv4();
      await secureStoreSet(id, stored);
      const connectInput = parsed.mnemonic ?? parsed.seedHex;
      const walletMeta = await buildWalletMeta(
        id,
        trimmedName,
        connectInput,
        activeNetwork ?? DEFAULT_NETWORK,
      );
      const updated = [...wallets, walletMeta];
      await saveWallets(updated);
      await setActiveId(id);
      applyWallets(updated, id);
      setImportText('');
      setImportPassword('');
      setImportConfirm('');
      setCreateNameTouched(false);
      setImportNameTouched(false);
      const nextName = nextAvailableName(updated);
      setCreateName(nextName);
      setImportName(nextName);
      try {
        await connect?.(connectInput, { walletId: id });
        onDone?.();
      } catch (connectErr) {
        secureLogger.error('connect failed after import', connectErr);
        setBanner({
          type: 'error',
          message:
            'Wallet imported and stored, but we could not connect automatically. Use "Unlock saved wallet" with your password.',
        });
        goHome();
      }
    } catch (err) {
      secureLogger.error('importWallet', err);
      if (err instanceof Error && err.message === 'INVALID_MNEMONIC') {
        setRecoveryPhraseError('That recovery phrase is not valid. Double-check the words and try again.');
      } else if (err instanceof Error && err.message === 'INVALID_HEX') {
        setRecoveryPhraseError('Invalid seed');
      } else if (err instanceof Error && err.message === 'EMPTY') {
        setRecoveryPhraseError('Paste your recovery phrase or hex seed to continue.');
      } else {
        setError('We could not import that wallet. Please verify the details and try again.');
      }
    } finally {
      if (seedBytes) seedBytes.fill(0);
      setBusy(false);
    }
  };

  const handleUnlock = async () => {
    // Show loading spinner immediately on click for instant feedback
    setBusy(true);
    setError(null);
    
    if (!selectedWalletId) {
      setError('Select the wallet you want to unlock.');
      setBusy(false);
      return;
    }
    if (!unlockPassword) {
      setError('Enter your password to unlock the selected wallet.');
      setBusy(false);
      return;
    }
    let decrypted: DecryptedSecret | null = null;
    try {
      const stored = await secureStoreGet(selectedWalletId);
      if (!stored) {
        setError('We could not find that wallet in secure storage.');
        setBusy(false);
        return;
      }
      decrypted = await decryptSeed(stored, unlockPassword);
      await migrateStoredSecret(selectedWalletId, unlockPassword, decrypted);
      await setActiveId(selectedWalletId);
      
      // CRITICAL: Always prefer mnemonic over seedHex to ensure correct key derivation
      // seedHex fallback is ONLY for wallets imported from hex without mnemonics
      const connectInput = decrypted.mnemonic || decrypted.seedHex;
      if (!decrypted.mnemonic && decrypted.needsMigration) {
        // Warn if using seedHex from old wallet (might have wrong derivation)
        secureLogger.warn('[Unlock] Using seedHex fallback for wallet without mnemonic - may have incorrect derivation from old version');
      }
      
      await connect?.(connectInput, { walletId: selectedWalletId });
      const address = await deriveAddressFromSeed(connectInput);
      const updatedList = wallets.map((wallet) => {
        if (wallet.id !== selectedWalletId) return wallet;
        const next: WalletMeta = {
          ...wallet,
          address: address || '',
          network: activeNetwork ?? DEFAULT_NETWORK,
        };
        return next;
      });
      const changed = updatedList.some((wallet, index) => wallet !== wallets[index]);
      if (changed) {
        await saveWallets(updatedList);
        applyWallets(updatedList, selectedWalletId);
      }
      setUnlockPassword('');
      onDone?.();
    } catch (err) {
      secureLogger.error('unlockWallet', err);
      setError(
        decrypted
          ? 'We unlocked your wallet but could not connect. Please try again.'
          : 'Incorrect password. Please try again.',
      );
    } finally {
      if (decrypted?.seed) decrypted.seed.fill(0);
      setBusy(false);
    }
  };

  const handleCopyToClipboard = async (event?: React.MouseEvent) => {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }
    
    if (!mnemonic || showCopyNotification) return; // Prevent multiple calls
    
    // Clear any existing timeout
    if (copyTimeoutRef.current) {
      clearTimeout(copyTimeoutRef.current);
    }
    
    try {
      await copyTextToClipboardSecure(mnemonic, {
        onClearFailure: (error) => {
          secureLogger.warn('Failed to clear clipboard automatically during onboarding:', error);
          setError('We could not clear your clipboard automatically. Please clear it manually.');
        },
      });
      setShowCopyNotification(true);
      
      // Hide notification after 2 seconds
      copyTimeoutRef.current = setTimeout(() => {
        setShowCopyNotification(false);
        copyTimeoutRef.current = null;
      }, 2000);
    } catch (err) {
      secureLogger.error('Failed to copy to clipboard:', err);
      setError('Failed to copy to clipboard. Please try again.');
    }
  };

  const checkPasswordMatch = (password: string, confirmPassword: string) => {
    if (!password || !confirmPassword) {
      setPasswordMatchStatus('none');
      return;
    }
    
    if (password === confirmPassword) {
      setPasswordMatchStatus('match');
    } else {
      setPasswordMatchStatus('mismatch');
    }
  };

  // Check if passwords are valid and matching
  const arePasswordsValid = () => {
    return createPassword && createConfirm && passwordMatchStatus === 'match';
  };

  // Check if import passwords are valid and matching
  const areImportPasswordsValid = () => {
    return importPassword && importConfirm && importPasswordMatchStatus === 'match';
  };

  const handleCreatePasswordChange = (value: string) => {
    setCreatePassword(value);
    checkPasswordMatch(value, createConfirm);
  };

  const handleCreateConfirmChange = (value: string) => {
    setCreateConfirm(value);
    checkPasswordMatch(createPassword, value);
  };

  const checkImportPasswordMatch = (password: string, confirmPassword: string) => {
    if (!password || !confirmPassword) {
      setImportPasswordMatchStatus('none');
      return;
    }
    
    if (password === confirmPassword) {
      setImportPasswordMatchStatus('match');
    } else {
      setImportPasswordMatchStatus('mismatch');
    }
  };

  const handleImportPasswordChange = (value: string) => {
    setImportPassword(value);
    checkImportPasswordMatch(value, importConfirm);
  };

  const handleImportConfirmChange = (value: string) => {
    setImportConfirm(value);
    checkImportPasswordMatch(importPassword, value);
  };

  const validateRecoveryPhrase = (text: string) => {
    if (!text.trim()) {
      setRecoveryPhraseError('No seed phrase');
      return false;
    }
    setRecoveryPhraseError(null);
    return true;
  };

  const handleImportTextChange = (value: string) => {
    setImportText(value);
    validateRecoveryPhrase(value);
  };

  const handleCreateNameChange = (value: string) => {
    setCreateName(value);
    setCreateNameTouched(true);
    validateCreateWalletName(value);
  };

  const handleImportNameChange = (value: string) => {
    setImportName(value);
    setImportNameTouched(true);
    validateImportWalletName(value);
  };

  const handleDismissBanner = () => setBanner(null);

  const mnemonicWords = React.useMemo(() => (mnemonic ? mnemonic.split(' ') : []), [mnemonic]);

  const renderNavbar = (view: Step) => {
    if (view === 'landing') {
      return (
        <div className="journey-navbar journey-navbar--landing">
          <div className="journey-navbar-left">
            {/* Empty for landing page */}
          </div>
          <div className="journey-navbar-center" />
          <div className="journey-navbar-right">
            {/* Empty for landing page */}
          </div>
        </div>
      );
    }

    const getViewTitle = (view: Step) => {
      switch (view) {
        case 'create': return 'Create Wallet';
        case 'backup': return 'Backup Wallet';
        case 'challenge': return 'Verify Backup';
        case 'import': return 'Import Wallet';
        case 'unlock': return 'Unlock Wallet';
        default: return 'Wallet';
      }
    };

    const getViewIcon = (view: Step) => {
      switch (view) {
        case 'create': return <Plus size={16} />;
        case 'backup': return <ShieldCheck size={16} />;
        case 'challenge': return <CheckCircle2 size={16} />;
        case 'import': return <Download size={16} />;
        case 'unlock': return <Unlock size={16} />;
        default: return <Wallet size={16} />;
      }
    };

    return (
      <div className="journey-navbar">
        <div className="journey-navbar-left">
          <BackButton onClick={goBack} icon={<ArrowLeft size={14} />}>
            Back
          </BackButton>
        </div>
        <div className="journey-navbar-center" />
        <div className="journey-navbar-right">
          <div className="journey-navbar-title">
            {getViewIcon(view)}
            <span>{getViewTitle(view)}</span>
          </div>
        </div>
      </div>
    );
  };

  const renderStepContent = (view: Step): React.ReactNode => {
    switch (view) {
      case 'landing':
        return (
          <section className="journey-section journey-section--landing" aria-label="Welcome to Keeta Wallet">
            <div className="journey-avatar">
              <div className="journey-avatar-ring">
                <div className="journey-avatar-surface">
                  {avatarLoadError ? (
                    <div
                      className="keeta-avatar keeta-avatar-fallback"
                      role="img"
                      aria-label="Keeta avatar"
                    >
                      KEETA
                    </div>
                  ) : (
                    <video
                      className="keeta-avatar"
                      autoPlay
                      loop
                      muted
                      playsInline
                      onError={() => {
                        if (!isTestEnvironment) {
                          secureLogger.warn('Video failed to load, showing fallback avatar');
                        }
                        setAvatarLoadError(true);
                      }}
                      onLoadedData={() => {
                        setAvatarLoadError(false);
                      }}
                    >
                      <source src={AVATAR_VIDEO_URL} type="video/mp4" />
                      Your browser does not support the video tag.
                    </video>
                  )}
                </div>
              </div>
            </div>
            <div className="journey-header">
              <h1 className="journey-title">Welcome to Keythings Wallet</h1>
              <p className="journey-subtitle">Connect to the Keeta network, create or import wallets, and manage your activity from one place with peace of mind.</p>
            </div>
            <div className="journey-actions">
              <ActionButton
                label="New wallet"
                icon={<Plus size={18} />}
                variant="primary"
                fullWidth
                align="center"
                onClick={() => {
                  if (hasReachedWalletLimit) {
                    setShowWalletLimitNotice(true);
                    return;
                  }
                  setShowWalletLimitNotice(false);
                  goToStep('create');
                }}
              />
              <ActionButton
                label="Import wallet"
                icon={<Download size={18} />}
                variant="primary"
                fullWidth
                align="center"
                onClick={() => {
                  if (hasReachedWalletLimit) {
                    setShowWalletLimitNotice(true);
                    return;
                  }
                  setShowWalletLimitNotice(false);
                  goToStep('import');
                }}
              />
              {wallets.length > 0 ? (
                <ActionButton
                  label={`Unlock saved wallet (${wallets.length})`}
                  variant="primary"
                  icon={<Fingerprint size={18} />}
                  fullWidth
                  align="center"
                  onClick={() => {
                    goToStep('unlock');
                  }}
                />
              ) : null}
              {showWalletLimitNotice ? (
                <p className="journey-limit-notice">{WALLET_LIMIT_MESSAGE}</p>
              ) : null}
            </div>
          </section>
        );
      case 'create':
        return (
          <section className="journey-section" aria-label="Create a wallet">
            <div className="journey-header">
              <h2 className="journey-title">Set up your wallet</h2>
              <p className="journey-subtitle">Name your wallet and create a password to encrypt your keys.</p>
            </div>
            <div className="journey-inputs-section journey-inputs-section--compact">
              <div className="journey-input-group">
                <div className="journey-input-label-row">
                  <label htmlFor="createName">Wallet name</label>
                  {createNameError && (
                    <span className="journey-validation-message journey-validation-message--error">
                      {createNameError}
                    </span>
                  )}
                </div>
                <input
                  id="createName"
                  className="glass-input input-full"
                  placeholder="e.g. Keythings Wallet"
                  value={createName}
                  onChange={(event) => {
                    handleCreateNameChange(event.target.value);
                  }}
                  onKeyPress={(e) => handleKeyPress(e, handleStartCreate)}
                />
              </div>
              <div className="journey-input-group journey-input-group--password">
                <label htmlFor="createPassword">Password</label>
                <PasswordInput
                  id="createPassword"
                  value={createPassword}
                  onChange={handleCreatePasswordChange}
                  placeholder="Create a strong password"
                  showPassword={showCreatePassword}
                  onToggleVisibility={() => setShowCreatePassword(!showCreatePassword)}
                  onKeyPress={(e) => handleKeyPress(e, handleStartCreate)}
                  showStrength={true}
                />
              </div>
              <div className="journey-input-group journey-input-group--confirm-password">
                <div className="journey-input-label-row">
                  <label htmlFor="createConfirm">Confirm password</label>
                  {passwordMatchStatus === 'match' && (
                    <span className="journey-validation-message journey-validation-message--success">
                      <Check size={12} />
                      Matching
                    </span>
                  )}
                  {passwordMatchStatus === 'mismatch' && (
                    <span className="journey-validation-message journey-validation-message--error">
                      Password not matching
                    </span>
                  )}
                </div>
                <PasswordInput
                  id="createConfirm"
                  value={createConfirm}
                  onChange={handleCreateConfirmChange}
                  placeholder="Repeat your password"
                  showPassword={showCreateConfirm}
                  onToggleVisibility={() => setShowCreateConfirm(!showCreateConfirm)}
                  onKeyPress={(e) => handleKeyPress(e, handleStartCreate)}
                />
              </div>
              {error ? <div className="journey-feedback journey-feedback--error">{error}</div> : null}
              <div className="create-button-container">
                <ActionButton
                  label="Generate recovery phrase"
                  icon={<WandSparkles size={18} />}
                  variant="primary"
                  fullWidth
                  align="center"
                  disabled={
                    busy ||
                    loading ||
                    !createName.trim() ||
                    !!createNameError ||
                    !arePasswordsValid() ||
                    !ensurePasswordStrength(createPassword)
                  }
                  onClick={handleStartCreate}
                />
              </div>
            </div>
          </section>
        );
      case 'backup':
        if (!mnemonic) {
          return (
            <section className="journey-section" aria-label="Backup unavailable">
              <div className="journey-feedback journey-feedback--error">
                We could not load your recovery phrase. Start over to generate a new wallet.
              </div>
              <ActionButton
                label="Restart setup"
                icon={<Sparkles size={18} />}
                variant="primary"
                fullWidth
                align="start"
                onClick={() => goToStep('create')}
              />
            </section>
          );
        }
        return (
          <section className="journey-section" aria-label="Back up your recovery phrase">
            <div className="journey-header">
              <h2 className="journey-title">Secure your recovery phrase</h2>
              <p className="journey-subtitle">Write these 24 words down in order. Never share them with anyone.</p>
            </div>
            <div className="table-container">
              <table
                className="mnemonic-table mnemonic-table--clickable"
                onClick={handleCopyToClipboard}
                title={`Click to copy recovery phrase (clipboard clears in ${Math.floor(CLIPBOARD_CLEAR_DELAY_MS / 1000)}s)`}
              >
                <tbody>
                  {Array.from({ length: 8 }, (_, rowIndex) => (
                    <tr key={rowIndex}>
                      {Array.from({ length: 3 }, (_, colIndex) => {
                        const wordIndex = rowIndex * 3 + colIndex;
                        const word = mnemonicWords[wordIndex];
                        return (
                          <td key={colIndex} className="mnemonic-cell">
                            <span className="mnemonic-index">{String(wordIndex + 1).padStart(2, '0')}</span>
                            <span className="mnemonic-word">{word}</span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              {showCopyNotification && (
                <div className="table-copy-notification">
                  <Check size={12} />
                  Copied. Clipboard clears in {Math.floor(CLIPBOARD_CLEAR_DELAY_MS / 1000)}s
                </div>
              )}
            </div>
            {error ? <div className="journey-feedback journey-feedback--error">{error}</div> : null}
            <ActionButton
              label={busy ? 'Saving wallet…' : "I've backed it up"}
              icon={busy ? <Loader2 size={18} className="animate-spin" /> : <ListChecks size={18} />}
              variant="primary"
              fullWidth
              align="center"
              disabled={false}
              onClick={handleConfirmBackup}
            />
          </section>
        );
      case 'challenge':
        return (
          <section className="journey-section" aria-label="Verify your recovery phrase">
            <div className="journey-header">
              <h2 className="journey-title">Verify your recovery phrase</h2>
              <p className="journey-subtitle">Enter the words in the correct order to verify you have saved your recovery phrase.</p>
            </div>
            <div className="journey-inputs-section">
              {challengeWords.map((challenge, index) => (
                <div key={index} className="journey-input-group">
                  <label htmlFor={`challenge-${index}`}>Word {challenge.position + 1}</label>
                  <input
                    id={`challenge-${index}`}
                    className="glass-input input-full"
                    placeholder={`Enter word at position ${challenge.position + 1}`}
                    value={challengeAnswers[index] || ''}
                    onChange={(e) => {
                      const newAnswers = { ...challengeAnswers };
                      newAnswers[index] = e.target.value;
                      setChallengeAnswers(newAnswers);
                      
                      // Check if all answers are correct
                      const allCorrect = challengeWords.every((challengeItem, i) => 
                        newAnswers[i]?.toLowerCase().trim() === challengeItem.word.toLowerCase()
                      );
                      setChallengeComplete(allCorrect);
                    }}
                    onKeyPress={(e) => {
                      if (e.key === 'Enter' && challengeComplete) {
                        handleChallengeComplete();
                      }
                    }}
                  />
                </div>
              ))}
              {error ? <div className="journey-feedback journey-feedback--error">{error}</div> : null}
              <div className="challenge-button-container">
                <ActionButton
                  label={busy ? '' : 'Complete setup'}
                  icon={busy ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                  variant="primary"
                  fullWidth
                  align="center"
                  disabled={!challengeComplete}
                  onClick={handleChallengeComplete}
                />
              </div>
            </div>
          </section>
        );
      case 'import':
        return (
          <section className="journey-section journey-section--import" aria-label="Import a wallet">
            <div className="journey-header">
              <h2 className="journey-title">Import an existing wallet</h2>
              <p className="journey-subtitle">Paste your recovery phrase or hex seed, then encrypt it with a password.</p>
            </div>
            <form 
              className="journey-inputs-section journey-inputs-section--compact"
              onSubmit={(e) => {
                e.preventDefault();
                if (!busy && !loading && !importNameError && areImportPasswordsValid() && importText.trim() && importName.trim()) {
                  handleImport();
                }
              }}
            >
              <div className="journey-input-group">
                <div className="journey-input-label-row">
                  <label htmlFor="importSecret">Recovery phrase or hex seed</label>
                  {recoveryPhraseError && (
                    <span className="journey-validation-message journey-validation-message--error">
                      {recoveryPhraseError}
                    </span>
                  )}
                </div>
                <textarea
                  id="importSecret"
                  className="glass-input input-full"
                  placeholder="Enter 12-24 words or a 64-character hex seed"
                  value={importText}
                  onChange={(event) => {
                    handleImportTextChange(event.target.value);
                  }}
                />
              </div>
              <div className="journey-input-group">
                <div className="journey-input-label-row">
                  <label htmlFor="importName">Wallet name</label>
                  {importNameError && (
                    <span className="journey-validation-message journey-validation-message--error">
                      {importNameError}
                    </span>
                  )}
                </div>
                <input
                  id="importName"
                  className="glass-input input-full"
                  placeholder="e.g. My Ledger Backup"
                  value={importName}
                  onChange={(event) => {
                    handleImportNameChange(event.target.value);
                  }}
                />
              </div>
              <div className="journey-input-group journey-input-group--password">
                <label htmlFor="importPassword">Password</label>
                <PasswordInput
                  id="importPassword"
                  value={importPassword}
                  onChange={handleImportPasswordChange}
                  placeholder="Create a strong password"
                  showPassword={showImportPassword}
                  onToggleVisibility={() => setShowImportPassword(!showImportPassword)}
                  showStrength={true}
                />
              </div>
              <div className="journey-input-group journey-input-group--confirm-password">
                <div className="journey-input-label-row">
                  <label htmlFor="importConfirm">Confirm password</label>
                  {importPasswordMatchStatus === 'match' && (
                    <span className="journey-validation-message journey-validation-message--success">
                      <Check size={12} />
                      Matching
                    </span>
                  )}
                  {importPasswordMatchStatus === 'mismatch' && (
                    <span className="journey-validation-message journey-validation-message--error">
                      Passwords do not match
                    </span>
                  )}
                </div>
                <PasswordInput
                  id="importConfirm"
                  value={importConfirm}
                  onChange={handleImportConfirmChange}
                  placeholder="Repeat your password"
                  showPassword={showImportConfirm}
                  onToggleVisibility={() => setShowImportConfirm(!showImportConfirm)}
                />
              </div>
              <div className="import-button-container">
                <ActionButton
                  type="submit"
                  label={busy || loading ? 'Importing wallet…' : 'Import wallet'}
                  icon={busy || loading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                  variant="primary"
                  fullWidth
                  align="center"
                  disabled={
                    loading ||
                    busy ||
                    !!importNameError ||
                    !importText.trim() ||
                    !importName.trim() ||
                    !areImportPasswordsValid() ||
                    !ensurePasswordStrength(importPassword)
                  }
                  onClick={handleImport}
                />
              </div>
            </form>
          </section>
        );
      case 'unlock':
        return (
          <section className="journey-section" aria-label="Unlock a saved wallet">
            <div className="journey-header">
              <h2 className="journey-title">Unlock a saved wallet</h2>
              <p className="journey-subtitle">Choose a wallet and enter the password you used to encrypt it.</p>
            </div>
            <div className="journey-inputs-section journey-inputs-section--unlock">
              {wallets.length === 0 ? (
                <div className="journey-feedback journey-feedback--error">
                  You do not have any saved wallets yet. Create or import one first.
                </div>
              ) : (
                <div className="wallet-list" role="list">
                  {wallets.map((wallet) => (
                    <Button
                      key={wallet.id}
                      type="button"
                      className={`wallet-pill ${selectedWalletId === wallet.id ? 'wallet-pill--selected' : ''}`}
                      onClick={() => setSelectedWalletId(wallet.id)}
                      role="listitem"
                      variant="surface"
                      size="compact"
                    >
                      <div className="wallet-pill-content">
                        <Wallet size={16} className="wallet-pill-icon" />
                        <div className="wallet-pill-text">
                          <span className="wallet-pill-name">{wallet.name}</span>
                          <span className="wallet-pill-id">{shortIdentifier(wallet.address)}</span>
                        </div>
                        {selectedWalletId === wallet.id && (
                          <div className="wallet-pill-check">
                            <Check size={16} />
                          </div>
                        )}
                      </div>
                    </Button>
                  ))}
                </div>
              )}
              <div className="journey-input-group journey-input-group--unlock-password">
                <div className="journey-input-label-row">
                  <label htmlFor="unlockPassword">Password</label>
                  {error ? (
                    <span className="journey-validation-message journey-validation-message--error">
                      {error}
                    </span>
                  ) : null}
                </div>
                <PasswordInput
                  id="unlockPassword"
                  value={unlockPassword}
                  onChange={setUnlockPassword}
                  placeholder="Enter your password"
                  showPassword={showUnlockPassword}
                  onToggleVisibility={() => setShowUnlockPassword(!showUnlockPassword)}
                  onKeyPress={(e) => handleKeyPress(e, handleUnlock)}
                />
              </div>
              <ActionButton
                label={busy || loading ? 'Unlocking…' : 'Unlock wallet'}
                icon={busy || loading ? <Loader2 size={18} className="animate-spin" /> : <KeySquare size={18} />}
                variant="primary"
                fullWidth
                align="center"
                disabled={loading || wallets.length === 0 || !unlockPassword.trim()}
                onClick={handleUnlock}
              />
            </div>
          </section>
        );
      default:
        return null;
    }
  };

  const stageClasses = ['journey-stage', 'sliding-stage'];
  if (animating) stageClasses.push('journey-stage--animating', 'sliding-stage--animating');
  if (currentStep === 'import') stageClasses.push('journey-stage--import');

  if (account) {
    return null;
  }
  return (
    <div className="journey card card--full">
      {renderNavbar(currentStep)}
      {banner ? (
        <div className={`journey-banner journey-banner--${banner.type}`}>
          <span>{banner.message}</span>
          <Button className="journey-banner-close" type="button" onClick={handleDismissBanner} aria-label="Dismiss message" variant="ghost" size="compact">
            ×
          </Button>
        </div>
      ) : null}
      <div className={stageClasses.join(' ')} data-direction={direction}>
          <div className="journey-panel journey-panel--current sliding-panel sliding-panel--current">
            {renderStepContent(currentStep)}
          </div>
          {animating && previousStep ? (
            <div className="journey-panel journey-panel--previous sliding-panel sliding-panel--previous">
              {renderStepContent(previousStep)}
            </div>
          ) : null}
      </div>
    </div>
  );
}
