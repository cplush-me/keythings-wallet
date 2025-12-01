import { useState, useEffect, useCallback, useRef, type SetStateAction } from 'react';
import type * as KeetaNet from '@keetanetwork/keetanet-client';
import { calculateOperationFee, getDefaultOperationFee, type OperationFeeResult } from './operation-fee-calculator';
import { keetaApiCircuitBreaker } from './circuit-breaker';
import type { TokenAddress } from './keeta-account-types';
import { assertSignerAccount } from './keeta-account-types';
import { type BaseFlagNames } from './permissions-utils';
import { Account, quoteBuilderFee } from '@keetanetwork/wallet-core';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import { processTokenMetadata, type TokenFieldType } from './token-service';
import { secureLogger } from './secure-logger';
import { setCachedNetworkFee } from './network-fee-cache';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { normalizeAccountPublicKey } from './public-key-utils';

export interface UseOperationFeeProps {
  client?: KeetaNet.UserClient;
  operation: 'mint' | 'burn' | 'distribute' | 'send' | 'setInfo' | 'updatePermissions' | 'createToken';
  token?: TokenAddress;
  amount?: bigint;
  recipient?: string;
  accessMode?: 'public' | 'private';
  targetAccount?: string;
  permissions?: string[];
  adjustMethod?: typeof KeetaNet.lib.Block.AdjustMethod[keyof typeof KeetaNet.lib.Block.AdjustMethod];
  enabled?: boolean;
  network?: 'test' | 'main';
  initialFeeSummary?: BuilderNetworkFeeSummary | null;
}

export function useOperationFee({
  client,
  operation,
  token,
  amount,
  recipient,
  accessMode,
  targetAccount,
  permissions,
  adjustMethod,
  enabled = true,
  network,
  initialFeeSummary
}: UseOperationFeeProps): OperationFeeResult {
  const [result, setResult] = useState<OperationFeeResult>(() => {
    if (initialFeeSummary) {
      return({
        fee: initialFeeSummary.amount,
        feeKta: initialFeeSummary.formatted,
        loading: false,
        error: null,
        summary: initialFeeSummary
      } satisfies OperationFeeResult);
    }
    return({
      fee: '0',
      feeKta: getDefaultOperationFee(operation),
      loading: true,
      error: null,
      summary: null
    } satisfies OperationFeeResult);
  });

  const isMountedRef = useRef(true);
  const latestRequestIdRef = useRef(0);
  const debounceTimerRef = useRef<number | null>(null);
  const prevEnabledRef = useRef(enabled);
  const prevAmountRef = useRef(amount);
  const skipNextDebounceRef = useRef(false);
  const permissionsRef = useRef<typeof permissions>(permissions);
  const permissionsKey = Array.isArray(permissions) && permissions.length > 0
    ? permissions.join('|')
    : '__no-permissions__';

  useEffect(() => {
    isMountedRef.current = true;
    return(() => {
      isMountedRef.current = false;
    });
  }, []);

  useEffect(() => {
    permissionsRef.current = permissions;
  }, [permissionsKey, permissions]);

  const setResultSafely = useCallback((value: SetStateAction<OperationFeeResult>) => {
    if (!isMountedRef.current) {
      return;
    }
    setResult(value);
  }, []);

  useEffect(() => {
    if (!initialFeeSummary) {
      return;
    }

    setResultSafely((prev) => ({
      ...prev,
      fee: initialFeeSummary.amount,
      feeKta: initialFeeSummary.formatted,
      summary: initialFeeSummary,
      loading: false,
      error: null
    }));
  }, [initialFeeSummary, setResultSafely]);

  const requiresTokenAddress = operation !== 'send' && operation !== 'createToken';

  const calculateFee = useCallback(async () => {
    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;

    if (!enabled || !client || (requiresTokenAddress && !token)) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    // Check if required parameters are present for specific operations
    if ((operation === 'mint' || operation === 'burn' || operation === 'distribute' || operation === 'send') && amount === undefined) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    if ((operation === 'distribute' || operation === 'send') && !recipient) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    if (operation === 'updatePermissions' && !targetAccount) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    if (operation === 'setInfo' && accessMode === undefined) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    if (!keetaApiCircuitBreaker.canExecute()) {
      setResultSafely({
        fee: '0',
        feeKta: getDefaultOperationFee(operation),
        loading: false,
        error: null,
        summary: null
      });
      return;
    }

    setResultSafely(prev => (prev.summary ? { ...prev, error: null } : { ...prev, loading: true, error: null }));

    try {
      if (operation === 'send' || operation === 'distribute') {
        if (amount === undefined || !recipient) {
          setResultSafely({
            fee: '0',
            feeKta: getDefaultOperationFee(operation),
            loading: false,
            error: null,
            summary: null
          });
          return;
        }

        const builder = client.initBuilder();
        const accountContext = client.account;
        if (!accountContext) {
          setResultSafely({
            fee: '0',
            feeKta: getDefaultOperationFee(operation),
            loading: false,
            error: 'Missing client account',
            summary: null
          });
          return;
        }

        const signer = client.signer ?? assertSignerAccount(accountContext);
        builder.updateAccounts({ account: accountContext, signer });

        const toAccount = Account.fromPublicKeyString(recipient);
        const tokenForSend = operation === 'send' ? (token ?? client.baseToken) : token;
        if (!tokenForSend) {
          setResultSafely({
            fee: '0',
            feeKta: getDefaultOperationFee(operation),
            loading: false,
            error: null,
            summary: null
          });
          return;
        }

        builder.send(toAccount, amount, tokenForSend);
        const feeValue = await quoteBuilderFee(client, builder);
        let formattedKta: string;
        let summary: BuilderNetworkFeeSummary | null = null;
        const baseToken = client.baseToken;
        if (baseToken) {
          const baseTokenAddress = normalizeAccountPublicKey(baseToken.publicKeyString) ?? '';
          const processed = await processTokenMetadata(
            baseTokenAddress,
            undefined,
            undefined,
            baseTokenAddress
          );
          const decimalPlaces = typeof processed.decimalPlaces === 'number' && processed.decimalPlaces >= 0 ? processed.decimalPlaces : 0;
          const fieldType: TokenFieldType = processed.fieldType || 'decimalPlaces';
          const ticker = processed.ticker || (processed.isBaseToken ? 'KTA' : '');
          const formatted = formatTokenAmountWithCommas(feeValue, decimalPlaces, fieldType);
          formattedKta = `${formatted} ${ticker}`.trim();
          summary = {
            amount: feeValue.toString(),
            formatted,
            token: baseTokenAddress || null,
            decimalPlaces,
            fieldType,
            ticker
          } satisfies BuilderNetworkFeeSummary;
        } else {
          formattedKta = feeValue.toString();
        }
        if (latestRequestIdRef.current === requestId) {
          if (summary && network) {
            void setCachedNetworkFee(network, summary);
          }
          setResultSafely({
            fee: feeValue.toString(),
            feeKta: formattedKta,
            loading: false,
            error: null,
            summary
          });
        }
      } else {
        const feeResult = await calculateOperationFee(
          client,
          operation,
          token,
          amount,
          recipient,
          accessMode,
          targetAccount,
          permissionsRef.current as BaseFlagNames[] | undefined,
          adjustMethod
        );
        if (latestRequestIdRef.current === requestId) {
          if (feeResult.summary && network) {
            void setCachedNetworkFee(network, feeResult.summary);
          }
          setResultSafely(feeResult);
        }
      }
    } catch (error) {
      if (latestRequestIdRef.current !== requestId) {
        return;
      }
      const errorMessage = error instanceof Error ? error.message : 'Failed to calculate fee';
      secureLogger.error('Error calculating operation fee:', errorMessage);

      // Handle network connectivity issues gracefully
      const isNetworkError = errorMessage.includes('Failed to fetch') ||
                            errorMessage.includes('NetworkError') ||
                            errorMessage.includes('ERR_INTERNET_DISCONNECTED') ||
                            errorMessage.includes('ERR_NETWORK_CHANGED');

      if (isNetworkError) {
        if (latestRequestIdRef.current === requestId) {
          setResultSafely({
            fee: '0',
            feeKta: getDefaultOperationFee(operation),
            loading: false,
            error: null,
            summary: null
          });
        }
      } else {
        if (latestRequestIdRef.current === requestId) {
          setResultSafely({
            fee: '0',
            feeKta: getDefaultOperationFee(operation),
            loading: false,
            error: errorMessage,
            summary: null
          });
        }
      }
    } finally {
      if (latestRequestIdRef.current === requestId) {
        setResultSafely(prev => (prev.loading ? { ...prev, loading: false } : prev));
      }
    }
  }, [
    client,
    operation,
    token,
    amount,
    recipient,
    accessMode,
    targetAccount,
    adjustMethod,
    enabled,
    network,
    setResultSafely,
    requiresTokenAddress
  ]);


  useEffect(() => {
    if (skipNextDebounceRef.current) {
      skipNextDebounceRef.current = false;
      return;
    }
    const isImmediateOp = operation === 'send' || operation === 'distribute';
    if (isImmediateOp) {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      void calculateFee();
      return(() => {});
    }
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      void calculateFee();
    }, 250);
    return(() => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    });
  }, [calculateFee, operation]);

  useEffect(() => {
    if (enabled && !prevEnabledRef.current) {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      skipNextDebounceRef.current = true;
      void calculateFee();
    }
    prevEnabledRef.current = enabled;
  }, [enabled, calculateFee]);

  useEffect(() => {
    if (!enabled) {
      prevAmountRef.current = amount;
      return;
    }
    if (amount !== prevAmountRef.current) {
      prevAmountRef.current = amount;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      skipNextDebounceRef.current = true;
      void calculateFee();
    }
  }, [amount, enabled, calculateFee]);

  return(result);
}
