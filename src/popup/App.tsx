import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeySquare, Loader2, ArrowRightLeft, Clock, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import keythingsLogo from '../../icons/keythings-logo.PNG';

const PROCESSING_AVATAR_URL = new URL('../../icons/animated2.mp4', import.meta.url).href;
import { KeetaProvider, useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { useUserClient } from '~/lib/use-user-client';
import { createStorageAccount } from '~/lib/storage-creation';
import { createTokenWithMetadata } from '~/lib/token-creation';
import { parseDecimalStringToBigInt } from '~/lib/keeta-amount-utils';
import { useBaseTokenInfo } from '~/lib/token-service';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { extractPublishIdentifier } from '~/lib/token-access-control';
import { sessionManager } from '~/lib/session-manager';
import LoginJourney from './LoginJourney';
import Dashboard from './Dashboard';
import ActionButton from './components/ActionButton';
import ConnectionApproval from './ConnectionApproval';
import TransactionRequest from './TransactionRequest';
import CreateStorageAccountRequest from './CreateStorageAccountRequest';
import CreateTokenRequest from './CreateTokenRequest';
import SignMessageRequest from './SignMessageRequest';
import BuilderPublishRequest from './BuilderPublishRequest';
import NetworkSwitchRequest from './NetworkSwitchRequest';
import SetInfoRequest from './SetInfoRequest';
import NetworkStatusBanner from './components/NetworkStatusBanner';
import { Button, Input } from '~/components/ui';
import { usePendingApprovals } from './usePendingApprovals';
import { usePendingRequests } from './usePendingRequests';
import type { ApprovalDecision } from '~/types/approvals';
import type { PendingDappRequest, PendingTransactionRequest } from '~/types/dapp-requests';
import { secureLogger } from '~/lib/secure-logger';

// Removed unused extractHost helper to satisfy lint rules

type BuilderInstance = ReturnType<KeetaNet.UserClient['initBuilder']>;
type BuilderSetInfoParams = Parameters<BuilderInstance['setInfo']>;

const AppContent: React.FC = () => {
  const {
    account,
    isSessionLocked,
    unlockSession,
    disconnect,
    network,
    sendTokens,
    isSessionInitialized,
  } = useKeeta(
    state => ({
      account: state.account,
      isSessionLocked: state.isSessionLocked,
      unlockSession: state.unlockSession,
      disconnect: state.disconnect,
      network: state.network,
      sendTokens: state.sendTokens,
      isSessionInitialized: state.isSessionInitialized,
    }),
    shallow,
  );
  const { approvals, respond } = usePendingApprovals();
  const { requests, respond: respondRequest } = usePendingRequests();
  const { client: userClient } = useUserClient();
  const baseTokenInfo = useBaseTokenInfo();
  const [unlockPassword, setUnlockPassword] = useState('');
  const [unlockError, setUnlockError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [showUnlockPassword, setShowUnlockPassword] = useState(false);
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [processingDecision, setProcessingDecision] = useState<ApprovalDecision | null>(null);
  const [isProcessingApproval, setIsProcessingApproval] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestProcessingDecision, setRequestProcessingDecision] = useState<ApprovalDecision | null>(null);
  const [isProcessingRequest, setIsProcessingRequest] = useState(false);
  const [transactionProcessingState, setTransactionProcessingState] = useState<'idle' | 'processing' | 'complete'>('idle');
  const [transactionResult, setTransactionResult] = useState<string | null>(null);
  const [processingVideoError, setProcessingVideoError] = useState(false);

  const pendingApproval = approvals[0] ?? null;
  const pendingRequest = requests[0] ?? null;
  const requestQueueIndex = pendingRequest ? requests.findIndex((entry) => entry.id === pendingRequest.id) : -1;
  const accountAddress = account?.publicKeyString?.toString?.() ?? null;

  // Pending requests state is managed by the usePendingRequests hook

  const isSidePanel = React.useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('view') === 'sidepanel';
  }, []);
  useEffect(() => {
    setApprovalError(null);
    setProcessingDecision(null);
    setIsProcessingApproval(false);
  }, [pendingApproval?.id]);

  useEffect(() => {
    setRequestError(null);
    setRequestProcessingDecision(null);
    setIsProcessingRequest(false);
  }, [pendingRequest?.id]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const refreshActivity = () => {
      sessionManager.updateActivity();
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        refreshActivity();
      }
    };

    refreshActivity();
    window.addEventListener('focus', refreshActivity);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('focus', refreshActivity);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const isRecord = useCallback(
    (value: unknown): value is Record<string, unknown> =>
      typeof value === 'object' && value !== null,
    [],
  );

  const deriveTransactionHash = useCallback((value: unknown): string => {
    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }

    if (isRecord(value)) {
      const record = value as Record<string, unknown>;
      const candidateKeys = ['hash', 'txHash', 'transactionHash', 'id'];
      for (const key of candidateKeys) {
        const candidate = record[key];
        if (typeof candidate === 'string' && candidate.trim().length > 0) {
          return candidate;
        }
      }

      const voteStaple = record.voteStaple;
      if (isRecord(voteStaple)) {
        const hashValue = voteStaple.hash;
        if (hashValue && typeof (hashValue as { toString?: (encoding?: string) => string }).toString === 'function') {
          try {
            const hashed = (hashValue as { toString: (encoding?: string) => string }).toString('hex');
            if (typeof hashed === 'string' && hashed.trim().length > 0) {
              return hashed;
            }
          } catch {
            const fallback = (hashValue as { toString: () => string }).toString();
            if (typeof fallback === 'string' && fallback.trim().length > 0) {
              return fallback;
            }
          }
        }
      }
    }

    try {
      const serialized = JSON.stringify(value ?? '');
      return serialized === '""' ? 'pending' : serialized;
    } catch {
      const fallback = String(value ?? '');
      return fallback.trim().length > 0 ? fallback : 'pending';
    }
  }, [isRecord]);

  const toHexString = useCallback((input: ArrayBuffer | Uint8Array): string => {
    const view = input instanceof Uint8Array ? input : new Uint8Array(input);
    return Array.from(view)
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }, []);

  const extractSignatureHex = useCallback((value: unknown): string | null => {
    if (!value) {
      return null;
    }

    if (typeof value === 'string' && value.trim().length > 0) {
      return value;
    }

    if (value instanceof ArrayBuffer || value instanceof Uint8Array) {
      return toHexString(value);
    }

    if (isRecord(value)) {
      const maybeToString = value.toString;
      if (typeof maybeToString === 'function') {
        try {
          const toStringWithEncoding = maybeToString as (this: unknown, encoding?: string) => unknown;
          const hex = toStringWithEncoding.call(value, 'hex');
          if (typeof hex === 'string' && hex.trim().length > 0) {
            return hex;
          }
        } catch {
          const fallback = maybeToString.call(value);
          if (typeof fallback === 'string' && fallback.trim().length > 0) {
            return fallback;
          }
        }
      }

      const maybeGet = value.get;
      if (typeof maybeGet === 'function') {
        try {
          const buffer = maybeGet.call(value) as ArrayBuffer;
          return toHexString(buffer);
        } catch {
          // Ignore extraction errors and fall through
        }
      }
    }

    return null;
  }, [isRecord, toHexString]);

  const decodeMessageInput = useCallback((message: string): Uint8Array => {
    if (message.startsWith('0x') || message.startsWith('0X')) {
      const hex = message.slice(2);
      if (hex.length % 2 !== 0) {
        throw new Error('Message hex payload must have an even length');
      }

      const bytes = new Uint8Array(hex.length / 2);
      for (let index = 0; index < hex.length; index += 2) {
        const slice = hex.slice(index, index + 2);
        const parsed = Number.parseInt(slice, 16);
        if (Number.isNaN(parsed)) {
          throw new Error('Message contains invalid hex characters');
        }
        bytes[index / 2] = parsed;
      }
      return bytes;
    }

    return new TextEncoder().encode(message);
  }, []);

  const handleApprovalDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingApproval || isProcessingApproval) {
        return;
      }

      setApprovalError(null);
      setProcessingDecision(decision);
      setIsProcessingApproval(true);
      try {
        await respond(pendingApproval.id, decision);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to update request';
        setApprovalError(message);
      } finally {
        setProcessingDecision(null);
        setIsProcessingApproval(false);
      }
    },
    [pendingApproval, respond, isProcessingApproval],
  );

  const handleTransactionDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (
        !pendingRequest ||
        (pendingRequest.requestType !== 'transaction' && pendingRequest.requestType !== 'sendTokens') ||
        isProcessingRequest
      ) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      if (!sendTokens) {
        setRequestError('Transactions are not available in the current session.');
        return;
      }

      const transactionData = pendingRequest.requestType === 'transaction'
        ? pendingRequest.transaction
        : {
          to: pendingRequest.recipient,
          amount: pendingRequest.amount,
          token: pendingRequest.token,
        };

      let amount: bigint;
      try {
        // Handle hex amounts (already in raw format)
        if (transactionData.amount.startsWith('0x') || transactionData.amount.startsWith('0X')) {
          amount = BigInt(transactionData.amount);
        } else {
          // For decimal amounts, prefer actual base token metadata when available.
          // Fall back to a sensible default if metadata cannot be resolved.
          const tokenDecimals = baseTokenInfo?.decimals ?? 9;
          const fieldType = baseTokenInfo?.fieldType ?? 'decimalPlaces';

          amount = parseDecimalStringToBigInt(transactionData.amount, tokenDecimals, fieldType);
        }
      } catch (error) {
        secureLogger.error('Amount parsing error:', error);
        setRequestError('Invalid transaction amount format');
        return;
      }

      // Start processing flow
      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);
      setTransactionProcessingState('processing');
      setTransactionResult(null);

      try {
        const result = await sendTokens(
          transactionData.to,
          amount,
          transactionData.token,
          undefined,
          transactionData.data,
        );
        const hash = deriveTransactionHash(result);
        await respondRequest(pendingRequest.id, 'approve', hash);

        // Transaction completed successfully
        setTransactionResult('Transaction submitted successfully.');
        setTransactionProcessingState('complete');

        // Auto-close after showing result for a few seconds
        setTimeout(() => {
          setTransactionProcessingState('idle');
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }, 3000);

      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Failed to process transaction';
        setRequestError(message);
        setTransactionProcessingState('idle');
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, isProcessingRequest, sendTokens, deriveTransactionHash, respondRequest, baseTokenInfo],
  );

  const handleNetworkSwitchDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'switchNetwork' || isProcessingRequest) {
        return;
      }

      setRequestError(null);
      setRequestProcessingDecision(decision);
      setIsProcessingRequest(true);

      try {
        await respondRequest(pendingRequest.id, decision);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to update network request';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, respondRequest, isProcessingRequest],
  );

  const handleSignMessageDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'signMessage' || isProcessingRequest) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      if (!account) {
        setRequestError('Unlock your wallet to sign messages.');
        return;
      }

      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);

      try {
        const messageBytes = decodeMessageInput(pendingRequest.message);
        const normalizedBytes =
          messageBytes instanceof Uint8Array ? messageBytes.slice() : new Uint8Array(messageBytes);
        const buffer = normalizedBytes.buffer.slice(0);
        const signatureValue = await account.sign(buffer);
        const signatureHex = extractSignatureHex(signatureValue);
        if (!signatureHex) {
          throw new Error('Unable to generate signature');
        }
        await respondRequest(pendingRequest.id, 'approve', signatureHex);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to sign message';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, isProcessingRequest, account, decodeMessageInput, extractSignatureHex, respondRequest],
  );

  const handleCreateTokenDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'createToken' || isProcessingRequest) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);

      try {
        if (!userClient) {
          throw new Error('Unlock your wallet to create tokens.');
        }

        let supply: bigint;
        try {
          supply = BigInt(pendingRequest.initialSupply);
        } catch {
          throw new Error('Invalid initial supply value.');
        }

        const result = await createTokenWithMetadata({
          client: userClient,
          name: pendingRequest.name,
          symbol: pendingRequest.symbol && pendingRequest.symbol.trim().length > 0
            ? pendingRequest.symbol
            : pendingRequest.name,
          decimals: pendingRequest.decimals,
          initialSupply: supply,
          accessMode: pendingRequest.accessMode === 'private' ? 'private' : 'public',
        });

        await respondRequest(pendingRequest.id, 'approve', result);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to create token';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [
      pendingRequest,
      isProcessingRequest,
      respondRequest,
      userClient,
    ],
  );

  const handleCreateStorageAccountDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'createStorageAccount' || isProcessingRequest) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);

      try {
        if (!userClient) {
          throw new Error('Unlock your wallet to create storage accounts.');
        }

        const storageAddress = await createStorageAccount({
          client: userClient,
          name: pendingRequest.name,
          description: pendingRequest.description,
          metadata: pendingRequest.metadata,
          permissions: pendingRequest.permissions,
        });

        await respondRequest(pendingRequest.id, 'approve', storageAddress);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to create storage account';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, isProcessingRequest, respondRequest, userClient],
  );

  const handleSetInfoDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'setInfo' || isProcessingRequest) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);

      try {
        if (!userClient) {
          throw new Error('Unlock your wallet to update profile information.');
        }

        const builder = userClient.initBuilder();
        if (!builder) {
          throw new Error('Failed to initialize transaction builder.');
        }

        // Get the account reference
        const accountRef = KeetaNet.lib.Account.fromPublicKeyString(pendingRequest.account);

        // Set the signer account (required for setInfo operations)
        const signerAccount = userClient.account;
        if (signerAccount && typeof (builder as { updateAccounts?: unknown }).updateAccounts === 'function') {
          (builder as { updateAccounts: (params: { signer: unknown; account: unknown }) => void }).updateAccounts({
            signer: signerAccount,
            account: signerAccount,
          });
        }

        // Build the info payload as a proper AccountInfo-compatible object
        const infoSource = pendingRequest.info as {
          name?: unknown;
          description?: unknown;
          metadata?: unknown;
        };

        const infoName: string = typeof infoSource.name === 'string' ? infoSource.name : '';
        const infoDescription: string =
          typeof infoSource.description === 'string' ? infoSource.description : '';
        const infoMetadata: string =
          typeof infoSource.metadata === 'string' ? infoSource.metadata : '';

        const infoPayload: BuilderSetInfoParams[0] = {
          name: infoName,
          description: infoDescription,
          metadata: infoMetadata,
        };

        // Set the account info
        builder.setInfo(infoPayload, { account: accountRef });

        // Compute blocks and publish
        await builder.computeBlocks();
        const receipt = await userClient.publishBuilder(builder);

        // Extract transaction hash from receipt using the standard extractor
        const transactionHash = extractPublishIdentifier(receipt);

        await respondRequest(pendingRequest.id, 'approve', transactionHash);
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to update profile information';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, isProcessingRequest, respondRequest, userClient],
  );

  const handleBuilderPublishDecision = useCallback(
    async (decision: ApprovalDecision) => {
      if (!pendingRequest || pendingRequest.requestType !== 'builderPublish' || isProcessingRequest) {
        return;
      }

      if (decision === 'reject') {
        setRequestError(null);
        setRequestProcessingDecision('reject');
        setIsProcessingRequest(true);
        try {
          await respondRequest(pendingRequest.id, 'reject');
        } catch (error) {
          const message =
            error instanceof Error && error.message ? error.message : 'Failed to reject request';
          setRequestError(message);
        } finally {
          setRequestProcessingDecision(null);
          setIsProcessingRequest(false);
        }
        return;
      }

      // User approved - just send the approval response
      // The background handler will execute the transaction
      setRequestError(null);
      setRequestProcessingDecision('approve');
      setIsProcessingRequest(true);

      try {
        await respondRequest(pendingRequest.id, 'approve', 'approved');
      } catch (error) {
        const message =
          error instanceof Error && error.message ? error.message : 'Failed to approve transaction';
        setRequestError(message);
      } finally {
        setRequestProcessingDecision(null);
        setIsProcessingRequest(false);
      }
    },
    [pendingRequest, isProcessingRequest, respondRequest],
  );

  const handleUnsupportedReject = useCallback(async () => {
    if (!pendingRequest) {
      return;
    }

    const unsupportedTypes: PendingDappRequest['requestType'][] = [
      'receiveTokens',
      'modifyTokenSupply',
      'modifyTokenBalance',
      'updatePermissions',
      'setInfo',
    ];

    if (!unsupportedTypes.includes(pendingRequest.requestType) || isProcessingRequest) {
      return;
    }

    setRequestError(null);
    setRequestProcessingDecision('reject');
    setIsProcessingRequest(true);
    try {
      await respondRequest(pendingRequest.id, 'reject');
    } catch (error) {
      const message =
        error instanceof Error && error.message ? error.message : 'Failed to reject request';
      setRequestError(message);
    } finally {
      setRequestProcessingDecision(null);
      setIsProcessingRequest(false);
    }
  }, [pendingRequest, isProcessingRequest, respondRequest]);
  const attemptUnlock = async () => {
    if (!unlockPassword.trim() || isUnlocking) return;

    setIsUnlocking(true);
    setUnlockError('');
    setRemainingAttempts(null);

    try {
      const result = await unlockSession(unlockPassword);
      if (result.success) {
        setUnlockPassword('');
        setUnlockError('');
        setRemainingAttempts(null);
        setShowUnlockPassword(false);
      } else {
        setUnlockError(result.error);
        setRemainingAttempts(result.remainingAttempts ?? null);
      }
    } catch (error) {
      secureLogger.error('Unlock error:', error);
      setUnlockError('An unexpected error occurred');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleUnlockSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    await attemptUnlock();
  };

  // Locked flow: simple view for wallet unlock
  // No full reload; we'll animate back then switch to first-boot


  const handleLogout = async () => {
    try {
      // Disconnect immediately to go directly to welcome page
      await disconnect();
    } catch (e) {
      secureLogger.warn('Logout failed:', e);
    }
  };

  // TEMPORARY: Disabled auto-reject to debug connection issues
  // Auto-reject connection when no account is available AND session is locked
  // useEffect(() => {
  //   if (pendingApproval && !account && isSessionLocked) {
  //     handleApprovalDecision('reject');
  //   }
  // }, [pendingApproval, account, isSessionLocked, handleApprovalDecision]);

  if (!isSessionInitialized) {
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <div className="journey card card--full">
            <div className="journey-navbar journey-navbar--locked">
              <div className="journey-navbar-left" />
              <div className="journey-navbar-center">
                <img src={keythingsLogo} alt="KeyThings Logo" className="navbar-logo" />
              </div>
              <div className="journey-navbar-right" />
            </div>
            <div className="journey-stage" data-direction="forward">
              <div className="journey-panel journey-panel--current">
                <section className="journey-section journey-section--locked" aria-label="Loading wallet">
                  <div className="journey-loading">
                    <Loader2 size={32} className="journey-loading__icon animate-spin" />
                    <h2 className="journey-title">Preparing your wallet…</h2>
                    <p className="journey-subtitle">Hang tight while we load your latest session.</p>
                  </div>
                </section>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // PRIORITY 1: Always show locked wallet page when session is locked
  // This ensures users can always unlock their wallet first, regardless of other states
  if (isSessionLocked) {
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <div className="journey card card--full">
            <div className="journey-navbar journey-navbar--locked">
              <div className="journey-navbar-left">
              </div>
              <div className="journey-navbar-center">
                <img src={keythingsLogo} alt="KeyThings Logo" className="navbar-logo" />
              </div>
              <div className="journey-navbar-right">
              </div>
            </div>
            <div className="journey-stage" data-direction="forward">
              <div className="journey-panel journey-panel--current">
                <section className="journey-section journey-section--locked" aria-label="Unlock your wallet">
                  <div className="journey-header">
                    <h2 className="journey-title">Wallet locked</h2>
                    <p className="journey-subtitle">Enter your password to unlock your wallet.</p>
                  </div>
                  <form className="journey-inputs-section journey-inputs-section--compact" onSubmit={handleUnlockSubmit}>
                    <div className="journey-input-group journey-input-group--unlock-password">
                      <div className="journey-input-label-row">
                        <label htmlFor="unlockPassword">Password</label>
                        {unlockError ? (
                          <span className="journey-validation-message journey-validation-message--error">{unlockError}</span>
                        ) : null}
                      </div>
                      <div className="password-input-container">
                        <Input
                          id="unlockPassword"
                          type={showUnlockPassword ? 'text' : 'password'}
                          placeholder="Enter password"
                          value={unlockPassword}
                          onChange={(event) => {
                            setUnlockPassword(event.target.value);
                            if (unlockError) {
                              setUnlockError('');
                              setRemainingAttempts(null);
                            }
                          }}
                          className="glass-input input-full"
                          autoComplete="current-password"
                        />
                        <Button
                          type="button"
                          className="password-toggle-btn"
                          onClick={() => setShowUnlockPassword((value) => !value)}
                          aria-label={showUnlockPassword ? 'Hide password' : 'Show password'}
                          variant="surface"
                          size="compact"
                        >
                          {showUnlockPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </Button>
                      </div>
                    </div>
                    {remainingAttempts !== null ? (
                      <div
                        className={`journey-validation-message${remainingAttempts === 0 ? ' journey-validation-message--error' : ''
                          }`}
                        role="status"
                        aria-live="polite"
                      >
                        {remainingAttempts === 0
                          ? 'No attempts remaining'
                          : `${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} remaining`}
                      </div>
                    ) : null}
                    <ActionButton
                      type="submit"
                      label={isUnlocking ? 'Unlocking...' : 'Unlock wallet'}
                      icon={isUnlocking ? <Loader2 size={18} className="animate-spin" /> : <KeySquare size={18} />}
                      variant="primary"
                      fullWidth
                      align="center"
                      disabled={!unlockPassword.trim() || isUnlocking}
                    />
                    <Button
                      type="button"
                      className="journey-inline-button"
                      onClick={handleLogout}
                      variant="surface"
                      size="compact"
                    >
                      <ArrowRightLeft size={16} />
                      <span>Switch account</span>
                    </Button>
                  </form>
                </section>
              </div>
            </div>
            {/* No reload; transition back to onboarding without overlay */}
          </div>
        </div>
      </div>
    );
  }

  // PRIORITY 2: Handle connection approval
  if (pendingApproval) {

    // If no active account, show login journey to allow user to create/unlock account
    if (!account) {
      return (
        <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
          <NetworkStatusBanner />
          <div className="app-shell">
            <LoginJourney />
          </div>
        </div>
      );
    }

    // Show connection approval when account is available
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <ConnectionApproval
            approval={pendingApproval}
            network={network}
            accountAddress={accountAddress}
            onDecision={handleApprovalDecision}
            processingDecision={processingDecision}
            isProcessing={isProcessingApproval}
            errorMessage={approvalError}
            queueSize={approvals.length}
            queueIndex={0}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'switchNetwork') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <NetworkSwitchRequest
            request={pendingRequest}
            network={network}
            accountAddress={accountAddress}
            onDecision={handleNetworkSwitchDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  // PRIORITY 3: Show transaction/sign message request if pending (after wallet is unlocked)
  if (pendingRequest && (pendingRequest.requestType === 'transaction' || pendingRequest.requestType === 'sendTokens')) {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    const syntheticRequest = pendingRequest.requestType === 'transaction'
      ? pendingRequest
      : {
        id: pendingRequest.id,
        origin: pendingRequest.origin,
        pageUrl: pendingRequest.pageUrl,
        createdAt: pendingRequest.createdAt,
        requestType: 'transaction' as const,
        transaction: {
          to: pendingRequest.recipient,
          amount: pendingRequest.amount,
          token: pendingRequest.token,
        },
      } satisfies PendingTransactionRequest;

    if (transactionProcessingState === 'processing') {
      return (
        <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
          <NetworkStatusBanner />
          <div className="app-shell">
            <div className="journey card card--full">
              <div className="journey-navbar journey-navbar--processing">
                <div className="journey-navbar-left"></div>
                <div className="journey-navbar-center">
                  <div className="journey-navbar-title">
                    <Clock size={18} className="mr-2" />
                    <span>Processing</span>
                  </div>
                </div>
                <div className="journey-navbar-right"></div>
              </div>
              <div className="journey-stage" data-direction="forward">
                <div className="journey-panel journey-panel--current">
                  <section className="journey-section journey-section--processing" aria-label="Processing transaction">
                    <div className="send-processing">
                      <div className="send-processing-content">
                        <div className="send-processing-visual">
                          {processingVideoError ? (
                            <div className="send-processing-fallback" role="img" aria-label="Keeta avatar">
                              KEETA
                            </div>
                          ) : (
                            <video
                              className="send-processing-video"
                              autoPlay
                              loop
                              muted
                              playsInline
                              onError={() => setProcessingVideoError(true)}
                              onLoadedData={() => setProcessingVideoError(false)}
                            >
                              <source src={PROCESSING_AVATAR_URL} type="video/mp4" />
                              Your browser does not support the video tag.
                            </video>
                          )}
                        </div>
                        <h2 className="send-processing-title">Processing Transaction</h2>
                        <p className="send-processing-description">
                          Please wait while your transaction is being processed...
                        </p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (transactionProcessingState === 'complete') {
      return (
        <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
          <NetworkStatusBanner />
          <div className="app-shell">
            <div className="journey card card--full">
              <div className="journey-navbar journey-navbar--result">
                <div className="journey-navbar-left"></div>
                <div className="journey-navbar-center">
                  <div className="journey-navbar-title">
                    <CheckCircle2 size={18} className="mr-2" />
                    <span>Transaction Complete</span>
                  </div>
                </div>
                <div className="journey-navbar-right"></div>
              </div>
              <div className="journey-stage" data-direction="forward">
                <div className="journey-panel journey-panel--current">
                  <section className="journey-section journey-section--result" aria-label="Transaction complete">
                    <div className="send-result">
                      <div className="send-result-content">
                        <div className="send-result-icon">
                          <CheckCircle2 size={48} />
                        </div>
                        <h2 className="send-result-title">Transaction Complete</h2>
                        <p className="send-result-description">{transactionResult}</p>
                        <p className="send-result-hint">Closing shortly or tap anywhere to dismiss.</p>
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <TransactionRequest
            request={syntheticRequest}
            network={network}
            accountAddress={accountAddress}
            onDecision={handleTransactionDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'signMessage') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <SignMessageRequest
            request={pendingRequest}
            network={network}
            accountAddress={accountAddress}
            onDecision={handleSignMessageDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'createToken') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <CreateTokenRequest
            request={pendingRequest}
            accountAddress={accountAddress}
            onDecision={handleCreateTokenDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'builderPublish') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <BuilderPublishRequest
            request={pendingRequest}
            accountAddress={accountAddress}
            onDecision={handleBuilderPublishDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'createStorageAccount') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;

    // SECURITY: Block storage requests when no wallet is selected or wallet is locked
    // Instead of showing security dialog, show normal wallet interface so user can see their state
    if (!account || isSessionLocked) {
      // Show normal wallet interface (Dashboard or LoginJourney) so user can see their actual state
      return (
        <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
          <NetworkStatusBanner />
          <div className="app-shell">
            {account ? (
              <Dashboard />
            ) : (
              <LoginJourney />
            )}
          </div>
        </div>
      );
    }

    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <CreateStorageAccountRequest
            request={pendingRequest}
            accountAddress={accountAddress}
            onDecision={handleCreateStorageAccountDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest?.requestType === 'setInfo') {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;

    // SECURITY: Block setInfo requests when no wallet is selected or wallet is locked
    if (!account || isSessionLocked) {
      return (
        <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
          <NetworkStatusBanner />
          <div className="app-shell">
            {account ? (
              <Dashboard />
            ) : (
              <LoginJourney />
            )}
          </div>
        </div>
      );
    }

    return (
      <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
        <NetworkStatusBanner />
        <div className="app-shell">
          <SetInfoRequest
            request={pendingRequest}
            accountAddress={accountAddress}
            onDecision={handleSetInfoDecision}
            processingDecision={requestProcessingDecision}
            isProcessing={isProcessingRequest}
            errorMessage={requestError}
            queueSize={requests.length}
            queueIndex={queueIndex}
          />
        </div>
      </div>
    );
  }

  if (pendingRequest) {
    const queueIndex = requestQueueIndex >= 0 ? requestQueueIndex : 0;
    return (
      <div className="popup-root">
        <NetworkStatusBanner />
        <div className="app-shell">
          <UnsupportedRequestNotice
            request={pendingRequest}
            queueIndex={queueIndex}
            queueSize={requests.length}
            onReject={handleUnsupportedReject}
            isProcessing={isProcessingRequest}
            processingDecision={requestProcessingDecision}
            errorMessage={requestError}
          />
        </div>
      </div>
    );
  }

  // PRIORITY 4: Show main app (Dashboard or LoginJourney) when wallet is unlocked and no pending actions
  return (
    <div className={`popup-root ${isSidePanel ? 'side-panel-mode' : ''}`}>
      <NetworkStatusBanner />
      <div className="app-shell">
        {account ? (
          <Dashboard />
        ) : (
          <LoginJourney />
        )}
      </div>
    </div>
  );
};

const UnsupportedRequestNotice: React.FC<{
  request: PendingDappRequest;
  queueIndex: number;
  queueSize: number;
  onReject: () => void;
  isProcessing: boolean;
  processingDecision: ApprovalDecision | null;
  errorMessage?: string | null;
}> = ({ request, queueIndex, queueSize, onReject, isProcessing, processingDecision, errorMessage }) => {
  const rejectPending = isProcessing && processingDecision === 'reject';

  return (
    <div className="journey card card--full connection-approval">
      <div className="journey-navbar">
        <div className="journey-navbar-left">
          {queueSize > 1 ? (
            <div className="connection-approval-queue" aria-live="polite">
              <span>
                Request {queueIndex + 1} of {queueSize}
              </span>
            </div>
          ) : null}
        </div>
        <div className="journey-navbar-center" />
        <div className="journey-navbar-right">
          <div className="journey-navbar-title">
            <ShieldAlert size={18} className="mr-2" />
            <span>Manual review required</span>
          </div>
        </div>
      </div>
      <div className="journey-stage">
        <div className="journey-panel journey-panel--current">
          <section className="journey-section connection-approval-section" aria-label="Unsupported request details">
            <div className="connection-approval-layout">
              <div className="connection-approval-content">
                <div className="journey-header">
                  <h2 className="journey-title">Unsupported dApp request</h2>
                  <p className="journey-subtitle">
                    The connected site attempted the &ldquo;{request.requestType}&rdquo; operation. Review the payload below and reject it if
                    you did not expect this action.
                  </p>
                </div>
                <div className="connection-approval-card">
                  <h3 className="connection-approval-heading">Request payload</h3>
                  <pre className="unsupported-request-payload" role="group" aria-label="Raw request details">
                    {JSON.stringify(request, null, 2)}
                  </pre>
                </div>
                <p className="connection-approval-footnote">
                  This workflow is not yet supported through automated dApp requests. Use the wallet&rsquo;s built-in tools to perform
                  this action manually if you trust the site.
                </p>
              </div>
              <div className="connection-approval-footer">
                {errorMessage ? (
                  <div className="journey-validation-message journey-validation-message--error">{errorMessage}</div>
                ) : null}
                <div className="transaction-actions-row">
                  <ActionButton
                    label={rejectPending ? 'Rejecting…' : 'Reject request'}
                    icon={rejectPending ? <Loader2 size={18} className="animate-spin" /> : <XCircle size={18} />}
                    variant="surface"
                    onClick={onReject}
                    disabled={rejectPending}
                    data-testid="unsupported-request-reject"
                  />
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

AppContent.displayName = 'AppContent';

const App: React.FC = () => (
  <KeetaProvider>
    <AppContent />
  </KeetaProvider>
);

export default App;
