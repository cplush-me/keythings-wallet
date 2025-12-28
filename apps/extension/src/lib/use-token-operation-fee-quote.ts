import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Effect } from 'effect';
import { z } from 'zod';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { quoteOperationFee } from '@keetanetwork/wallet-core';
import type { UseOperationFeeProps } from './use-operation-fee';
import { isTokenPublicKeyString } from './keeta-utils';
import { isSignerAccount, type TokenAddress } from './keeta-account-types';
import { calculateOperationFee, getDefaultOperationFee, type OperationFeeResult } from './operation-fee-calculator';
import { useNetworkFeeSummary } from './use-network-fee-summary';
import { useUserClient } from './use-user-client';
import { keetaApiCircuitBreaker } from './circuit-breaker';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import { processTokenMetadata, type TokenFieldType } from './token-service';
import { runNetworkFeeCacheEffect, setCachedNetworkFeeEffect } from './network-fee-cache-effect';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';
import { normalizeAccountPublicKey } from './public-key-utils';
import { secureLogger } from './secure-logger';
import { effectQueryFn } from './query-effect';
import { queryKeys } from './query-keys';
import { NetworkErrorHandler } from './network-error-handler';
import { toBaseFlagNames, type BaseFlagNames } from './permissions-utils';
import { retryNetworkOperationEffect } from './network-error-handler-effect';

const FEE_QUERY_STALE_MS = 5 * 1000;
const FEE_QUERY_DEBOUNCE_MS = 250;
const FEE_QUERY_TIMEOUT = '10 seconds';

const NonEmptyStringSchema = z.string().min(1);
const TokenAddressSchema = NonEmptyStringSchema.refine(isTokenPublicKeyString, {
	message: 'Invalid token address'
});

const parseNonEmptyString = (value: unknown): string | null => {
	if (typeof value !== 'string') {
		return(null);
	}
	const trimmed = value.trim();
	const parsed = NonEmptyStringSchema.safeParse(trimmed);
	return(parsed.success ? parsed.data : null);
};

const parseTokenAccount = (value: string): TokenAddress | undefined =>
	Effect.runSync(
		Effect.try(() =>
			KeetaNet.lib.Account.fromPublicKeyString(value).assertKeyType(
				KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN
			)
		).pipe(Effect.catchAll(() => Effect.succeed(undefined)))
	);

const parseTokenAddress = (value: unknown): TokenAddress | undefined => {
	const trimmed = parseNonEmptyString(value);
	if (!trimmed) {
		return(undefined);
	}
	const parsed = TokenAddressSchema.safeParse(trimmed);
	if (!parsed.success) {
		return(undefined);
	}
	return(parseTokenAccount(parsed.data));
};

const getErrorMessage = (error: unknown): string => {
	if (error instanceof Error && error.message) {
		return(error.message);
	}
	if (typeof error === 'string') {
		return(error);
	}
	if (error && typeof error === 'object' && 'message' in error) {
		return(String(Reflect.get(error, 'message')));
	}
	return('Failed to calculate fee');
};

const buildDefaultFeeResult = (operation: UseOperationFeeProps['operation']): OperationFeeResult => ({
	fee: '0',
	feeKta: getDefaultOperationFee(operation),
	loading: false,
	error: null,
	summary: null
});

const buildSummaryResult = (summary: BuilderNetworkFeeSummary): OperationFeeResult => ({
	fee: summary.amount,
	feeKta: summary.formatted,
	loading: false,
	error: null,
	summary
});

type OperationType = UseOperationFeeProps['operation'];
type AdjustMethod = UseOperationFeeProps['adjustMethod'];
type AccessMode = UseOperationFeeProps['accessMode'];

type OperationFeeQueryInput = {
	client: KeetaNet.UserClient | null;
	operation: OperationType;
	token?: TokenAddress;
	amount?: bigint;
	recipient?: string;
	accessMode?: AccessMode;
	targetAccount?: string;
	permissions?: BaseFlagNames;
	adjustMethod?: AdjustMethod;
	network?: 'test' | 'main';
};

const persistNetworkFeeSummary = (
	network: 'test' | 'main',
	summary: BuilderNetworkFeeSummary
): Effect.Effect<void, never> =>
	Effect.tryPromise({
		try: () => runNetworkFeeCacheEffect(setCachedNetworkFeeEffect(network, summary)),
		catch: () => null
	}).pipe(
		Effect.catchAll(() =>
			Effect.sync(() => {
				secureLogger.debug('useTokenOperationFeeQuote.cacheWriteFailed');
			})
		)
	);

const loadOperationFeeQuoteEffect = (
	input: OperationFeeQueryInput
): Effect.Effect<OperationFeeResult, never> =>
	Effect.gen(function* () {
		const defaultResult = buildDefaultFeeResult(input.operation);
		const client = input.client;
		if (!client) {
			return(defaultResult);
		}

		if (!keetaApiCircuitBreaker.canExecute()) {
			return(defaultResult);
		}

		if (input.operation === 'send' || input.operation === 'distribute') {
			if (input.amount === undefined || !input.recipient) {
				return(defaultResult);
			}

			const feeValue = yield* retryNetworkOperationEffect(() =>
				quoteOperationFee({
					client,
					operation: input.operation,
					token: input.token,
					amount: input.amount,
					recipient: input.recipient
				})
			).pipe(Effect.timeout(FEE_QUERY_TIMEOUT));

			const baseToken = client.baseToken;
			let feeKta = feeValue.toString();
			let summary: BuilderNetworkFeeSummary | null = null;

			if (baseToken) {
				const baseTokenAddress = normalizeAccountPublicKey(baseToken) ?? '';
				const processed = yield* Effect.tryPromise({
					try: () => processTokenMetadata(baseTokenAddress, undefined, undefined, baseTokenAddress),
					catch: (error) => error
				});
				const decimalPlaces =
					typeof processed.decimalPlaces === 'number' && processed.decimalPlaces >= 0
						? processed.decimalPlaces
						: 0;
				const fieldType: TokenFieldType = processed.fieldType || 'decimalPlaces';
				const ticker = processed.ticker || (processed.isBaseToken ? 'KTA' : '');
				const formatted = formatTokenAmountWithCommas(feeValue, decimalPlaces);
				feeKta = `${formatted} ${ticker}`.trim();
				summary = {
					amount: feeValue.toString(),
					formatted,
					token: baseTokenAddress || null,
					decimalPlaces,
					fieldType,
					ticker
				};
			}

			if (summary && input.network) {
				yield* persistNetworkFeeSummary(input.network, summary);
			}

			return({
				fee: feeValue.toString(),
				feeKta,
				loading: false,
				error: null,
				summary
			});
		}

		const feeResult = yield* Effect.tryPromise({
			try: () =>
				calculateOperationFee(
					client,
					input.operation,
					input.token,
					input.amount,
					input.recipient,
					input.accessMode,
					input.targetAccount,
					input.permissions,
					input.adjustMethod
				),
			catch: (error) => error
		}).pipe(Effect.timeout(FEE_QUERY_TIMEOUT));

		if (feeResult.summary && input.network) {
			yield* persistNetworkFeeSummary(input.network, feeResult.summary);
		}

		return(feeResult);
	}).pipe(
		Effect.catchAll((error) => {
			const message = getErrorMessage(error);
			const errorMessage = NetworkErrorHandler.isNetworkError(message) ? null : message;
			return(Effect.succeed({
				...buildDefaultFeeResult(input.operation),
				error: errorMessage
			}));
		})
	);

export interface UseTokenOperationFeeQuoteOptions
	extends Omit<UseOperationFeeProps, 'token' | 'enabled'> {
	client?: KeetaNet.UserClient;
	token?: TokenAddress;
	tokenAddress?: string;
	enabled?: boolean;
	requireTokenAddress?: boolean;
	requireAmount?: boolean;
	requireRecipient?: boolean;
	requireTargetAccount?: boolean;
	requireAccessMode?: boolean;
	requireClientAccount?: boolean;
	requireSigner?: boolean;
}

export interface UseTokenOperationFeeQuoteResult extends OperationFeeResult {
	token?: TokenAddress;
	isEnabled: boolean;
}

export function useTokenOperationFeeQuote({
	client,
	operation,
	token: providedToken,
	tokenAddress,
	enabled = true,
	requireTokenAddress,
	requireAmount,
	requireRecipient,
	requireTargetAccount,
	requireAccessMode,
	requireClientAccount,
	requireSigner,
	network,
	adjustMethod,
	permissions,
	...feeParams
}: UseTokenOperationFeeQuoteOptions): UseTokenOperationFeeQuoteResult {
	const { network: userNetwork } = useUserClient();
	const targetNetwork = network ?? userNetwork ?? null;
	const cachedNetworkFee = useNetworkFeeSummary(targetNetwork);

	const token = useMemo(() => {
		if (providedToken) {
			return(providedToken);
		}

		return(parseTokenAddress(tokenAddress));
	}, [providedToken, tokenAddress]);

	const recipientValue = useMemo(() => parseNonEmptyString(feeParams.recipient), [feeParams.recipient]);
	const targetAccountValue = useMemo(() => parseNonEmptyString(feeParams.targetAccount), [feeParams.targetAccount]);

	const permissionsKey =
		Array.isArray(permissions) && permissions.length > 0 ? permissions.join('|') : '__no-permissions__';
	const permissionsValue = useMemo(() => {
		if (!Array.isArray(permissions) || permissions.length === 0) {
			return(undefined);
		}
		return(toBaseFlagNames(permissions));
	}, [permissions, permissionsKey]);

	const needsTokenAddress = requireTokenAddress ?? (operation !== 'send' && operation !== 'createToken');
	const needsAmount = requireAmount ?? ['mint', 'burn', 'distribute', 'send', 'createToken'].includes(operation);
	const needsRecipient = requireRecipient ?? ['distribute', 'send'].includes(operation);
	const needsTargetAccount = requireTargetAccount ?? operation === 'updatePermissions';
	const needsAccessMode = requireAccessMode ?? ['setInfo', 'createToken'].includes(operation);
	const needsClientAccount =
		requireClientAccount ?? ['send', 'distribute', 'updatePermissions', 'setInfo', 'createToken'].includes(operation);
	const needsSigner =
		requireSigner ??
		['mint', 'burn', 'distribute', 'send', 'setInfo', 'updatePermissions', 'createToken'].includes(operation);

	const hasClient = !!client;
	const clientAccount = client?.account;
	const hasClientAccount = !needsClientAccount || !!clientAccount;
	const hasTokenAddress = !needsTokenAddress || !!token;
	const hasAmount = !needsAmount || (feeParams.amount !== undefined && feeParams.amount > 0n);
	const hasRecipient = !needsRecipient || !!recipientValue;
	const hasTargetAccount = !needsTargetAccount || !!targetAccountValue;
	const hasAccessMode = !needsAccessMode || feeParams.accessMode !== undefined;
	const hasSigner = !needsSigner || Boolean(client?.signer ?? (clientAccount && isSignerAccount(clientAccount)));

	const shouldEnable = Boolean(
		enabled &&
			hasClient &&
			hasClientAccount &&
			hasTokenAddress &&
			hasAmount &&
			hasRecipient &&
			hasTargetAccount &&
			hasAccessMode &&
			hasSigner
	);

	const queryInput = useMemo<OperationFeeQueryInput>(() => ({
		client: client ?? null,
		operation,
		token,
		amount: feeParams.amount,
		recipient: recipientValue ?? undefined,
		accessMode: feeParams.accessMode,
		targetAccount: targetAccountValue ?? undefined,
		permissions: permissionsValue,
		adjustMethod,
		network: targetNetwork ?? undefined
	}), [
		adjustMethod,
		client,
		feeParams.accessMode,
		feeParams.amount,
		operation,
		permissionsValue,
		recipientValue,
		targetAccountValue,
		targetNetwork,
		token
	]);

	const isImmediateOperation = operation === 'send' || operation === 'distribute';
	const [debouncedInput, setDebouncedInput] = useState(queryInput);
	const skipDebounceRef = useRef(false);
	const prevEnabledRef = useRef(shouldEnable);
	const prevAmountRef = useRef(feeParams.amount);

	useEffect(() => {
		if (shouldEnable && !prevEnabledRef.current) {
			skipDebounceRef.current = true;
		}
		prevEnabledRef.current = shouldEnable;
	}, [shouldEnable]);

	useEffect(() => {
		if (!shouldEnable) {
			prevAmountRef.current = feeParams.amount;
			return;
		}
		if (feeParams.amount !== prevAmountRef.current) {
			prevAmountRef.current = feeParams.amount;
			skipDebounceRef.current = true;
		}
	}, [feeParams.amount, shouldEnable]);

	useEffect(() => {
		if (isImmediateOperation || skipDebounceRef.current) {
			skipDebounceRef.current = false;
			setDebouncedInput(queryInput);
			return;
		}
		const timeoutId = window.setTimeout(() => setDebouncedInput(queryInput), FEE_QUERY_DEBOUNCE_MS);
		return(() => window.clearTimeout(timeoutId));
	}, [isImmediateOperation, queryInput]);

	const debouncedAccountAddress = useMemo(
		() => normalizeAccountPublicKey(debouncedInput.client?.account ?? null),
		[debouncedInput.client]
	);
	const debouncedTokenAddress = useMemo(
		() => normalizeAccountPublicKey(debouncedInput.token ?? null),
		[debouncedInput.token]
	);
	const debouncedAmountKey = useMemo(
		() => (typeof debouncedInput.amount === 'bigint' ? debouncedInput.amount.toString() : null),
		[debouncedInput.amount]
	);
	const debouncedAdjustMethodKey = useMemo(() => {
		if (debouncedInput.adjustMethod === undefined || debouncedInput.adjustMethod === null) {
			return(null);
		}
		return(String(debouncedInput.adjustMethod));
	}, [debouncedInput.adjustMethod]);
	const debouncedPermissionsKey = useMemo(() => {
		if (!debouncedInput.permissions || debouncedInput.permissions.length === 0) {
			return('__no-permissions__');
		}
		return(debouncedInput.permissions.join('|'));
	}, [debouncedInput.permissions]);

	const queryKey = useMemo(
		() =>
			queryKeys.operationFeeQuote({
				network: debouncedInput.network ?? null,
				accountAddress: debouncedAccountAddress,
				operation: debouncedInput.operation,
				tokenAddress: debouncedTokenAddress,
				amount: debouncedAmountKey,
				recipient: debouncedInput.recipient ?? null,
				accessMode: debouncedInput.accessMode ?? null,
				targetAccount: debouncedInput.targetAccount ?? null,
				permissionsKey: debouncedPermissionsKey,
				adjustMethod: debouncedAdjustMethodKey
			}),
		[
			debouncedAccountAddress,
			debouncedAdjustMethodKey,
			debouncedAmountKey,
			debouncedInput.accessMode,
			debouncedInput.network,
			debouncedInput.operation,
			debouncedInput.recipient,
			debouncedInput.targetAccount,
			debouncedPermissionsKey,
			debouncedTokenAddress
		]
	);

	const placeholderResult = useMemo(
		() => (cachedNetworkFee ? buildSummaryResult(cachedNetworkFee) : undefined),
		[cachedNetworkFee]
	);
	const baseResult = useMemo(() => buildDefaultFeeResult(operation), [operation]);

	const feeQuery = useQuery({
		queryKey,
		queryFn: effectQueryFn(() => loadOperationFeeQuoteEffect(debouncedInput), {
			operation: 'operationFeeQuote'
		}),
		enabled: shouldEnable,
		staleTime: FEE_QUERY_STALE_MS,
		placeholderData: placeholderResult
	});

	const resolved = shouldEnable
		? feeQuery.data ?? placeholderResult ?? baseResult
		: baseResult;
	const shouldShowLoading = shouldEnable && !resolved.summary && feeQuery.isFetching;
	const queryError = feeQuery.error instanceof Error ? feeQuery.error.message : null;

	return({
		...resolved,
		token,
		loading: shouldShowLoading,
		error: resolved.error ?? queryError,
		isEnabled: shouldEnable
	});
}
