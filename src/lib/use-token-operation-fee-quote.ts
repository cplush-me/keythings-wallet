import { useMemo } from 'react';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { useOperationFee, type UseOperationFeeProps } from './use-operation-fee';
import { isTokenPublicKeyString } from './keeta-utils';
import { isSignerAccount, type TokenAddress } from './keeta-account-types';
import type { OperationFeeResult } from './operation-fee-calculator';
import { useNetworkFeeSummary } from './use-network-fee-summary';
import { useUserClient } from './use-user-client';

export interface UseTokenOperationFeeQuoteOptions
  extends Omit<UseOperationFeeProps, 'tokenAccount' | 'enabled'> {
  client?: KeetaNet.UserClient;
  tokenAccount?: TokenAddress;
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
  tokenAccount?: TokenAddress;
  isEnabled: boolean;
}

export function useTokenOperationFeeQuote({
  client,
  operation,
  tokenAccount: providedTokenAddress,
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
  ...feeParams
}: UseTokenOperationFeeQuoteOptions): UseTokenOperationFeeQuoteResult {
  const { network: userNetwork } = useUserClient();

  const tokenAccount = useMemo(() => {
    if (providedTokenAddress) {
      return(providedTokenAddress);
    }

    if (!tokenAddress) {
      return(undefined);
    }

    if (!isTokenPublicKeyString(tokenAddress)) {
      return(undefined);
    }

    try {
      const account = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress).assertKeyType(
        KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN
      );
      return(account);
    } catch {
      return(undefined);
    }
  }, [providedTokenAddress, tokenAddress]);

  const needsTokenAddress = requireTokenAddress ?? (operation !== 'send' && operation !== 'createToken');
  const needsAmount = requireAmount ?? ['mint', 'burn', 'distribute', 'send', 'createToken'].includes(operation);
  const needsRecipient = requireRecipient ?? ['distribute', 'send'].includes(operation);
  const needsTargetAccount = requireTargetAccount ?? operation === 'updatePermissions';
  const needsAccessMode = requireAccessMode ?? ['setInfo', 'createToken'].includes(operation);
  const needsClientAccount =
    requireClientAccount ?? ['send', 'distribute', 'updatePermissions', 'setInfo', 'createToken'].includes(operation);
  const needsSigner =
    requireSigner ?? ['mint', 'burn', 'distribute', 'send', 'setInfo', 'updatePermissions', 'createToken'].includes(operation);

  const hasClient = !!client;
  const clientAccount = client?.account;
  const hasClientAccount = !needsClientAccount || !!clientAccount;
  const hasTokenAddress = !needsTokenAddress || !!tokenAccount;
  const hasAmount =
    !needsAmount || (feeParams.amount !== undefined && (typeof feeParams.amount === 'bigint' ? feeParams.amount > 0n : true));
  const hasRecipient = !needsRecipient || (typeof feeParams.recipient === 'string' && feeParams.recipient.trim().length > 0);
  const hasTargetAccount = !needsTargetAccount || !!feeParams.targetAccount;
  const hasAccessMode = !needsAccessMode || feeParams.accessMode !== undefined;
  const hasSigner =
    !needsSigner ||
    Boolean(client?.signer ?? (clientAccount && isSignerAccount(clientAccount)));

  const cachedNetworkFee = useNetworkFeeSummary();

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

  const feeResult = useOperationFee({
    ...feeParams,
    client,
    operation,
    tokenAccount,
    enabled: shouldEnable,
    initialFeeSummary: cachedNetworkFee,
    network: network ?? userNetwork
  });

  return({
    ...feeResult,
    tokenAccount,
    isEnabled: shouldEnable
  });
}
