import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Clock,
  LockKeyhole,
  Loader2,
  Plus,
  Search,
  Send as SendIcon,
  Settings,
  ShieldAlert,
  UserRoundPlus,
  Wallet
} from 'lucide-react';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { AssetMovement } from '@keetanetwork/anchor';
import { z } from 'zod';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { getWalletSettings } from '~/lib/settings';
import { useTokenOperationFeeQuote } from '~/lib/use-token-operation-fee-quote';
// Use provider unlock to ensure client/account are restored correctly
// Duplicate import removed
import {
  createFallbackTokenIcon,
  formatTokenAmount,
  formatTokenAmountWithCommas,
  getBaseTokenIcon,
  getTokenIconDataUrl,
  getTokenIconFromMetadata,
  parseDecimalStringToBigInt
} from '~/lib/keeta-amount-utils';
import { useTokenService, processTokenMetadata, useBaseTokenInfo } from '~/lib/token-service';
import type { TokenFieldType, TokenRow } from '~/types/token';
import { getActiveWalletName } from '~/lib/wallet-info';
import { getContacts, type ContactRecord } from '~/lib/contacts';
import {
  detectAndReportFormTampering,
  sanitizeAndReportInput,
  sanitizeUserInput
} from '~/lib/ui-security';
import { useFocusTrap } from '~/lib/use-focus-trap';
import { securityMonitor } from '~/lib/security-monitor';
import { BackButton, Button, Input } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from './hooks/useSlidingPanels';
import { secureLogger } from '~/lib/secure-logger';
import type {
  MovableAsset,
  AssetLocationLike,
  KeetaAssetMovementAnchorInitiateTransferRequest,
  AssetTransferInstructions
} from '@keetanetwork/anchor/services/asset-movement/common.js';

const shortAddress = (value: string): string =>
  value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const PROCESSING_AVATAR_URL = new URL('../../icons/animated2.mp4', import.meta.url).href;
const KEETA_NETWORK_ICON_URL = new URL('../../icons/TLEOfKos_400x400.jpg', import.meta.url).href;
const BASE_NETWORK_ICON_URL = new URL('../../icons/baseNetworkLogo.png', import.meta.url).href;
const ETHEREUM_NETWORK_ICON_URL = new URL('../../icons/ethLogo.png', import.meta.url).href;

const TOKEN_SELECTION_ERROR = 'Select a token to send.';

type PayoutMethodType = 'internal-keeta' | 'anchor-network';

type PayoutMethodId = 'keeta-internal' | 'base-anchor';

type PayoutMethod = {
  id: PayoutMethodId;
  type: PayoutMethodType;
  label: string;
  group: 'network';
  subtitle?: string;
  iconUrl?: string;
};

const PAYOUT_METHODS: readonly PayoutMethod[] = [
  {
    id: 'keeta-internal',
    type: 'internal-keeta',
    label: 'Keeta Network',
    group: 'network',
    iconUrl: KEETA_NETWORK_ICON_URL
  },
  {
    id: 'base-anchor',
    type: 'anchor-network',
    label: 'Base Network',
    group: 'network',
    subtitle: 'via Anchor',
    iconUrl: BASE_NETWORK_ICON_URL
  }
];

const DEFAULT_PAYOUT_METHOD_ID: PayoutMethodId = 'keeta-internal';

type PayoutFilter = 'all' | 'network' | 'bank';

const EvmAddressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Enter a valid EVM address.');

type SendStep = 'form' | 'review' | 'password' | 'processing' | 'result';

const SEND_STEP_FLOW: readonly SendStep[] = ['form', 'review', 'password', 'processing', 'result'];

type SendFlowProps = {
  accountAddress: string;
  tokens: TokenRow[];
  malformedTokens: TokenRow[];
  baseTokenAddress: string;
  selectedTokenAddress?: string | null;
  initialToAddress?: string | null;
  initialToName?: string | null;
  initialAmount?: string | null;
  initialStep?: SendStep; // Allow starting at a specific step (e.g., 'review' for tips)
  initialReviewData?: ReviewData; // Pre-populated review data for direct review step
  onInitialDataApplied?: () => void;
  onClose: () => void;
  onComplete: () => Promise<void>;
  onNavigateToAddContact: (prefillAddress?: string) => void;
  onNavigateToSettings: () => void;
};

type SendFormState = {
  to: string;
  toName?: string; // Contact name for display
  amount: string;
  tokenAddress: string | null;
   payoutMethodId: PayoutMethodId;
};

type SendFormErrors = Partial<Record<keyof SendFormState | 'form' | 'password', string>>;

export type ReviewData = {
  to: string;
  toName?: string; // Contact name for display
  token: TokenRow;
  amount: bigint;
  displayAmount: string;
  availableBalance: bigint;
  availableDisplay: string;
  remainingDisplay: string;
  decimals: number;
  fieldType: TokenFieldType;
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskMessages: string[];
};

type RiskInput = {
  amount: bigint;
  availableBalance: bigint; // balance for the selected token
  token: TokenRow;
  hasOtherHoldings?: boolean; // whether wallet holds other assets with non-zero balance
};

type SubmitTransactionOptions = {
  lockAfter?: boolean;
};

const computeRisk = ({ amount, availableBalance, token, hasOtherHoldings = false }: RiskInput): {
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskMessages: string[];
} => {
  const warnings: string[] = [];
  let level: 'low' | 'medium' | 'high' | 'critical' = 'low';

  if (availableBalance === 0n || amount === 0n) {
    return{ riskLevel: 'low', riskMessages: ['Transaction appears safe.'] };
  }

  const basisPoints = Number((amount * 10000n) / availableBalance);
  const percent = basisPoints / 100;

  if (percent >= 95) {
    if (hasOtherHoldings) {
      warnings.push('This will empty your balance of this token.');
      level = 'high';
    } else {
      warnings.push('This transfer will almost drain your wallet.');
      level = 'critical';
    }
  } else if (percent >= 90) {
    warnings.push('This will use most of your balance of this token.');
    level = 'high';
  } else if (percent >= 75) {
    warnings.push('Large transfer relative to balance detected. Double-check the recipient.');
    level = 'medium';
  }

  if (availableBalance - amount < 0n) {
    warnings.push('Transfer exceeds your available balance.');
    level = 'critical';
  }

  if (token.isMalformed) {
    warnings.push('Token metadata could not be verified. Proceed with caution.');
    if (level === 'high') level = 'critical';
    else if (level === 'low') level = 'medium';
  }

  if (!token.ticker) {
    warnings.push('Token symbol is missing. Ensure this is the correct asset.');
    level = level === 'high' ? 'high' : 'medium';
  }

  if (percent >= 50 && level === 'low') {
    warnings.push('Significant portion of wallet balance is being moved.');
    level = 'medium';
  }

  // Provide context for low-risk transactions
  if (level === 'low' && warnings.length === 0) {
    if (percent < 10) {
      warnings.push('Small transaction relative to your balance.');
    } else if (percent < 25) {
      warnings.push('Moderate transaction amount.');
    } else {
      warnings.push('Transaction appears safe based on current balance.');
    }
  }

  return{ riskLevel: level, riskMessages: warnings };
};

const isTokenRow = (token: TokenRow | null | undefined): token is TokenRow =>
  Boolean(token && typeof token.token === 'string');

// Utility function to prepare review data for tip transactions
export const prepareTipReviewData = (
  toAddress: string,
  toName: string,
  amount: string,
  selectedToken: TokenRow,
  _baseTokenAddress: string
): ReviewData => {
  const decimals = selectedToken.decimalPlaces ?? 0;
  const fieldType: TokenFieldType = selectedToken.fieldType ?? 'decimalPlaces';
  const parsedAmount = parseDecimalStringToBigInt(amount, decimals, fieldType);

  const hasOtherHoldings = false; // For tips, we don't need to check other holdings
  const risk = computeRisk({
    amount: parsedAmount,
    availableBalance: selectedToken.amount ?? 0n,
    token: selectedToken,
    hasOtherHoldings
  });

  const availableDisplay = formatTokenAmountWithCommas(selectedToken.amount ?? 0n, decimals, fieldType);
  const displayAmount = formatTokenAmountWithCommas(parsedAmount, decimals, fieldType);
  const remainingBalance = (selectedToken.amount ?? 0n) - parsedAmount;
  const remainingDisplay = formatTokenAmountWithCommas(remainingBalance, decimals, fieldType);

  return{
    to: toAddress.trim(),
    toName,
    token: selectedToken,
    amount: parsedAmount,
    displayAmount,
    availableBalance: selectedToken.amount ?? 0n,
    availableDisplay,
    remainingDisplay,
    decimals,
    fieldType,
    riskLevel: risk.riskLevel,
    riskMessages: risk.riskMessages
  };
};

const SendFlow: React.FC<SendFlowProps> = ({
  accountAddress,
  tokens,
  malformedTokens,
  baseTokenAddress,
  selectedTokenAddress,
  initialToAddress,
  initialToName,
  initialAmount,
  initialStep = 'form',
  initialReviewData,
  onInitialDataApplied,
  onClose,
  onComplete,
  onNavigateToAddContact,
  onNavigateToSettings
}) => {
  const {
    sendTokens,
    client,
    network,
    unlockSession
  } = useKeeta(
    state => ({
      sendTokens: state.sendTokens,
      client: state.client,
      network: state.network,
      unlockSession: state.unlockSession
    }),
    shallow
  );
  const [walletName, setWalletName] = useState('Account 1');
  const [requirePasswordPerTransaction, setRequirePasswordPerTransaction] = useState(false);
  const [form, setForm] = useState<SendFormState>({
    to: initialToAddress ?? '',
    toName: initialToName ?? undefined,
    amount: initialAmount ?? '',
    tokenAddress: selectedTokenAddress || baseTokenAddress || null,
    payoutMethodId: DEFAULT_PAYOUT_METHOD_ID
  });
  const [errors, setErrors] = useState<SendFormErrors>({});
  const { getTokenMetadata } = useTokenService();
  const [baseTokenRow, setBaseTokenRow] = useState<TokenRow | null>(null);
  const sanitizeFormState = useCallback(
    (state: SendFormState): SendFormState => ({
      to: sanitizeUserInput(state.to, { mode: 'address' }),
      toName: typeof state.toName === 'string' ? sanitizeUserInput(state.toName) : undefined,
      amount: sanitizeUserInput(state.amount, { mode: 'numeric' }),
      tokenAddress: state.tokenAddress,
      payoutMethodId: state.payoutMethodId
    }),
    []
  );
  const {
    active: step,
    previous: previousStep,
    direction: stepDirection,
    animating: isStepAnimating,
    goTo: goToStepInternal
  } = useSlidingPanels<SendStep>({
    initial: initialStep,
    order: SEND_STEP_FLOW,
    duration: SLIDING_PANEL_TRANSITION_DURATION
  });
  const [reviewData, setReviewData] = useState<ReviewData | null>(initialReviewData || null);
  const [password, setPassword] = useState('');
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [isContactMenuOpen, setContactMenuOpen] = useState(false);
  const [isTokenMenuOpen, setTokenMenuOpen] = useState(false);
  const [isPayoutMenuOpen, setPayoutMenuOpen] = useState(false);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [sending, setSending] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [processingVideoError, setProcessingVideoError] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contactMenuRef = useRef<HTMLDivElement | null>(null);
  const tokenMenuRef = useRef<HTMLDivElement | null>(null);
  const payoutMenuRef = useRef<HTMLDivElement | null>(null);
  const handleCloseRef = useRef<() => void>(() => {});
  const isMountedRef = useRef(true);
  const lastAppliedInitialDataRef = useRef<string | null>(null);
  const lastValidatedFormRef = useRef<SendFormState | null>(null);
  const reviewIntegrityRef = useRef<string | null>(null);
  const [payoutSearch, setPayoutSearch] = useState('');
  const [payoutFilter, setPayoutFilter] = useState<PayoutFilter>('all');

  const invalidateReviewIntegrity = useCallback(() => {
    lastValidatedFormRef.current = null;
    reviewIntegrityRef.current = null;
  }, []);

  useFocusTrap(contactMenuRef, isContactMenuOpen, 'send-flow.contact-menu');
  useFocusTrap(tokenMenuRef, isTokenMenuOpen, 'send-flow.token-menu');
  useFocusTrap(payoutMenuRef, isPayoutMenuOpen, 'send-flow.payout-menu');

  useEffect(() => () => {
    isMountedRef.current = false;
  }, []);

  useEffect(() => {
    const hasInitialData =
      typeof initialToAddress !== 'undefined' ||
      typeof initialToName !== 'undefined' ||
      typeof initialAmount !== 'undefined';

    if (!hasInitialData) {
      return;
    }

    const key = JSON.stringify({
      to: initialToAddress ?? null,
      name: initialToName ?? null,
      amount: initialAmount ?? null
    });

    if (lastAppliedInitialDataRef.current === key) {
      return;
    }

    lastAppliedInitialDataRef.current = key;

    invalidateReviewIntegrity();
    setForm((prev) => {
      const resolvedTokenAddress =
        prev.tokenAddress ??
        (selectedTokenAddress && selectedTokenAddress.length > 0 ? selectedTokenAddress : undefined) ??
        (baseTokenAddress && baseTokenAddress.length > 0 ? baseTokenAddress : undefined) ??
        null;

      return sanitizeFormState({
        ...prev,
        to: typeof initialToAddress !== 'undefined' ? initialToAddress ?? '' : prev.to,
        toName: typeof initialToName !== 'undefined' ? initialToName ?? undefined : prev.toName,
        amount: typeof initialAmount !== 'undefined' ? initialAmount ?? '' : prev.amount,
        tokenAddress: resolvedTokenAddress
      });
    });

    setErrors((prevErrors) => {
      const { to: _toError, amount: _amountError, ...rest } = prevErrors;
      return rest;
    });

    if (onInitialDataApplied) {
      onInitialDataApplied();
    }
  }, [
    initialToAddress,
    initialToName,
    initialAmount,
    onInitialDataApplied,
    baseTokenAddress,
    selectedTokenAddress,
    sanitizeFormState,
    invalidateReviewIntegrity
  ]);

  // Initialize validation refs when initialReviewData is provided (for direct review flow like tips)
  useEffect(() => {
    if (!initialReviewData || initialStep !== 'review') {
      return;
    }

    // Set the form state to match the review data
    const formSnapshot: SendFormState = {
      to: initialReviewData.to,
      toName: initialReviewData.toName,
      amount: initialReviewData.displayAmount,
      tokenAddress: initialReviewData.token.token,
      payoutMethodId: DEFAULT_PAYOUT_METHOD_ID
    };

    // Initialize the validation refs that submitTransaction expects
    lastValidatedFormRef.current = formSnapshot;

    // Set the integrity snapshot
    const integritySnapshot = JSON.stringify({
      to: initialReviewData.to,
      amount: initialReviewData.amount.toString(),
      token: initialReviewData.token.token
    });
    reviewIntegrityRef.current = integritySnapshot;

    // Update form state
    setForm(sanitizeFormState(formSnapshot));
  }, [initialReviewData, initialStep, sanitizeFormState]);

  useEffect(() => {
    let cancelled = false;

    const loadBaseTokenMetadata = async () => {
      if (!baseTokenAddress) {
        setBaseTokenRow(null);
        return;
      }

      try {
        const processed = await processTokenMetadata(
          baseTokenAddress,
          undefined,
          undefined,
          baseTokenAddress,
          getTokenMetadata
        );

        if (!cancelled) {
          setBaseTokenRow({
            token: baseTokenAddress,
            amount: 0n,
            name: processed.name,
            ticker: processed.ticker,
            decimalPlaces: processed.decimalPlaces,
            fieldType: processed.fieldType,
            metadata: processed.metadata,
            isMalformed: processed.isMalformed
          });
        }
      } catch (error) {
        secureLogger.warn('[SendFlow] Failed to load base token metadata:', error);
        if (!cancelled) {
          setBaseTokenRow(null);
        }
      }
    };

    void loadBaseTokenMetadata();

    return() => {
      cancelled = true;
    };
  }, [baseTokenAddress, getTokenMetadata]);

  const combinedTokens = useMemo(() => {
    const merged = [...tokens];
    const includesToken = (tokenAddress: string): boolean =>
      merged.some((entry) => entry.token === tokenAddress);

    malformedTokens.forEach((token) => {
      if (!includesToken(token.token)) {
        merged.push(token);
      }
    });

    if (baseTokenAddress && !includesToken(baseTokenAddress) && baseTokenRow) {
      merged.unshift(baseTokenRow);
    }

    return merged;
  }, [tokens, malformedTokens, baseTokenAddress, baseTokenRow]);

  const getContactNetworkIconUrl = (network?: ContactRecord['network']): string => {
    if (network === 'base') return BASE_NETWORK_ICON_URL;
    if (network === 'ethereum') return ETHEREUM_NETWORK_ICON_URL;
    return KEETA_NETWORK_ICON_URL;
  };

  const selectedToken = useMemo(() => {
    if (!form.tokenAddress) {
      return null;
    }
    const token = combinedTokens.find((token) => token.token === form.tokenAddress) ?? null;
    return token;
  }, [combinedTokens, form.tokenAddress]);

  const assetMovementClient = useMemo(() => {
    if (!client) {
      return null;
    }

    try {
      return new AssetMovement.Client(client);
    } catch (error) {
      secureLogger.warn('Failed to initialize asset movement client in SendFlow', error);
      return null;
    }
  }, [client]);

  const normalizedNetwork: 'test' | 'main' | null =
    network === 'test' || network === 'main' ? network : null;

  const payoutMethodsForNetwork = useMemo(() => {
    return PAYOUT_METHODS.map((method) => {
      if (method.id !== 'keeta-internal') {
        return method;
      }

      if (normalizedNetwork === 'test') {
        return{ ...method, subtitle: 'Testnet' } as PayoutMethod;
      }

      return{ ...method, subtitle: undefined } as PayoutMethod;
    });
  }, [normalizedNetwork]);

  const selectedPayoutMethod = useMemo(
    () => {
      const byId = payoutMethodsForNetwork.find((method) => method.id === form.payoutMethodId);
      if (byId) {
        return byId;
      }
      const fallback = payoutMethodsForNetwork[0] ?? PAYOUT_METHODS[0];
      return fallback;
    },
    [form.payoutMethodId, payoutMethodsForNetwork]
  );

  const filteredPayoutMethods = useMemo(() => {
    const search = payoutSearch.trim().toLowerCase();
    return payoutMethodsForNetwork.filter((method) => {
      if (payoutFilter !== 'all' && method.group !== payoutFilter) {
        return false;
      }
      if (!search) {
        return true;
      }
      return method.label.toLowerCase().includes(search);
    });
  }, [payoutFilter, payoutSearch, payoutMethodsForNetwork]);

  // Calculate operation fee for send operation
  const amountBigInt = useMemo(() => {
    if (!form.amount.trim() || !selectedToken) {
      return undefined;
    }

    try {
      const decimals = selectedToken.decimalPlaces ?? 0;
      const fieldType: TokenFieldType = selectedToken.fieldType ?? 'decimalPlaces';
      const parsed = parseDecimalStringToBigInt(form.amount.trim(), decimals, fieldType);

      if (parsed <= 0n) {
        return undefined;
      }

      return parsed;
    } catch (error) {
      secureLogger.warn('[SendFlow] Failed to parse amount for fee calculation:', {
        message: error instanceof Error ? error.message : String(error)
      });
      return undefined;
    }
  }, [form.amount, selectedToken]);

  const hasValidRecipient = useMemo(() => {
    const trimmed = form.to.trim();
    if (!trimmed) {
      return false;
    }
    if (selectedPayoutMethod.type !== 'internal-keeta') {
      return false;
    }
    try {
      KeetaNet.lib.Account.fromPublicKeyString(trimmed);
      return true;
    } catch (error) {
      secureLogger.warn('[SendFlow] Recipient validation failed for fee calculation:', {
        message: error instanceof Error ? error.message : String(error)
      });
      return false;
    }
  }, [form.to, selectedPayoutMethod]);

  const trimmedRecipient = form.to.trim();
  const operationForFee: 'send' | 'distribute' =
    selectedToken && selectedToken.token === baseTokenAddress ? 'send' : 'distribute';
  const tokenAddressForFee = operationForFee === 'send' ? undefined : selectedToken?.token;
  const canQuoteFee = Boolean(client && selectedToken && amountBigInt !== undefined && hasValidRecipient);

  const { fee, feeKta, loading: feeLoading, error: feeError, isEnabled: isFeeEnabled } = useTokenOperationFeeQuote({
    client: client ?? undefined,
    operation: operationForFee,
    tokenAddress: tokenAddressForFee,
    amount: amountBigInt,
    recipient: hasValidRecipient ? trimmedRecipient : undefined,
    enabled: canQuoteFee
  });

  const baseTokenInfo = useBaseTokenInfo();

  const displayFee = useMemo(() => {
    if (feeLoading || feeError) return null;
    try {
      if (!baseTokenInfo) return feeKta;
      const raw = BigInt(fee);
      const formatted = formatTokenAmountWithCommas(raw, baseTokenInfo.decimalPlaces, baseTokenInfo.fieldType);
      return`${formatted} ${baseTokenInfo.ticker}`.trim();
    } catch {
      return feeKta;
    }
  }, [fee, feeLoading, feeError, feeKta, baseTokenInfo]);

  const availableBalance = selectedToken?.amount ?? 0n;
  const decimals = selectedToken?.decimalPlaces ?? 0;
  const fieldType: TokenFieldType = selectedToken?.fieldType ?? 'decimalPlaces';

  const formattedAvailableBalance = useMemo(
    () => formatTokenAmountWithCommas(availableBalance, decimals, fieldType),
    [availableBalance, decimals, fieldType]
  );

  const closeMenus = useCallback(() => {
    setContactMenuOpen(false);
    setTokenMenuOpen(false);
    setPayoutMenuOpen(false);
  }, []);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!containerRef.current) {
        return;
      }
      if (!containerRef.current.contains(event.target as Node)) {
        closeMenus();
      }
    };

    if (isContactMenuOpen || isTokenMenuOpen || isPayoutMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return() => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isContactMenuOpen, isTokenMenuOpen, isPayoutMenuOpen, closeMenus]);

  const loadContacts = useCallback(async () => {
    setIsLoadingContacts(true);
    try {
      const list = await getContacts();
      setContacts(list);
    } catch (error) {
      secureLogger.warn('Unable to load contacts', error);
    } finally {
      setIsLoadingContacts(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    const loadSettings = async () => {
      try {
        const settings = await getWalletSettings();
        if (mounted) {
          setRequirePasswordPerTransaction(settings.requirePasswordPerTransaction);
        }
      } catch (error) {
        secureLogger.warn('Failed to load wallet settings', error);
      }
    };

    const loadName = async () => {
      try {
        const name = await getActiveWalletName();
        if (mounted) {
          setWalletName(name);
        }
      } catch (error) {
        secureLogger.warn('Failed to load wallet name', error);
      }
    };

    void loadSettings();
    void loadName();
    void loadContacts();

    return() => {
      mounted = false;
    };
  }, [loadContacts]);

  const handleInputChange = (field: keyof SendFormState) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const sanitized = sanitizeAndReportInput(event.target.value, `send-flow.${field}`, {
        mode: field === 'amount' ? 'numeric' : 'address'
      });

      if (sanitized !== event.target.value) {
        event.target.value = sanitized;
      }

      invalidateReviewIntegrity();
      setForm((prev) => {
        const updates: Partial<SendFormState> = { [field]: sanitized };
        if (field === 'to') {
          updates.toName = undefined;
        }
        return sanitizeFormState({ ...prev, ...updates });
      });
      setErrors((prev) => {
        if (!prev[field]) {
          return prev;
        }
        const next = { ...prev };
        delete next[field];
        return next;
      });
    };

  const handleSelectContact = (contact: ContactRecord) => {
    const sanitizedAddress = sanitizeUserInput(contact.address, { mode: 'address' }).trim();
    const sanitizedName = sanitizeUserInput(contact.name);

    const contactNetwork = contact.network;
    const nextPayoutMethodId: PayoutMethodId | undefined =
      contactNetwork === 'keeta'
        ? 'keeta-internal'
        : contactNetwork === 'base'
          ? 'base-anchor'
          : undefined;

    invalidateReviewIntegrity();
    setForm((prev) =>
      sanitizeFormState({
        ...prev,
        to: sanitizedAddress,
        toName: sanitizedName,
        payoutMethodId: nextPayoutMethodId ?? prev.payoutMethodId
      })
    );
    setErrors((prev) => {
      if (!prev.to) {
        return prev;
      }
      const next = { ...prev };
      delete next.to;
      return next;
    });
    setContactMenuOpen(false);
  };

  const toggleContactMenu = () => {
    setContactMenuOpen((open) => {
      const next = !open;
      if (next) {
        setTokenMenuOpen(false);
        void loadContacts();
      }
      return next;
    });
  };

  const toggleTokenMenu = () => {
    setTokenMenuOpen((open) => {
      const next = !open;
      if (next) {
        setContactMenuOpen(false);
        setPayoutMenuOpen(false);
      }
      return next;
    });
  };

  const togglePayoutMenu = () => {
    setPayoutMenuOpen((open) => {
      const next = !open;
      if (next) {
        setContactMenuOpen(false);
        setTokenMenuOpen(false);
      }
      return next;
    });
  };

  const handleSelectToken = (token: TokenRow) => {
    invalidateReviewIntegrity();
    setForm((prev) => ({ ...prev, tokenAddress: token.token }));
    setErrors((prev) => {
      if (prev.form !== TOKEN_SELECTION_ERROR) {
        return prev;
      }
      const next = { ...prev };
      delete next.form;
      return next;
    });
    setTokenMenuOpen(false);
  };

  const handleSelectPayoutMethod = (method: PayoutMethod) => {
    invalidateReviewIntegrity();
    setForm((prev) => sanitizeFormState({ ...prev, payoutMethodId: method.id }));
    setPayoutMenuOpen(false);
  };

  const handleUseMaxAmount = () => {
    if (!selectedToken) {
      return;
    }
    const plain = formatTokenAmount(availableBalance, decimals, fieldType);
    invalidateReviewIntegrity();
    setForm((prev) => sanitizeFormState({ ...prev, amount: plain }));
    setErrors((prev) => {
      if (!prev.amount) {
        return prev;
      }
      const next = { ...prev };
      delete next.amount;
      return next;
    });
  };

  const goToStep = useCallback((nextStep: SendStep) => goToStepInternal(nextStep), [goToStepInternal]);

  const validateForm = useCallback((state: SendFormState): {
    parsedAmount: bigint | null;
    token: TokenRow | null;
    errors: SendFormErrors;
  } => {
    const nextErrors: SendFormErrors = {};

    const payoutMethod = PAYOUT_METHODS.find((method) => method.id === state.payoutMethodId) ?? PAYOUT_METHODS[0];

    const recipient = state.to.trim();
    if (!recipient) {
      nextErrors.to = 'Recipient is required.';
    } else if (payoutMethod.type === 'internal-keeta') {
      try {
        KeetaNet.lib.Account.fromPublicKeyString(recipient);
      } catch {
        nextErrors.to = 'Enter a valid Keeta address.';
      }
    } else if (payoutMethod.id === 'base-anchor') {
      const result = EvmAddressSchema.safeParse(recipient);
      if (!result.success) {
        const issue = result.error.issues[0];
        nextErrors.to = issue?.message ?? 'Enter a valid EVM address.';
      }
    }

    const token = selectedToken;
    if (!isTokenRow(token)) {
      nextErrors.form = TOKEN_SELECTION_ERROR;
    }

    let parsedAmount: bigint | null = null;

    const amountInput = state.amount.trim();
    if (!amountInput) {
      nextErrors.amount = 'Amount is required.';
    } else {
      const numeric = amountInput.replace(/,/g, '').trim();
      if (!/^\d+(?:\.\d+)?$/.test(numeric)) {
        nextErrors.amount = 'Enter a valid amount.';
      } else if (token) {
        try {
          parsedAmount = parseDecimalStringToBigInt(numeric, decimals, fieldType);
          if (parsedAmount <= 0n) {
            nextErrors.amount = 'Amount must be greater than zero.';
          } else if (parsedAmount > (token.amount ?? 0n)) {
            nextErrors.amount = 'Amount exceeds available balance.';
          }
        } catch (error) {
          secureLogger.warn('Amount parsing error', error);
          nextErrors.amount = 'Unable to interpret the amount provided.';
        }
      }
    }

    return{ parsedAmount, token: token ?? null, errors: nextErrors };
  }, [decimals, fieldType, selectedToken]);

  const handleReview = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const sanitized = sanitizeFormState(form);
    const tampered = detectAndReportFormTampering(form, sanitized, 'send-flow.form');

    if (tampered) {
      setForm(sanitized);
    }

    lastValidatedFormRef.current = sanitized;
    const { parsedAmount, token, errors: validationErrors } = validateForm(sanitized);
    if (Object.keys(validationErrors).length > 0 || !token || parsedAmount === null) {
      setErrors(validationErrors);
      reviewIntegrityRef.current = null;
      lastValidatedFormRef.current = null;
      return;
    }

    setErrors({});

    const hasOtherHoldings = combinedTokens.some((t) => t.token !== token.token && (t.amount ?? 0n) > 0n);
    const risk = computeRisk({ amount: parsedAmount, availableBalance: token.amount ?? 0n, token, hasOtherHoldings });
    const availableDisplay = formatTokenAmountWithCommas(token.amount ?? 0n, decimals, fieldType);
    const displayAmount = formatTokenAmountWithCommas(parsedAmount, decimals, fieldType);
    const remainingBalance = (token.amount ?? 0n) - parsedAmount;
    const remainingDisplay = formatTokenAmountWithCommas(remainingBalance, decimals, fieldType);

    const nextReviewData: ReviewData = {
      to: sanitized.to.trim(),
      toName: sanitized.toName,
      token,
      amount: parsedAmount,
      displayAmount,
      availableBalance: token.amount ?? 0n,
      availableDisplay,
      remainingDisplay,
      decimals,
      fieldType,
      riskLevel: risk.riskLevel,
      riskMessages: risk.riskMessages
    };

    const integritySnapshot = JSON.stringify({
      to: nextReviewData.to,
      amount: parsedAmount.toString(),
      token: token.token
    });
    reviewIntegrityRef.current = integritySnapshot;

    setReviewData(nextReviewData);
    goToStep('review');
  };

  const notifyActivityOfTransaction = useCallback((transactionHash?: string | null) => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      return;
    }

    try {
      chrome.runtime.sendMessage(
        {
          type: 'TRANSACTION_SUBMITTED',
          transactionHash: transactionHash ?? undefined,
          timestamp: Date.now()
        },
        () => {
          const runtimeError = chrome.runtime.lastError;
          if (runtimeError && import.meta.env.DEV) {
            secureLogger.warn('SendFlow: activity refresh message failed', runtimeError);
          }
        }
      );
    } catch (error) {
      if (import.meta.env.DEV) {
        secureLogger.warn('SendFlow: failed to notify activity refresh', error);
      }
    }
  }, []);

  const submitTransaction = useCallback(
    async ({ lockAfter }: SubmitTransactionOptions = {}) => {
      if (!reviewData) {
        return;
      }

      if (!sendTokens) {
        setErrors({ form: 'Sending tokens is unavailable at the moment.' });
        return;
      }

      const snapshot = lastValidatedFormRef.current;
      if (!snapshot) {
        securityMonitor.logEvent('unauthorized_access', 'medium', 'Missing validated send form snapshot', {
          context: 'send-flow.submit'
        });
        setErrors({ form: 'Transaction details expired. Please review again.' });
        goToStep('form');
        return;
      }

      const sanitizedSnapshot = sanitizeFormState(snapshot);
      const tampered = detectAndReportFormTampering(snapshot, sanitizedSnapshot, 'send-flow.review');
      lastValidatedFormRef.current = sanitizedSnapshot;

      if (tampered) {
        securityMonitor.logEvent('unauthorized_access', 'high', 'Send form tampering detected before submission', {
          context: 'send-flow.submit'
        });
        setForm(sanitizedSnapshot);
        setErrors({ form: 'Transaction form changed. Please review again.' });
        invalidateReviewIntegrity();
        goToStep('form');
        return;
      }

      const { parsedAmount, token, errors: validationErrors } = validateForm(sanitizedSnapshot);
      if (Object.keys(validationErrors).length > 0 || !token || parsedAmount === null) {
        securityMonitor.logEvent('unauthorized_access', 'medium', 'Send form failed revalidation before submission', {
          context: 'send-flow.submit'
        });
        setErrors({ form: 'Transaction details failed validation. Please review again.' });
        invalidateReviewIntegrity();
        goToStep('form');
        return;
      }

      const expectedSnapshot = reviewIntegrityRef.current;
      const actualSnapshot = JSON.stringify({
        to: sanitizedSnapshot.to.trim(),
        amount: parsedAmount.toString(),
        token: token.token
      });

      const integrityMismatch =
        !expectedSnapshot ||
        expectedSnapshot !== actualSnapshot ||
        parsedAmount !== reviewData.amount ||
        token.token !== reviewData.token.token;

      if (integrityMismatch) {
        securityMonitor.logEvent('unauthorized_access', 'high', 'Send review integrity mismatch detected', {
          context: 'send-flow.submit',
          expected: expectedSnapshot ?? 'missing',
          actual: actualSnapshot
        });
        setErrors({ form: 'Transaction details changed. Please review again.' });
        invalidateReviewIntegrity();
        goToStep('form');
        return;
      }

      goToStep('processing');
      setSending(true);

      try {
        let transactionHash: string | null = null;

        const payoutMethod = PAYOUT_METHODS.find((method) => method.id === sanitizedSnapshot.payoutMethodId) ?? PAYOUT_METHODS[0];

        if (payoutMethod.type === 'internal-keeta') {
          const tokenAddress = reviewData.token.token;
          const isBaseToken = tokenAddress === baseTokenAddress;
          const publishResult = await sendTokens(
            reviewData.to,
            reviewData.amount,
            isBaseToken ? undefined : tokenAddress,
            undefined
          );

          if (publishResult && typeof publishResult === 'object') {
            const candidate = publishResult as Record<string, unknown>;
            const possibleKeys = ['hash', 'txHash', 'transactionHash', 'id'];
            for (const key of possibleKeys) {
              const value = candidate[key];
              if (typeof value === 'string' && value.length > 0) {
                transactionHash = value;
                break;
              }
            }
          }
        } else {
          if (!assetMovementClient) {
            setErrors({ form: 'Anchor payout is not available at the moment.' });
            setSending(false);
            goToStep('review');
            return;
          }

          const anchorNetwork = normalizedNetwork;
          if (!anchorNetwork) {
            setErrors({ form: 'Anchor payout is not available on this network.' });
            setSending(false);
            goToStep('review');
            return;
          }

          const keetaNetworkId = 21378n;
          const baseChainId = 8453n;

          const fromLocation: AssetLocationLike = `chain:keeta:${keetaNetworkId}` as AssetLocationLike;
          const toLocation: AssetLocationLike = `chain:evm:${baseChainId}` as AssetLocationLike;

          const tokenAddress = reviewData.token.token;

          const providers = await assetMovementClient.getProvidersForTransfer({
            asset: tokenAddress as MovableAsset,
            from: fromLocation,
            to: toLocation
          });

          if (!providers || providers.length === 0) {
            setErrors({ form: 'No Anchor providers available for this payout method.' });
            setSending(false);
            goToStep('review');
            return;
          }

          const provider = providers[0];

          const initiateRequest: KeetaAssetMovementAnchorInitiateTransferRequest = {
            asset: tokenAddress as MovableAsset,
            from: { location: fromLocation },
            to: {
              location: toLocation,
              recipient: sanitizedSnapshot.to.trim()
            },
            value: parsedAmount.toString()
          };

          const transfer = await provider.initiateTransfer(initiateRequest);

          if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
            try {
              chrome.runtime.sendMessage(
                {
                  type: 'ANCHOR_TRACK_OUTBOUND_TRANSFER',
                  transferId: transfer.transferId,
                  asset: tokenAddress,
                  fromLocation,
                  toLocation,
                  network: anchorNetwork,
                  displayAmount: reviewData.displayAmount,
                  ticker: reviewData.token.ticker || undefined,
                  recipient: sanitizedSnapshot.to.trim()
                },
                () => {
                  const runtimeError = chrome.runtime.lastError;
                  if (runtimeError && import.meta.env.DEV) {
                    secureLogger.warn('SendFlow: ANCHOR_TRACK_OUTBOUND_TRANSFER message failed', runtimeError);
                  }
                }
              );
            } catch (error) {
              if (import.meta.env.DEV) {
                secureLogger.warn('SendFlow: failed to trigger ANCHOR_TRACK_OUTBOUND_TRANSFER', error);
              }
            }
          }

          const keetaInstructions = transfer.instructions.filter(
            (instruction: AssetTransferInstructions) => instruction.type === 'KEETA_SEND'
          );

          if (!keetaInstructions.length) {
            setErrors({ form: 'Anchor payout instructions are not supported by this wallet.' });
            setSending(false);
            goToStep('review');
            return;
          }

          const instruction = keetaInstructions[0];

          const keetaAmount = BigInt(instruction.value);

          const publishResult = await sendTokens(
            instruction.sendToAddress,
            keetaAmount,
            instruction.tokenAddress,
            undefined
          );

          if (publishResult && typeof publishResult === 'object') {
            const candidate = publishResult as Record<string, unknown>;
            const possibleKeys = ['hash', 'txHash', 'transactionHash', 'id'];
            for (const key of possibleKeys) {
              const value = candidate[key];
              if (typeof value === 'string' && value.length > 0) {
                transactionHash = value;
                break;
              }
            }
          }
        }

        notifyActivityOfTransaction(transactionHash);

        // Wait a bit for the transaction to propagate before refreshing balances
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await onComplete();

        const successMessage = 'Transaction submitted successfully.';
        setResultMessage(successMessage);
        if (lockAfter) {
          setPassword('');
        }
        goToStep('result');
      } catch (error) {
        secureLogger.error('Failed to submit transaction', error);
        setErrors({ form: 'Failed to submit transaction. Please try again.' });
        goToStep('review');
      } finally {
        if (isMountedRef.current) {
          setSending(false);
          setPassword('');
        }
      }
    },
    [
      reviewData,
      sendTokens,
      sanitizeFormState,
      validateForm,
      goToStep,
      onComplete,
      baseTokenAddress,
      notifyActivityOfTransaction,
      setForm,
      invalidateReviewIntegrity,
      assetMovementClient,
      normalizedNetwork
    ]
  );

  const handleSign = async () => {
    if (!reviewData) {
      return;
    }

    if (requirePasswordPerTransaction) {
      goToStep('password');
      return;
    }

    await submitTransaction();
  };

  const handlePasswordSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    if (!password.trim()) {
      setErrors({ password: 'Password is required.' });
      return;
    }
    setErrors({});
    setSending(true);

    try {
      const result = await unlockSession(password.trim());
      if (!result.success) {
        setErrors({ password: result.error || 'Unable to unlock wallet.' });
        setSending(false);
        return;
      }
      await submitTransaction();
    } catch (error) {
      secureLogger.error('Failed to unlock session', error);
      setErrors({ password: 'Unable to unlock session. Try again.' });
      setSending(false);
    }
  };

  const resetFlow = useCallback(() => {
    setForm(
      sanitizeFormState({
        to: '',
        toName: undefined,
        amount: '',
        tokenAddress: baseTokenAddress || null,
        payoutMethodId: DEFAULT_PAYOUT_METHOD_ID
      })
    );
    setErrors({});
    setReviewData(null);
    setPassword('');
    goToStep('form');
    setResultMessage(null);
    closeMenus();
    invalidateReviewIntegrity();
  }, [baseTokenAddress, closeMenus, goToStep, sanitizeFormState, invalidateReviewIntegrity]);

  const handleClose = useCallback(() => {
    resetFlow();
    onClose();
  }, [resetFlow, onClose]);

  useEffect(() => {
    handleCloseRef.current = handleClose;
  }, [handleClose]);

  useEffect(() => {
    if (step !== 'result') {
      return;
    }

    const dismiss = () => handleCloseRef.current();
    const timeoutId = window.setTimeout(dismiss, 3000);
    const container = containerRef.current;

    container?.addEventListener('click', dismiss);

    return() => {
      clearTimeout(timeoutId);
      container?.removeEventListener('click', dismiss);
    };
  }, [step]);

  const handleBack = () => {
    if (step === 'review') {
      invalidateReviewIntegrity();
      goToStep('form');
    } else if (step === 'password') {
      goToStep('review');
    } else {
      // form step - go back to dashboard
      handleClose();
    }
  };

  const renderTokenIcon = (token: TokenRow) => {
    const tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
    const icon = tokenIcon || (token.ticker === 'KTA' ? getBaseTokenIcon() : null);
    const fallbackIcon = !icon ? createFallbackTokenIcon(token.ticker || 'T') : null;
    const src = icon ? getTokenIconDataUrl(icon) : fallbackIcon ? getTokenIconDataUrl(fallbackIcon) : null;
    const fallbackLabel = token.ticker?.slice(0, 2).toUpperCase() || 'T';

    if (src) {
      return<img src={src} alt={`${token.ticker || 'Token'} icon`} />;
    }

    return(
      <div className="send-token-fallback" aria-hidden="true">
        {fallbackLabel}
      </div>
    );
  };

  const canReview = Boolean(form.to.trim() && form.amount.trim() && form.tokenAddress);

  const renderStep = (stepToRender: 'form' | 'review' | 'password' | 'processing' | 'result') => {
    if (stepToRender === 'form') {
      return(
        <div className="token-form-layout">
          <div className="unified-page-header token-form-header">
            <h1>Send Token</h1>
            <p>Transfer tokens to another Keeta address</p>
          </div>

          <div className="token-form-body">
            <form id="send-form" className="send-form token-form" onSubmit={handleReview} noValidate>
              <div className="token-form-fields">
                <div className="token-field-section">
                  <h3 className="send-section-title">From</h3>
                  <div className="send-from-card">
                    <div className="send-from-avatar">
                      <Wallet size={20} />
                    </div>
                    <div className="send-from-info">
                      <span className="send-from-name">{walletName}</span>
                      <div className="send-from-address-container">
                        <Wallet size={14} className="wallet-icon" />
                        <span className="send-from-address">{shortAddress(accountAddress)}</span>
                      </div>
                    </div>
                  </div>
                  <div className="send-payout-method">
                    <span className="send-payout-label">Payout Method</span>
                    <button
                      type="button"
                      className="send-payout-selector"
                      onClick={togglePayoutMenu}
                    >
                      <div className="send-payout-selector-main">
                        <div className="send-payout-selector-icon" aria-hidden="true">
                          {selectedPayoutMethod.iconUrl ? (
                            <img
                              src={selectedPayoutMethod.iconUrl}
                              alt=""
                              className="send-payout-selector-icon-image"
                            />
                          ) : (
                            <Wallet size={16} />
                          )}
                        </div>
                        <div className="send-payout-selector-text">
                          <span className="send-payout-selector-title">{selectedPayoutMethod.label}</span>
                          {selectedPayoutMethod.subtitle ? (
                            <span className="send-payout-selector-subtitle">{selectedPayoutMethod.subtitle}</span>
                          ) : null}
                        </div>
                      </div>
                      <ChevronDown size={14} />
                    </button>
                  </div>
                </div>

                <div className="token-field-section">
                  <div className="send-section-header">
                    <h3 className="send-section-title">To address</h3>
                    <Button type="button" className="send-contacts-button" onClick={toggleContactMenu} variant="surface" size="compact">
                      <UserRoundPlus size={16} />
                      <span>Contacts</span>
                      <ChevronDown size={14} />
                    </Button>
                  </div>
                  <div className="send-input-wrapper">
                    <Input
                      type="text"
                      className="send-input"
                      placeholder="Enter a valid Keeta address"
                      value={form.to}
                      onChange={handleInputChange('to')}
                    />
                    {errors.to ? (
                      <span className="send-field-error" role="alert">
                        {errors.to}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="token-field-section">
                  <div className="send-section-header">
                    <h3 className="send-section-title">Amount (Token)</h3>
                    <Button type="button" className="send-max-button" onClick={handleUseMaxAmount} variant="surface" size="compact">
                      Available: {formattedAvailableBalance}
                    </Button>
                  </div>
                  <div className="send-amount-input-container">
                    <Input
                      type="text"
                      className="send-amount-input"
                      value={form.amount}
                      onChange={handleInputChange('amount')}
                      placeholder="0.00"
                      inputMode="decimal"
                      autoComplete="off"
                    />
                    <Button type="button" className="send-token-selector" onClick={toggleTokenMenu} variant="surface" size="compact">
                      {selectedToken ? (
                        <>
                          <div className="send-token-icon">{renderTokenIcon(selectedToken)}</div>
                          <span className="send-token-symbol">{selectedToken.ticker || '—'}</span>
                        </>
                      ) : (
                        <span className="send-token-placeholder">Select Token</span>
                      )}
                      <ChevronDown size={12} />
                    </Button>
                  </div>
                  {errors.amount ? (
                    <span className="send-field-error" role="alert">
                      {errors.amount}
                    </span>
                  ) : null}
                </div>

                {errors.form ? (
                  <div className="send-form-error" role="alert">
                    {errors.form}
                  </div>
                ) : null}
              </div>
            </form>
          </div>

          <div className="pinned-actions token-form-actions">
            <div className="pinned-actions-inner">
              <div className="operation-fee-row">
                <span className="operation-fee-label">Operation Fee:</span>
                <span className="operation-fee-value">
                  {!isFeeEnabled
                    ? '-'
                    : feeLoading
                      ? <span className="btn-spinner" role="status" aria-label="Calculating fee" />
                      : feeError
                        ? 'Error'
                        : (displayFee ?? feeKta ?? '—')}
                </span>
              </div>

              <ActionButton
                label="Review Transaction"
                icon={<SendIcon size={18} />}
                variant="primary"
                fullWidth
                type="submit"
                form="send-form"
                disabled={!canReview}
              />
            </div>
          </div>
        </div>
      );
    }

    if (stepToRender === 'review' && reviewData) {
      return(
        <div className="send-review">
          <header className="send-review-header">
            <h2 className="send-review-title">Review Transaction</h2>
            <p className="send-review-subtitle">Please review the details before signing</p>
          </header>
          
          <div className="send-review-container">
            <section className="send-review-section">
              <div className="send-review-list">
                {/* From */}
                <div className="send-review-list-item">
                  <span className="send-review-label">From</span>
                  <div className="send-review-value-group">
                    <span className="send-review-value">{walletName}</span>
                    <div className="send-review-address">
                      <Wallet size={14} className="wallet-icon" />
                      <span className="send-review-subvalue">{shortAddress(accountAddress)}</span>
                    </div>
                  </div>
                </div>

                {/* To */}
                <div className="send-review-list-item">
                  <span className="send-review-label">To</span>
                  <div className="send-review-value-group">
                    <span className="send-review-value">{reviewData.toName || shortAddress(reviewData.to)}</span>
                    <div className="send-review-address">
                      <Wallet size={14} className="wallet-icon" />
                      <span className="send-review-subvalue">{shortAddress(reviewData.to)}</span>
                    </div>
                  </div>
                </div>

                {/* Token */}
                <div className="send-review-list-item">
                  <span className="send-review-label">Token</span>
                  <div className="send-review-value-group">
                    <span className="send-review-value">{reviewData.token.name || 'Unknown token'}</span>
                  </div>
                </div>

                {/* Amount */}
                <div className="send-review-list-item">
                  <span className="send-review-label">Amount</span>
                  <div className="send-review-value-group">
                    <div className="send-review-amount-with-token">
                      <span className="send-review-value">{reviewData.displayAmount}</span>
                      <div className="send-review-token-symbol">
                        <span>{reviewData.token.ticker || '—'}</span>
                        <div className="send-review-token-icon">{renderTokenIcon(reviewData.token)}</div>
                      </div>
                    </div>
                    <span className="send-review-subvalue">Remaining: {reviewData.remainingDisplay}</span>
                  </div>
                </div>

                {/* Risk */}
                <div className="send-review-list-item">
                  <span className="send-review-label">Risk</span>
                  <div className="send-review-value-group">
                    <div>
                      <div className="send-risk-level">{reviewData.riskLevel.charAt(0).toUpperCase() + reviewData.riskLevel.slice(1)}</div>
                      <ul className="send-risk-messages">
                        {reviewData.riskMessages.map((message, index) => (
                          <li key={index}>{message}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          
          <div className="pinned-actions pinned-actions--footer">
            <div className="pinned-actions-inner">
              <div className="send-review-actions">
                <ActionButton
                  label="Sign transaction"
                  icon={<SendIcon size={18} />}
                  variant="primary"
                  fullWidth
                  onClick={handleSign}
                  disabled={sending}
                />
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (stepToRender === 'password') {
      return(
        <form className="send-password" onSubmit={handlePasswordSubmit}>
          <div className="send-password-content">
            <header className="send-review-header">
              <h2 className="send-review-title">Confirm password</h2>
              <p className="send-review-subtitle">
                This extra step is required because "Password per transaction" is enabled in your wallet settings.
                To change this, click{' '}
                <Button
                  type="button"
                  className="send-settings-link"
                  onClick={onNavigateToSettings}
                  variant="surface"
                  size="compact"
                >
                  <Settings size={14} />
                  Settings
                </Button>
              </p>
            </header>
            <div className="send-password-input-wrapper">
              <h3 className="send-section-title">Password</h3>
              <Input
                type="password"
                className="send-input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              {errors.password ? (
                <span className="send-field-error" role="alert">
                  {errors.password}
                </span>
              ) : null}
            </div>
            <div className="pinned-actions pinned-actions--footer">
              <div className="pinned-actions-inner">
                <div className="send-password-actions">
                  <ActionButton
                    type="submit"
                    label={sending ? 'Unlocking…' : 'Unlock & sign'}
                    icon={sending ? <Loader2 size={18} className="animate-spin" /> : <LockKeyhole size={18} />}
                    variant="primary"
                    fullWidth
                    align="center"
                    disabled={!password.trim() || sending}
                  />
                </div>
              </div>
            </div>
          </div>
        </form>
      );
    }

    if (stepToRender === 'processing') {
      return(
        <div className="send-processing" role="status" aria-live="polite">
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
      );
    }

    if (stepToRender === 'result') {
      return(
        <div className="send-result" role="status" aria-live="polite">
          <div className="send-result-content">
            <div className="send-result-icon">
              <CheckCircle2 size={48} />
            </div>
            <h2 className="send-result-title">Transaction Complete</h2>
            <p className="send-result-description">{resultMessage}</p>
            <p className="send-result-hint">Closing shortly or tap anywhere to dismiss.</p>
          </div>
        </div>
      );
    }

    return null;
  };

  const stageClasses = ['send-flow-stage', 'sliding-stage'];
  if (isStepAnimating) stageClasses.push('send-flow-stage--animating', 'sliding-stage--animating');

  const getStepTitle = (step: SendStep) => {
    switch (step) {
      case 'form': return'Send Token';
      case 'review': return'Review Transaction';
      case 'password': return'Confirm Transaction';
      case 'processing': return'Processing';
      case 'result': return'Transaction Complete';
      default: return'Send Token';
    }
  };

  const getStepIcon = (step: SendStep) => {
    switch (step) {
      case 'form': return<SendIcon size={16} />;
      case 'review': return<Search size={16} />;
      case 'password': return<LockKeyhole size={16} />;
      case 'processing': return<Clock size={16} />;
      case 'result': return<CheckCircle2 size={16} />;
      default: return<SendIcon size={16} />;
    }
  };

  return(
    <div className="send-flow token-form-page" ref={containerRef}>
        <div className={`send-flow-navbar ${step === 'processing' ? 'send-flow-navbar--processing' : ''} ${step === 'result' ? 'send-flow-navbar--result' : ''}`}>
          <div className="send-flow-navbar-left">
            {step !== 'processing' && step !== 'result' ? (
              <BackButton onClick={handleBack} icon={<ArrowLeft size={14} />}>
                Back
              </BackButton>
            ) : null}
          </div>
          <div className="send-flow-navbar-center" />
          <div className="send-flow-navbar-right">
            <div className="send-flow-navbar-title">
              {getStepIcon(step)}
              <span>{getStepTitle(step)}</span>
            </div>
          </div>
        </div>
        <div className={stageClasses.join(' ')} data-direction={stepDirection}>
          <div className="send-flow-panel send-flow-panel--current sliding-panel sliding-panel--current">
            {renderStep(step)}
          </div>
          {isStepAnimating && previousStep ? (
            <div className="send-flow-panel send-flow-panel--previous sliding-panel sliding-panel--previous">
              {renderStep(previousStep)}
            </div>
          ) : null}
        </div>
        {/* Contact, Payout, and Token menus */}
        {isContactMenuOpen && (
          <div className="send-contacts-menu-backdrop" onClick={toggleContactMenu}>
            <div
              className="send-contacts-menu"
              role="dialog"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              ref={contactMenuRef}
            >
              <div className="send-contacts-menu-header">
                <h3 className="send-contacts-menu-title">Select Contact</h3>
                <Button type="button" className="send-contacts-menu-close" onClick={toggleContactMenu} aria-label="Close contact menu" variant="ghost" size="compact">
                  <ArrowLeft size={16} />
                </Button>
              </div>
              <div className="send-contacts-menu-content">
                {isLoadingContacts ? (
                  <div className="send-contacts-loading">Loading contacts...</div>
                ) : (
                  <ul className="send-contacts-menu-list">
                    {/* Add Contact Row */}
                    <li>
                      <Button
                        type="button"
                        className="send-contacts-menu-item send-contacts-menu-item--add"
                        onClick={() => onNavigateToAddContact()}
                        variant="surface"
                      >
                        <div className="send-contacts-menu-avatar" aria-hidden="true">
                          <Plus size={16} />
                        </div>
                        <div className="send-contacts-menu-info">
                          <span className="send-contacts-menu-name">Add a new contact</span>
                        </div>
                      </Button>
                    </li>
                    {/* Existing Contacts */}
                    {contacts.map((contact) => (
                      <li key={contact.address}>
                        <Button
                          type="button"
                          className="send-contacts-menu-item"
                          onClick={() => handleSelectContact(contact)}
                          variant="surface"
                        >
                          <div className="send-contacts-menu-avatar" aria-hidden="true">
                            <UserRoundPlus size={16} />
                            <div className="send-contacts-menu-avatar-indicator">
                              <img
                                src={getContactNetworkIconUrl(contact.network)}
                                alt=""
                                className="send-contacts-menu-avatar-indicator-image"
                              />
                            </div>
                          </div>
                          <div className="send-contacts-menu-info">
                            <span className="send-contacts-menu-name">{contact.name}</span>
                            <span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
                          </div>
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
        {isPayoutMenuOpen && (
          <div className="send-payout-menu-backdrop" onClick={togglePayoutMenu}>
            <div
              className="send-payout-menu"
              role="dialog"
              aria-labelledby="payout-menu-title"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              ref={payoutMenuRef}
            >
              <div className="send-payout-menu-header">
                <h3 id="payout-menu-title" className="send-payout-menu-title">Select Payout Method</h3>
                <Button
                  type="button"
                  className="send-payout-menu-close"
                  onClick={togglePayoutMenu}
                  aria-label="Close payout method menu"
                  variant="ghost"
                  size="compact"
                >
                  <ArrowLeft size={16} />
                </Button>
              </div>
              <div className="send-payout-menu-content">
                <div className="send-payout-search">
                  <Search size={16} className="send-payout-search-icon" />
                  <Input
                    type="text"
                    className="send-payout-search-input"
                    placeholder="Search network or bank transfers"
                    value={payoutSearch}
                    onChange={(event) => setPayoutSearch(event.target.value)}
                  />
                </div>
                <div className="send-payout-filter-row">
                  <button
                    type="button"
                    className={`send-payout-filter-chip${payoutFilter === 'all' ? ' send-payout-filter-chip--active' : ''}`}
                    onClick={() => setPayoutFilter('all')}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    className={`send-payout-filter-chip${payoutFilter === 'network' ? ' send-payout-filter-chip--active' : ''}`}
                    onClick={() => setPayoutFilter('network')}
                  >
                    Network
                  </button>
                  <button
                    type="button"
                    className={`send-payout-filter-chip${payoutFilter === 'bank' ? ' send-payout-filter-chip--active' : ''}`}
                    onClick={() => setPayoutFilter('bank')}
                  >
                    Bank
                  </button>
                </div>
                <div className="send-payout-section">
                  <div className="send-payout-section-label">Network</div>
                  <ul className="send-payout-list">
                    {filteredPayoutMethods
                      .filter((method) => method.group === 'network')
                      .map((method) => (
                        <li key={method.id}>
                          <button
                            type="button"
                            className="send-payout-item"
                            onClick={() => handleSelectPayoutMethod(method)}
                          >
                            <div className="send-payout-item-icon" aria-hidden="true">
                              {method.iconUrl ? (
                                <img src={method.iconUrl} alt="" className="send-payout-item-icon-image" />
                              ) : (
                                <Wallet size={20} />
                              )}
                            </div>
                            <div className="send-payout-item-text">
                              <span className="send-payout-item-title">{method.label}</span>
                              {method.subtitle ? (
                                <span className="send-payout-item-subtitle">{method.subtitle}</span>
                              ) : null}
                            </div>
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}
        {isTokenMenuOpen && (
          <div className="send-token-menu-backdrop" onClick={toggleTokenMenu}>
            <div
              className="send-token-menu"
              role="dialog"
              aria-labelledby="token-menu-title"
              aria-modal="true"
              onClick={(e) => e.stopPropagation()}
              ref={tokenMenuRef}
            >
              <div className="send-token-menu-header">
                <h3 id="token-menu-title" className="send-token-menu-title">Select Token</h3>
                <Button
                  type="button"
                  className="send-token-menu-close"
                  onClick={toggleTokenMenu}
                  aria-label="Close token menu"
                  variant="ghost"
                  size="compact"
                >
                  <ArrowLeft size={16} />
                </Button>
              </div>
              <div className="send-token-menu-content">
                <div className="send-token-menu-list">
                  <ul role="listbox" aria-label="Available tokens">
                    {combinedTokens.map((token) => (
                      <li
                        key={token.token}
                        role="option"
                        tabIndex={0}
                        onClick={() => handleSelectToken(token)}
                        className="token-card token-card--clickable"
                      >
                        <div className="token-card-icon">{renderTokenIcon(token)}</div>
                        <div className="token-card-meta">
                          <span className="token-card-name">{token.name || 'Unknown token'}</span>
                          {token.ticker ? <span className="token-card-symbol">{token.ticker}</span> : null}
                        </div>
                        <div className="token-card-amount">
                          <span className="token-card-amount-value">
                            {formatTokenAmountWithCommas(token.amount ?? 0n, token.decimalPlaces, token.fieldType)}
                          </span>
                          {token.ticker ? (
                            <span className="token-card-amount-ticker">{token.ticker}</span>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

export default SendFlow;
