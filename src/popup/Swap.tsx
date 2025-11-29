import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowUpDown, CheckCircle2, ChevronDown, Clock, LockKeyhole, Search, Settings, UserRoundPlus, Plus } from 'lucide-react';
import { FX, lib as AnchorLib } from '@keetanetwork/anchor';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { Button, Input, SwapCard, BackButton } from '~/components/ui';
import ActionButton from './components/ActionButton';
import { secureLogger } from '~/lib/secure-logger';
import { getResolvers, type ResolverRecord } from '~/lib/resolvers';
import {
  formatTokenAmount,
  formatTokenAmountWithCommas,
  createFallbackTokenIcon,
  getBaseTokenIcon,
  getTokenIconDataUrl,
  getTokenIconFromMetadata,
  parseDecimalStringToBigInt,
} from '~/lib/keeta-amount-utils';
import type { TokenRow } from '~/types/token';
import { useFocusTrap } from '~/lib/use-focus-trap';
import { useUserClient } from '~/lib/use-user-client';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';
import { useSlidingPanels, SLIDING_PANEL_TRANSITION_DURATION } from './hooks/useSlidingPanels';
import { getWalletSettings } from '~/lib/settings';
import { useKeeta } from '~/lib/keeta-provider';

const PROCESSING_AVATAR_URL = new URL('../../icons/animated2.mp4', import.meta.url).href;

const sanitizeAmount = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) {
    return '';
  }

  const normalized = trimmed.replace(/,/g, '.').replace(/[^0-9.]/g, '');
  if (!normalized) {
    return '';
  }

  const [whole, ...rest] = normalized.split('.');
  const combinedFractional = rest.join('');
  const safeWhole = (whole || '0').replace(/^0+(?=\d)/, '') || '0';
  if (combinedFractional.length === 0) {
    return safeWhole;
  }

  const safeFractional = combinedFractional.slice(0, 9);
  return `${safeWhole}.${safeFractional}`.replace(/\.$/, '');
};

const shortAddress = (value: string): string =>
  value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value;

const _formatTokenLabel = (token: TokenRow): string => {
  if (token.ticker && token.name) {
    return `${token.ticker} · ${token.name}`;
  }
  if (token.ticker) {
    return token.ticker;
  }
  if (token.name) {
    return token.name;
  }
  return token.token.length > 16 ? `${token.token.slice(0, 10)}…${token.token.slice(-4)}` : token.token;
};

const createAmountSchema = (decimals: number) =>
  z
    .string()
    .min(1)
    .regex(/^\d+(?:\.\d+)?$/, 'Enter a valid amount.')
    .superRefine((value, ctx) => {
      const trimmed = value.trim();
      if (!trimmed) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Amount is required.' });
        return;
      }
      const parts = trimmed.split('.', 2);
      const fractionalPart = parts[1] ?? '';
      if (decimals >= 0) {
        const overflow = fractionalPart.slice(decimals);
        const hasPrecisionOverflow = overflow.replace(/0+$/u, '').length > 0;
        if (hasPrecisionOverflow) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Input exceeds token precision.' });
        }
      }
    });

const SwapExecutionSchema = z.object({
  fromTokenAddress: z.string().min(1),
  toTokenAddress: z.string().min(1),
  amount: z.string().min(1),
});

type SwapExecutionInput = z.infer<typeof SwapExecutionSchema>;

type SwapStep = 'form' | 'review' | 'password' | 'processing' | 'result';

type SwapReviewData = {
  fromToken: TokenRow;
  toToken: TokenRow;
  sendAmount: bigint;
  sendDisplay: string;
  receiveDisplay: string | null;
};

type SwapProps = {
  onBack: () => void;
  tokens: TokenRow[];
  baseTokenAddress?: string;
  onNavigateToAddResolver?: () => void;
  onNavigateToSettings?: () => void;
};

/**
 * Create an FX.Client with an optional custom resolver.
 * If resolverAddress is provided, the FX client will use a Resolver rooted at that address.
 * This is required for FX to discover tradeable pairs from the resolver's metadata.
 */
function createFxClient(
  client: ReturnType<typeof KeetaNet.UserClient.fromNetwork>,
  resolverAddress?: string,
): InstanceType<typeof FX.Client> {
  if (resolverAddress && resolverAddress.trim()) {
    try {
      const resolverRootAccount = KeetaNet.lib.Account.fromPublicKeyString(resolverAddress.trim());
      const customResolver = new AnchorLib.Resolver({
        client: client,
        root: resolverRootAccount,
        trustedCAs: [],
      });
      return new FX.Client(client, { resolver: customResolver });
    } catch (error) {
      secureLogger.warn('Swap: failed to create custom resolver, falling back to default', error);
    }
  }
  return new FX.Client(client);
}

export default function Swap({
  onBack,
  tokens,
  baseTokenAddress,
  onNavigateToAddResolver,
  onNavigateToSettings,
}: SwapProps) {
  const { client, accountAddress } = useUserClient();
  const { unlockSession, getTokenMetadata } = useKeeta((state) => ({
    unlockSession: state.unlockSession,
    getTokenMetadata: state.getTokenMetadata,
  }));
  const [fromToken, setFromToken] = useState<string>('');
  const [toToken, setToToken] = useState<string>('');
  const [amount, setAmount] = useState('');

  // Resolver state
  const [resolverAddress, setResolverAddress] = useState('');
  const [isResolverMenuOpen, setResolverMenuOpen] = useState(false);
  const resolverMenuRef = useRef<HTMLDivElement | null>(null);
  const [resolvers, setResolvers] = useState<ResolverRecord[]>([]);
  const [activeResolver, setActiveResolver] = useState<ResolverRecord | null>(null);

  // Token selector modal state
  const [isTokenMenuOpen, setTokenMenuOpen] = useState(false);
  const [activeTokenSelector, setActiveTokenSelector] = useState<'from' | 'to' | null>(null);
  const tokenMenuRef = useRef<HTMLDivElement | null>(null);
  const [swapError, setSwapError] = useState<string | null>(null);
  const [swapResultMessage, setSwapResultMessage] = useState<string | null>(null);
  const [estimatedReceive, setEstimatedReceive] = useState<string | null>(null);
  const [tradeableToTokens, setTradeableToTokens] = useState<string[]>([]);
  const [allTradeableToTokens, setAllTradeableToTokens] = useState<string[]>([]);
  const [externalFxTokens, setExternalFxTokens] = useState<TokenRow[]>([]);
  const [receiveAmountPreview, setReceiveAmountPreview] = useState('0');
  const [isReceivePreviewLoading, setIsReceivePreviewLoading] = useState(false);
  const [isTokensLoading, setIsTokensLoading] = useState(false);
  const [previewRateText, setPreviewRateText] = useState<string | null>(null);
  const [previewCostText, setPreviewCostText] = useState<string | null>(null);
  const [reviewData, setReviewData] = useState<SwapReviewData | null>(null);
  const [password, setPassword] = useState('');
  const [sending, setSending] = useState(false);
  const [requirePasswordPerTransaction, setRequirePasswordPerTransaction] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [processingVideoError, setProcessingVideoError] = useState(false);
  const handleCloseRef = useRef<() => void>(() => {});

  const {
    active: step,
    previous: previousStep,
    direction: stepDirection,
    animating: isStepAnimating,
    goTo: goToStepInternal,
  } = useSlidingPanels<SwapStep>({
    initial: 'form',
    order: ['form', 'review', 'password', 'processing', 'result'],
    duration: SLIDING_PANEL_TRANSITION_DURATION,
  });

  const goToStep = useCallback((next: SwapStep) => goToStepInternal(next), [goToStepInternal]);

  const handleClose = useCallback(() => {
    onBack();
  }, [onBack]);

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

    return () => {
      window.clearTimeout(timeoutId);
      container?.removeEventListener('click', dismiss);
    };
  }, [step]);

  useFocusTrap(tokenMenuRef, isTokenMenuOpen, 'swap.token-menu');
  useFocusTrap(resolverMenuRef, isResolverMenuOpen, 'swap.resolver-menu');

  useEffect(() => {
    let cancelled = false;

    const loadResolvers = async () => {
      try {
        const list = await getResolvers();
        if (!cancelled) {
          setResolvers(list);
        }
      } catch (error) {
        secureLogger.warn('Swap: failed to load resolvers', error);
        if (!cancelled) {
          setResolvers([]);
        }
      }
    };

    void loadResolvers();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const trimmed = resolverAddress.trim();
    if (!trimmed) {
      setActiveResolver(null);
      return;
    }

    const match = resolvers.find((resolver) => resolver.address === trimmed);
    if (match) {
      setActiveResolver(match);
    } else {
      setActiveResolver(null);
    }
  }, [resolverAddress, resolvers]);

  useEffect(() => {
    let mounted = true;
    const loadSettings = async () => {
      try {
        const settings = await getWalletSettings();
        if (mounted) {
          setRequirePasswordPerTransaction(settings.requirePasswordPerTransaction);
        }
      } catch (error) {
        secureLogger.warn('Swap: failed to load wallet settings', error);
      }
    };

    void loadSettings();

    return () => {
      mounted = false;
    };
  }, []);

  const sortedTokens = useMemo(() => {
    return [...tokens].sort((a, b) => {
      const tickerA = a.ticker ?? '';
      const tickerB = b.ticker ?? '';
      if (tickerA && tickerB) {
        const byTicker = tickerA.localeCompare(tickerB);
        if (byTicker !== 0) {
          return byTicker;
        }
      }
      const nameA = a.name ?? '';
      const nameB = b.name ?? '';
      return nameA.localeCompare(nameB);
    });
  }, [tokens]);

  useEffect(() => {
    if (sortedTokens.length === 0) {
      return;
    }

    setFromToken((previous) => {
      if (previous) {
        return previous;
      }
      const preferred = baseTokenAddress
        ? sortedTokens.find((token) => token.token === baseTokenAddress)
        : undefined;
      return (preferred ?? sortedTokens[0]).token;
    });

    setToToken((previous) => {
      if (previous) {
        return previous;
      }
      const fallback = sortedTokens.find((token) => {
        if (baseTokenAddress && token.token === baseTokenAddress) {
          return false;
        }
        return true;
      });
      if (fallback) {
        return fallback.token;
      }
      return sortedTokens[0].token;
    });
  }, [baseTokenAddress, sortedTokens]);

  const handleAmountChange: React.ChangeEventHandler<HTMLInputElement> = (event) => {
    const sanitized = sanitizeAmount(event.target.value);
    setAmount(sanitized);
  };

  const fromTokenRow = useMemo(
    () => sortedTokens.find((token) => token.token === fromToken) ?? null,
    [sortedTokens, fromToken],
  );

  const filteredToTokens = useMemo(() => {
    if (allTradeableToTokens.length === 0) {
      return [] as TokenRow[];
    }
    const allowed = new Set(allTradeableToTokens);
    // Include owned tokens that are FX-tradeable
    const ownedTradeableTokens = sortedTokens.filter((token) => allowed.has(token.token));
    // Also include external FX tokens (tokens user doesn't own but can receive)
    const combined = [...ownedTradeableTokens, ...externalFxTokens];
    // Dedupe by token address (prefer owned tokens if duplicates)
    const seen = new Set<string>();
    return combined.filter((token) => {
      if (seen.has(token.token)) return false;
      seen.add(token.token);
      return true;
    });
  }, [sortedTokens, allTradeableToTokens, externalFxTokens]);

  const toTokenRow = useMemo(
    () => filteredToTokens.find((token) => token.token === toToken) ?? null,
    [filteredToTokens, toToken],
  );

  const fromTokenOptions = useMemo(
    () => sortedTokens.filter((token) => (token.amount ?? 0n) > 0n),
    [sortedTokens],
  );

  const fromBalanceDisplay = useMemo(() => {
    if (!fromTokenRow) {
      return '0';
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    return formatTokenAmountWithCommas(fromTokenRow.amount, decimals, fieldType);
  }, [fromTokenRow]);

  const toBalanceDisplay = useMemo(() => {
    if (!toTokenRow) {
      return '0';
    }
    const decimals = toTokenRow.decimals ?? 0;
    const fieldType = toTokenRow.fieldType ?? 'decimals';
    return formatTokenAmountWithCommas(toTokenRow.amount, decimals, fieldType);
  }, [toTokenRow]);

  const handleUseHalf = () => {
    if (!fromTokenRow) {
      return;
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    const halfAmount = fromTokenRow.amount / 2n;
    const display = formatTokenAmount(halfAmount, decimals, fieldType);
    setAmount(display);
  };

  const handleUseMax = () => {
    if (!fromTokenRow) {
      return;
    }
    const decimals = fromTokenRow.decimals ?? 0;
    const fieldType = fromTokenRow.fieldType ?? 'decimals';
    const display = formatTokenAmount(fromTokenRow.amount, decimals, fieldType);
    setAmount(display);
  };

  const handleSwapDirection = () => {
    if (!fromToken && !toToken) {
      return;
    }
    setFromToken(toToken);
    setToToken(fromToken);
  };

  const hasValidForm = useMemo(() => {
    if (!fromToken || !toToken || fromToken === toToken) {
      return false;
    }
    const trimmed = amount.trim();
    if (!trimmed) {
      return false;
    }
    const value = Number(trimmed);
    if (!Number.isFinite(value) || value <= 0) {
      return false;
    }

    if (!tradeableToTokens.length) {
      return false;
    }

    return tradeableToTokens.includes(toToken);
  }, [amount, fromToken, toToken, tradeableToTokens]);
  const formId = 'swap-form';

  useEffect(() => {
    let cancelled = false;

    const refreshTradeableToTokens = async () => {
      if (!client || !fromTokenRow) {
        setTradeableToTokens([]);
        return;
      }

      try {
        const fxClient = createFxClient(client, resolverAddress);
        const result = await fxClient.listPossibleConversions({ from: fromTokenRow.token });
        if (cancelled) {
          return;
        }

        if (!result || !Array.isArray(result.conversions) || result.conversions.length === 0) {
          setTradeableToTokens([]);
          return;
        }

        setTradeableToTokens(result.conversions);
      } catch (error) {
        secureLogger.warn('Swap: failed to load FX tradeable pairs', error);
        if (!cancelled) {
          setTradeableToTokens([]);
        }
      }
    };

    void refreshTradeableToTokens();

    return () => {
      cancelled = true;
    };
  }, [client, fromTokenRow, resolverAddress]);

  useEffect(() => {
    let cancelled = false;

    const refreshAllTradeableToTokens = async () => {
      if (!client || !fromTokenOptions.length) {
        setAllTradeableToTokens([]);
        setIsTokensLoading(false);
        return;
      }

      setIsTokensLoading(true);

      let fxClientInstance: InstanceType<typeof FX.Client>;
      try {
        fxClientInstance = createFxClient(client, resolverAddress);
      } catch (error) {
        secureLogger.warn('Swap: failed to initialize FX client for global tradeable pairs', error);
        setAllTradeableToTokens([]);
        setIsTokensLoading(false);
        return;
      }

      const union = new Set<string>();

      for (const token of fromTokenOptions) {
        try {
          const result = await fxClientInstance.listPossibleConversions({ from: token.token });
          if (cancelled) {
            return;
          }

          if (!result || !Array.isArray(result.conversions) || result.conversions.length === 0) {
            continue;
          }

          for (const entry of result.conversions) {
            union.add(entry);
          }
        } catch (error) {
          secureLogger.warn('Swap: failed to load FX tradeable pairs for token', {
            token: token.token,
            error,
          });
        }
      }

      if (!cancelled) {
        setAllTradeableToTokens(Array.from(union));
        setIsTokensLoading(false);
      }
    };

    void refreshAllTradeableToTokens();

    return () => {
      cancelled = true;
    };
  }, [client, fromTokenOptions, resolverAddress]);

  // Fetch metadata for FX tokens that aren't in the user's wallet
  useEffect(() => {
    let cancelled = false;

    const fetchExternalTokenMetadata = async () => {
      if (!allTradeableToTokens.length || !getTokenMetadata) {
        setExternalFxTokens([]);
        return;
      }

      // Find tokens from FX that aren't in sortedTokens
      const ownedTokenAddresses = new Set(sortedTokens.map((t) => t.token));
      const externalAddresses = allTradeableToTokens.filter((addr) => !ownedTokenAddresses.has(addr));

      if (externalAddresses.length === 0) {
        setExternalFxTokens([]);
        return;
      }

      const externalTokens: TokenRow[] = [];

      for (const address of externalAddresses) {
        if (cancelled) return;

        try {
          const metadata = await getTokenMetadata(address);
          if (cancelled) return;

          externalTokens.push({
            token: address,
            name: metadata?.name || '',
            ticker: metadata?.ticker || '',
            amount: 0n,
            decimals: metadata?.decimals ?? 0,
            fieldType: metadata?.fieldType ?? 'decimals',
            metadata: metadata?.fullMetadata,
          });
        } catch (error) {
          secureLogger.warn('Swap: failed to fetch external token metadata', { address, error });
          // Add with minimal info
          externalTokens.push({
            token: address,
            name: '',
            ticker: '',
            amount: 0n,
            decimals: 0,
            fieldType: 'decimals',
          });
        }
      }

      if (!cancelled) {
        setExternalFxTokens(externalTokens);
      }
    };

    void fetchExternalTokenMetadata();

    return () => {
      cancelled = true;
    };
  }, [allTradeableToTokens, sortedTokens, getTokenMetadata]);

  useEffect(() => {
    if (!filteredToTokens.length) {
      return;
    }

    setToToken((previous) => {
      const hasPrevious = previous && filteredToTokens.some((token) => token.token === previous);
      if (hasPrevious && previous !== fromToken) {
        return previous;
      }

      const fallback =
        filteredToTokens.find((token) => token.token !== fromToken) ?? filteredToTokens[0];
      return fallback.token;
    });
  }, [filteredToTokens, fromToken]);

  useEffect(() => {
    if (!fromTokenOptions.length) {
      return;
    }

    setFromToken((previous) => {
      const hasPrevious = previous && fromTokenOptions.some((token) => token.token === previous);
      if (hasPrevious) {
        return previous;
      }

      return fromTokenOptions[0].token;
    });
  }, [fromTokenOptions]);

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      setReceiveAmountPreview('0');
      setIsReceivePreviewLoading(false);

      if (!client || !fromTokenRow || !toTokenRow) {
        return;
      }

      const trimmed = amount.trim();
      if (!trimmed) {
        return;
      }

      const executionCandidate: SwapExecutionInput = {
        fromTokenAddress: fromTokenRow.token,
        toTokenAddress: toTokenRow.token,
        amount: trimmed,
      };

      const baseValidation = SwapExecutionSchema.safeParse(executionCandidate);
      if (!baseValidation.success) {
        setIsReceivePreviewLoading(false);
        return;
      }

      const decimals = fromTokenRow.decimals ?? 0;
      const amountSchema = createAmountSchema(decimals);
      const amountResult = amountSchema.safeParse(baseValidation.data.amount);
      if (!amountResult.success) {
        setIsReceivePreviewLoading(false);
        return;
      }

      const amountValue = amountResult.data;
      const fieldType = fromTokenRow.fieldType ?? 'decimals';
      let parsedAmount: bigint;
      try {
        parsedAmount = parseDecimalStringToBigInt(amountValue, decimals, fieldType);
      } catch {
        setIsReceivePreviewLoading(false);
        return;
      }

      if (parsedAmount <= 0n) {
        setIsReceivePreviewLoading(false);
        return;
      }

      let fxClientInstance: InstanceType<typeof FX.Client>;
      try {
        fxClientInstance = createFxClient(client, resolverAddress);
      } catch {
        setIsReceivePreviewLoading(false);
        return;
      }

      const conversionRequest = {
        from: fromTokenRow.token,
        to: toTokenRow.token,
        amount: parsedAmount,
        affinity: 'from' as const,
      };

      try {
        setIsReceivePreviewLoading(true);
        const estimates = await fxClientInstance.getEstimates(conversionRequest);
        if (cancelled || !estimates || estimates.length === 0) {
          if (!cancelled) {
            setIsReceivePreviewLoading(false);
            setPreviewRateText(null);
            setPreviewCostText(null);
          }
          return;
        }

        const estimateWithProvider = estimates[0];
        const estimate = estimateWithProvider.estimate;

        const toDecimals = toTokenRow.decimals ?? 0;
        const toFieldType = toTokenRow.fieldType ?? 'decimals';
        const receiveDisplay = formatTokenAmount(estimate.convertedAmount, toDecimals, toFieldType);

        // Calculate rate: "1 FROM = X TO"
        const fromDecimals = fromTokenRow.decimals ?? 0;
        const fromFieldType = fromTokenRow.fieldType ?? 'decimals';
        const oneUnit = 10n ** BigInt(fromDecimals);
        let rateText: string | null = null;
        if (parsedAmount > 0n && estimate.convertedAmount > 0n) {
          // Calculate: (convertedAmount / parsedAmount) * oneUnit
          const rateReceive = (estimate.convertedAmount * oneUnit) / parsedAmount;
          const rateReceiveDisplay = formatTokenAmount(rateReceive, toDecimals, toFieldType);
          const fromTicker = fromTokenRow.ticker ?? 'Token';
          const toTicker = toTokenRow.ticker ?? 'Token';
          rateText = `1 ${fromTicker} = ${rateReceiveDisplay} ${toTicker}`;
        }

        // Calculate cost: "MIN ~ MAX COST_TOKEN"
        let costText: string | null = null;
        if (estimate.expectedCost) {
          const costMin = estimate.expectedCost.min ?? 0n;
          const costMax = estimate.expectedCost.max ?? 0n;
          // Cost is typically in base token (KTA)
          const costDecimals = fromDecimals; // Assume cost token is same as from token for now
          const costFieldType = fromFieldType;
          const costMinDisplay = formatTokenAmount(costMin, costDecimals, costFieldType);
          const costMaxDisplay = formatTokenAmount(costMax, costDecimals, costFieldType);
          const costTicker = fromTokenRow.ticker ?? 'Token';
          if (costMin === costMax) {
            costText = `${costMinDisplay} ${costTicker}`;
          } else {
            costText = `${costMinDisplay} ~ ${costMaxDisplay} ${costTicker}`;
          }
        }

        if (!cancelled) {
          setReceiveAmountPreview(receiveDisplay);
          setPreviewRateText(rateText);
          setPreviewCostText(costText);
          setIsReceivePreviewLoading(false);
        }
      } catch (error) {
        secureLogger.warn('Swap: failed to refresh preview estimate', error);
        if (!cancelled) {
          setIsReceivePreviewLoading(false);
          setPreviewRateText(null);
          setPreviewCostText(null);
        }
      }
    };

    const timerId = window.setTimeout(() => {
      void run();
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [client, fromTokenRow, toTokenRow, amount, resolverAddress]);

  const validateAndPrepareReview = useCallback(
    (): {
      parsedAmount: bigint | null;
      from: TokenRow | null;
      to: TokenRow | null;
      error?: string;
    } => {
      if (!client) {
        return { parsedAmount: null, from: null, to: null, error: 'Wallet is not connected.' };
      }

      if (!fromTokenRow || !toTokenRow) {
        return { parsedAmount: null, from: null, to: null, error: 'Select tokens to swap.' };
      }

      const executionCandidate: SwapExecutionInput = {
        fromTokenAddress: fromTokenRow.token,
        toTokenAddress: toTokenRow.token,
        amount: amount.trim(),
      };

      const baseValidation = SwapExecutionSchema.safeParse(executionCandidate);
      if (!baseValidation.success) {
        const issue = baseValidation.error.issues[0];
        return {
          parsedAmount: null,
          from: null,
          to: null,
          error: issue?.message ?? 'Invalid swap details.',
        };
      }

      const decimals = fromTokenRow.decimals ?? 0;
      const amountSchema = createAmountSchema(decimals);
      const amountResult = amountSchema.safeParse(baseValidation.data.amount);
      if (!amountResult.success) {
        const issue = amountResult.error.issues[0];
        return {
          parsedAmount: null,
          from: null,
          to: null,
          error: issue?.message ?? 'Enter a valid amount.',
        };
      }

      const amountValue = amountResult.data;
      const fieldType = fromTokenRow.fieldType ?? 'decimals';
      let parsedAmount: bigint;
      try {
        parsedAmount = parseDecimalStringToBigInt(amountValue, decimals, fieldType);
      } catch (error) {
        secureLogger.warn('Swap: amount parsing error during review preparation', error);
        return {
          parsedAmount: null,
          from: null,
          to: null,
          error: 'Unable to interpret the amount provided.',
        };
      }

      if (parsedAmount <= 0n) {
        return {
          parsedAmount: null,
          from: null,
          to: null,
          error: 'Amount must be greater than zero.',
        };
      }

      return { parsedAmount, from: fromTokenRow, to: toTokenRow };
    },
    [amount, client, fromTokenRow, toTokenRow],
  );

  const handleReviewSubmit: React.FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    if (!hasValidForm) {
      return;
    }

    const { parsedAmount, from, to, error } = validateAndPrepareReview();
    if (!parsedAmount || !from || !to || error) {
      setSwapError(error ?? 'Invalid swap details.');
      return;
    }

    setSwapError(null);
    setSwapResultMessage(null);

    try {
      const fromDecimals = from.decimals ?? 0;
      const fromFieldType = from.fieldType ?? 'decimals';
      const sendDisplay = formatTokenAmountWithCommas(parsedAmount, fromDecimals, fromFieldType);
      const receiveDisplay =
        estimatedReceive ??
        (receiveAmountPreview && to.ticker
          ? `${receiveAmountPreview} ${to.ticker}`.trim()
          : null);

      const review: SwapReviewData = {
        fromToken: from,
        toToken: to,
        sendAmount: parsedAmount,
        sendDisplay,
        receiveDisplay,
      };

      setReviewData(review);
      goToStep('review');
    } catch (error) {
      secureLogger.warn('Swap: failed to prepare review data', error);
      setSwapError('Failed to prepare swap review. Please try again.');
    }
  };

  const submitSwap = useCallback(async () => {
    if (!client) {
      setSwapError('Wallet is not connected.');
      return;
    }

    if (!reviewData) {
      setSwapError('Swap details are missing. Please go back and review the form.');
      return;
    }

    setSwapError(null);
    setSwapResultMessage(null);
    setEstimatedReceive(null);

    let fxClient: InstanceType<typeof FX.Client>;
    try {
      fxClient = createFxClient(client, resolverAddress);
    } catch (error) {
      secureLogger.error('Swap: failed to initialize FX client', error);
      setSwapError('Swap service is not available at the moment.');
      return;
    }

    const from = reviewData.fromToken;
    const to = reviewData.toToken;
    const parsedAmount = reviewData.sendAmount;

    const conversionRequest = {
      from: from.token,
      to: to.token,
      amount: parsedAmount,
      affinity: 'from' as const,
    };

    try {
      const estimates = await fxClient.getEstimates(conversionRequest);
      if (!estimates || estimates.length === 0) {
        setSwapError('No swap providers available for this token pair.');
        return;
      }

      const estimateWithProvider = estimates[0];
      const estimate = estimateWithProvider.estimate;

      try {
        const toDecimals = to.decimals ?? 0;
        const toFieldType = to.fieldType ?? 'decimals';
        const receiveDisplay = formatTokenAmountWithCommas(
          estimate.convertedAmount,
          toDecimals,
          toFieldType,
        );
        const receiveTicker = to.ticker ?? 'Token';
        setEstimatedReceive(`${receiveDisplay} ${receiveTicker}`.trim());
      } catch (formatError) {
        secureLogger.warn('Swap: failed to format estimate for display', formatError);
      }

      const quoteWithProvider = await estimateWithProvider.getQuote();
      const exchangeWithProvider = await quoteWithProvider.createExchange();

      const maxAttempts = 3;
      const baseDelayMs = 5000;
      let statusOk = false;
      let lastError: unknown;

      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        try {
          await exchangeWithProvider.getExchangeStatus();
          statusOk = true;
          break;
        } catch (error) {
          lastError = error;
          if (attempt < maxAttempts - 1) {
            const delayMs = baseDelayMs * (attempt + 1);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
      }

      if (!statusOk) {
        secureLogger.warn('Swap: FX exchange status polling failed', lastError);
        setSwapError(
          'Swap submitted but status could not be confirmed. Please check your activity later.',
        );
        return;
      }

      setSwapResultMessage('Swap completed successfully.');

      const statusTimestamp = Date.now();

      try {
        await sendRuntimeMessage({
          type: 'TRANSACTION_SUBMITTED',
          transactionHash: null,
          timestamp: statusTimestamp,
        });

        try {
          const fromDecimals = from.decimals ?? 0;
          const fromFieldType = from.fieldType ?? 'decimals';
          const sendDisplay = formatTokenAmountWithCommas(
            parsedAmount,
            fromDecimals,
            fromFieldType,
          );

          const toDecimals = to.decimals ?? 0;
          const toFieldType = to.fieldType ?? 'decimals';
          const receiveDisplay = formatTokenAmountWithCommas(
            estimate.convertedAmount,
            toDecimals,
            toFieldType,
          );

          const sendTickerSafe =
            typeof from.ticker === 'string' && from.ticker.trim().length > 0
              ? from.ticker.trim()
              : undefined;

          const receiveTickerSafe =
            typeof to.ticker === 'string' && to.ticker.trim().length > 0
              ? to.ticker.trim()
              : undefined;

          await sendRuntimeMessage({
            type: 'ANCHOR_FX_SWAP_STATUS',
            exchangeId: exchangeWithProvider.exchange.exchangeID,
            status: 'completed',
            fromToken: from.token,
            toToken: to.token,
            sendAmount: sendDisplay,
            sendTicker: sendTickerSafe,
            receiveAmount: receiveDisplay,
            receiveTicker: receiveTickerSafe,
            updatedAt: statusTimestamp,
          });
        } catch (fxError) {
          secureLogger.warn('Swap: failed to record FX swap status', fxError);
        }
      } catch (error) {
        secureLogger.warn('Swap: failed to notify transaction submission', error);
      }
    } catch (error) {
      secureLogger.error('Swap: failed to execute swap', error);
      setSwapError('Failed to submit swap. Please try again.');
    }
  }, [client, reviewData, resolverAddress]);

  const handleSign = async () => {
    if (!reviewData) {
      return;
    }

    if (requirePasswordPerTransaction) {
      goToStep('password');
      return;
    }

    setSending(true);
    goToStep('processing');

    try {
      await submitSwap();
      goToStep('result');
    } finally {
      setSending(false);
    }
  };

  const handlePasswordSubmit: React.FormEventHandler<HTMLFormElement> = async (event) => {
    event.preventDefault();
    if (!password.trim()) {
      setSwapError('Password is required.');
      return;
    }

    setSwapError(null);
    setSending(true);

    try {
      const result = await unlockSession(password.trim());
      if (!result.success) {
        setSwapError(result.error || 'Unable to unlock wallet.');
        setSending(false);
        return;
      }

      goToStep('processing');
      await submitSwap();
      goToStep('result');
    } catch (error) {
      secureLogger.error('Swap: failed to unlock session', error);
      setSwapError('Unable to unlock session. Try again.');
      setSending(false);
    } finally {
      setPassword('');
    }
  };

  const renderTokenIcon = (token: TokenRow) => {
    const tokenIcon = token.metadata ? getTokenIconFromMetadata(token.metadata) : null;
    const icon = tokenIcon || (token.ticker === 'KTA' ? getBaseTokenIcon() : null);
    const fallbackIcon = !icon ? createFallbackTokenIcon(token.ticker || 'T') : null;
    const src = icon ? getTokenIconDataUrl(icon) : fallbackIcon ? getTokenIconDataUrl(fallbackIcon) : null;
    const fallbackLabel = token.ticker?.slice(0, 2).toUpperCase() || 'T';

    if (src) {
      return <img src={src} alt={`${token.ticker || 'Token'} icon`} className="swap-token-icon-img" style={{ width: '100%', height: '100%', borderRadius: '50%' }} />;
    }

    return (
      <div className="token-fallback-icon" aria-hidden="true">
        {fallbackLabel}
      </div>
    );
  };

  const openTokenMenu = (selector: 'from' | 'to') => {
    setActiveTokenSelector(selector);
    setTokenMenuOpen(true);
  };

  const closeTokenMenu = () => {
    setTokenMenuOpen(false);
    setActiveTokenSelector(null);
  };

  const handleSelectToken = (token: TokenRow) => {
    if (activeTokenSelector === 'from') {
      setFromToken(token.token);
      // If same token selected for both, swap them or clear the other?
      // Let's just allow it for now, validation handles the error "fromToken === toToken"
      if (token.token === toToken) {
        // Optional: Auto-switch or clear to avoid error state
      }
    } else if (activeTokenSelector === 'to') {
      setToToken(token.token);
    }
    closeTokenMenu();
  };

  const toggleResolverMenu = () => {
    setResolverMenuOpen(!isResolverMenuOpen);
  };

  const handleNavigateToAddResolver = () => {
    secureLogger.debug('Navigate to add resolver');
    setResolverMenuOpen(false);
    if (onNavigateToAddResolver) {
      onNavigateToAddResolver();
    }
  };

  const handleSelectResolver = (resolver: ResolverRecord) => {
    setResolverAddress(resolver.address);
    setActiveResolver(resolver);
    setResolverMenuOpen(false);
  };

  const handleSelectDefaultResolver = () => {
    setResolverAddress('');
    setActiveResolver(null);
    setResolverMenuOpen(false);
  };

  // Display name for the current resolver
  const currentResolverDisplay = activeResolver?.name || (resolverAddress ? 'Custom Resolver' : 'Keeta Default');

  const stageClasses = ['send-flow-stage', 'sliding-stage'];
  if (isStepAnimating) stageClasses.push('send-flow-stage--animating', 'sliding-stage--animating');

  const getStepTitle = (value: SwapStep) => {
    switch (value) {
      case 'form':
        return 'Swap tokens';
      case 'review':
        return 'Review Swap';
      case 'password':
        return 'Confirm Swap';
      case 'processing':
        return 'Processing';
      case 'result':
        return 'Swap Complete';
      default:
        return 'Swap tokens';
    }
  };

  const getStepIcon = (value: SwapStep) => {
    switch (value) {
      case 'form':
        return <ArrowUpDown size={16} />;
      case 'review':
        return <Search size={16} />;
      case 'password':
        return <LockKeyhole size={16} />;
      case 'processing':
        return <Clock size={16} />;
      case 'result':
        return <CheckCircle2 size={16} />;
      default:
        return <ArrowUpDown size={16} />;
    }
  };

  const handleBack = () => {
    if (step === 'review') {
      goToStep('form');
    } else if (step === 'password') {
      goToStep('review');
    } else {
      onBack();
    }
  };

  const renderStep = (stepToRender: SwapStep) => {
    if (stepToRender === 'form') {
      return (
        <div className="token-form-layout" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
          <div className="unified-page-header token-form-header">
            <h1>Swap tokens</h1>
            <p>Exchange one token for another.</p>
          </div>

          <div className="token-form-body" style={{ flex: 1, overflowY: 'auto', paddingBottom: '80px' }}>
            <form id={formId} className="token-form" onSubmit={handleReviewSubmit}>
              {/* Resolver Section - First Step */}
              <div className="token-field-section" style={{ marginBottom: '16px' }}>
                <div className="send-section-header">
                  <h3 className="send-section-title">Resolver</h3>
                  <Button
                    type="button"
                    className="send-contacts-button"
                    onClick={toggleResolverMenu}
                    variant="surface"
                    size="compact"
                  >
                    <UserRoundPlus size={16} />
                    <span>Resolvers</span>
                    <ChevronDown size={14} />
                  </Button>
                </div>
                <div className="send-input-wrapper">
                  <Input
                    type="text"
                    className="send-input"
                    placeholder="Enter resolver address"
                    value={resolverAddress}
                    onChange={(e) => setResolverAddress(e.target.value)}
                  />
                </div>
              </div>

              {/* Token Swap Module */}
              <div className="swap-module-container" style={{ position: 'relative' }}>
                {/* Loading overlay when tokens are loading */}
                {isTokensLoading && (
                  <div className="absolute inset-0 bg-surface/80 flex items-center justify-center z-10 rounded-lg">
                    <div className="flex items-center gap-2 text-text-secondary">
                      <Clock size={16} className="animate-spin" />
                      <span className="text-sm">Loading tokens...</span>
                    </div>
                  </div>
                )}

                <SwapCard
                  label="You Pay"
                  token={fromTokenRow}
                  balance={fromBalanceDisplay}
                  isInput
                  amount={amount}
                  onTokenClick={() => openTokenMenu('from')}
                  onAmountChange={handleAmountChange}
                  onHalfClick={handleUseHalf}
                  onMaxClick={handleUseMax}
                  renderTokenIcon={renderTokenIcon}
                />

                <div className="swap-direction-wrapper">
                  <Button
                    type="button"
                    className="swap-direction-btn"
                    onClick={handleSwapDirection}
                    aria-label="Swap direction"
                    variant="surface"
                    size="compact"
                  >
                    <ArrowUpDown size={20} />
                  </Button>
                </div>

                <SwapCard
                  label="You Receive"
                  token={toTokenRow}
                  balance={toBalanceDisplay}
                  isInput={false}
                  amount={receiveAmountPreview}
                  amountLoading={isReceivePreviewLoading || isTokensLoading}
                  onTokenClick={() => openTokenMenu('to')}
                  renderTokenIcon={renderTokenIcon}
                />

                {/* Rate and Cost Preview - Compact */}
                {(previewRateText || previewCostText) && (
                  <div className="swap-preview-info mt-2 px-3 py-2 bg-surface-secondary rounded-lg text-xs">
                    {previewRateText && (
                      <div className={`flex justify-between items-center ${previewCostText ? 'mb-1' : ''}`}>
                        <span className="text-text-secondary">Best Rate</span>
                        <span className="font-medium text-text-primary">{previewRateText}</span>
                      </div>
                    )}
                    {previewCostText && (
                      <div className="flex justify-between items-center">
                        <span className="text-text-secondary">Estimated Cost</span>
                        <span className="font-medium text-text-primary">{previewCostText}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

            </form>
          </div>

          {/* Pinned Action Button */}
          <div className="pinned-actions token-form-actions sticky bottom-0 bg-surface px-4 py-3">
            {/* Error messages inside pinned area */}
            {client && fromTokenOptions.length > 0 && allTradeableToTokens.length === 0 && !isTokensLoading && (
              <div className="text-xs text-text-secondary mb-2 text-center">
                No tradeable pairs available for selected resolver.
              </div>
            )}
            {swapError && (
              <div className="text-xs text-red-500 mb-2 text-center">
                {swapError}
              </div>
            )}
            <ActionButton
              type="submit"
              form={formId}
              label="Review swap"
              icon={<ArrowUpDown size={18} />}
              variant="primary"
              fullWidth
              disabled={!hasValidForm || isTokensLoading}
            />
          </div>
        </div>
      );
    }

    if (stepToRender === 'review' && reviewData) {
      return (
        <div className="token-form-layout">
          <div className="token-form-body">
            <div className="send-review">
              <header className="send-review-header">
                <h2 className="send-review-title">Review Swap</h2>
                <p className="send-review-subtitle">Please review the details before signing</p>
              </header>

              <div className="send-review-container">
                <section className="send-review-section">
                  <div className="send-review-grid">
                    <div className="send-review-grid-row">
                      <div className="send-review-grid-item">
                        <span className="send-review-label">From</span>
                        <span className="send-review-value">Your wallet</span>
                        {accountAddress ? (
                          <div className="send-review-address">
                            <span className="send-review-subvalue">{shortAddress(accountAddress)}</span>
                          </div>
                        ) : null}
                      </div>
                      <div className="send-review-grid-item">
                        <span className="send-review-label">Swap Pair</span>
                        <span className="send-review-value">
                          {reviewData.fromToken.ticker || 'Token'} → {reviewData.toToken.ticker || 'Token'}
                        </span>
                      </div>
                    </div>
                    <div className="send-review-grid-row">
                      <div className="send-review-grid-item">
                        <span className="send-review-label">You Pay</span>
                        <span className="send-review-value">{reviewData.sendDisplay}</span>
                      </div>
                      <div className="send-review-grid-item">
                        <span className="send-review-label">You Receive</span>
                        <span className="send-review-value">{reviewData.receiveDisplay ?? estimatedReceive ?? 'Calculating…'}</span>
                      </div>
                    </div>
                  </div>
                </section>
              </div>

              <div className="send-review-actions pinned-actions pinned-actions--footer">
                <ActionButton
                  label="Sign swap"
                  icon={<ArrowUpDown size={18} />}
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
      return (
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
              {swapError && (
                <span className="send-field-error" role="alert">
                  {swapError}
                </span>
              )}
            </div>
            <div className="send-password-actions pinned-actions pinned-actions--footer">
              <ActionButton
                type="submit"
                label={sending ? 'Unlocking…' : 'Unlock & sign'}
                icon={sending ? <Clock size={18} className="animate-spin" /> : <LockKeyhole size={18} />}
                variant="primary"
                fullWidth
                align="center"
                disabled={!password.trim() || sending}
              />
            </div>
          </div>
        </form>
      );
    }

    if (stepToRender === 'processing') {
      return (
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
                  onError={() => setProcessingVideoError(true)}
                  onLoadedData={() => setProcessingVideoError(false)}
                >
                  <source src={PROCESSING_AVATAR_URL} type="video/mp4" />
                  Your browser does not support the video tag.
                </video>
              )}
            </div>
            <h2 className="send-processing-title">Processing Swap</h2>
            <p className="send-processing-description">
              Please wait while your swap is being processed...
            </p>
          </div>
        </div>
      );
    }

    if (stepToRender === 'result') {
      return (
        <div className="send-result" role="status" aria-live="polite">
          <div className="send-result-content">
            <div className="send-result-icon">
              <CheckCircle2 size={48} />
            </div>
            <h2 className="send-result-title">Swap Complete</h2>
            <p className="send-result-description">{swapResultMessage || 'Your swap has been submitted.'}</p>
            <p className="send-result-hint">Closing shortly or tap anywhere to dismiss.</p>
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <div className="send-flow token-form-page" ref={containerRef}>
      <div
        className={`send-flow-navbar ${
          step === 'processing' ? 'send-flow-navbar--processing' : ''
        } ${step === 'result' ? 'send-flow-navbar--result' : ''}`}
      >
        <div className="send-flow-navbar-left">
          {step !== 'processing' && step !== 'result' ? (
            <BackButton onClick={handleBack} icon={<ArrowLeft size={14} />}>Back</BackButton>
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

      {/* Token Menu Modal */}
      {isTokenMenuOpen && (
        <div className="send-token-menu-backdrop" onClick={closeTokenMenu}>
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
                onClick={closeTokenMenu}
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
                  {(activeTokenSelector === 'to' ? filteredToTokens : fromTokenOptions).map((token) => (
                    <li key={token.token} role="option" tabIndex={0} onClick={() => handleSelectToken(token)} className="token-card token-card--clickable">
                      <div className="token-card-icon">{renderTokenIcon(token)}</div>
                      <div className="token-card-meta">
                        <span className="token-card-name">{token.name || 'Unknown token'}</span>
                        <span className="token-card-symbol">{token.ticker || '—'}</span>
                      </div>
                      <div className="token-card-amount">
                        <span className="token-card-amount-value">
                          {formatTokenAmountWithCommas(token.amount ?? 0n, token.decimals, token.fieldType)}
                        </span>
                        {token.ticker && <span className="token-card-amount-ticker">{token.ticker}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resolver Menu Modal */}
      {isResolverMenuOpen && (
        <div className="send-contacts-menu-backdrop" onClick={toggleResolverMenu}>
          <div
            className="send-contacts-menu"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            ref={resolverMenuRef}
          >
            <div className="send-contacts-menu-header">
              <h3 className="send-contacts-menu-title">Select Resolver</h3>
              <Button type="button" className="send-contacts-menu-close" onClick={toggleResolverMenu} aria-label="Close resolver menu" variant="ghost" size="compact">
                <ArrowLeft size={16} />
              </Button>
            </div>
            <div className="send-contacts-menu-content">
              <ul className="send-contacts-menu-list">
                {/* Keeta Default Resolver - Always First, Can't Delete */}
                <li>
                  <Button
                    type="button"
                    className={`send-contacts-menu-item ${!resolverAddress ? 'send-contacts-menu-item--selected' : ''}`}
                    onClick={handleSelectDefaultResolver}
                    variant="surface"
                  >
                    <div className="send-contacts-menu-avatar">
                      <CheckCircle2 size={16} className={!resolverAddress ? 'text-primary' : ''} />
                    </div>
                    <div className="send-contacts-menu-info">
                      <span className="send-contacts-menu-name">Keeta Default</span>
                      <span className="send-contacts-menu-subtitle">Network default resolver</span>
                    </div>
                    {!resolverAddress && (
                      <span className="text-xs text-primary ml-auto">Active</span>
                    )}
                  </Button>
                </li>
                {/* Add Resolver Row */}
                <li>
                  <Button
                    type="button"
                    className="send-contacts-menu-item send-contacts-menu-item--add"
                    onClick={handleNavigateToAddResolver}
                    variant="surface"
                  >
                    <div className="send-contacts-menu-avatar">
                      <Plus size={16} />
                    </div>
                    <div className="send-contacts-menu-info">
                      <span className="send-contacts-menu-name">Add a new resolver</span>
                    </div>
                  </Button>
                </li>
                {resolvers.map((resolver) => {
                  const normalisedTokens = Array.isArray(resolver.tradeableTokens)
                    ? resolver.tradeableTokens
                        .map((value) => (typeof value === 'string' ? value.trim() : ''))
                        .filter((value) => value.length > 0)
                    : [];
                  const tokenCount = normalisedTokens.length;
                  const tokenLabel =
                    tokenCount === 0
                      ? 'No tradable tokens configured'
                      : tokenCount === 1
                        ? '1 tradable token'
                        : `${tokenCount} tradable tokens`;

                  return (
                    <li key={resolver.id}>
                      <Button
                        type="button"
                        className="send-contacts-menu-item"
                        onClick={() => handleSelectResolver(resolver)}
                        variant="surface"
                      >
                        <div className="send-contacts-menu-avatar">
                          <UserRoundPlus size={16} />
                        </div>
                        <div className="send-contacts-menu-info">
                          <span className="send-contacts-menu-name">{resolver.name}</span>
                          <span className="send-contacts-menu-subtitle">
                            {shortAddress(resolver.address)}
                          </span>
                          <span
                            className="send-contacts-menu-subtitle"
                            title={tokenCount > 0 ? normalisedTokens.join('\n') : undefined}
                          >
                            {tokenLabel}
                          </span>
                        </div>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
