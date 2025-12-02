import type * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { EnhancedNetworkErrorHandler } from './circuit-breaker';
import type { TokenAddress } from './keeta-account-types';
import { quoteOperationFee, type PermissionFlagNames } from '@keetanetwork/wallet-core';
import { secureLogger } from './secure-logger';
import { processTokenMetadata, type TokenFieldType } from './token-service';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';

const warmedClients = new WeakSet<UserClient>();

export async function warmupClient(client: UserClient): Promise<void> {
  if (warmedClients.has(client)) { return; }
  try { await client.recover(); } catch (error) { secureLogger.warn('warmupClient: recover failed', error); }
  try { await client.chain(); } catch (error) { secureLogger.warn('warmupClient: chain failed', error); }
  warmedClients.add(client);
}

export interface OperationFeeResult {
  fee: string;
  feeKta: string;
  loading: boolean;
  error: string | null;
  summary?: BuilderNetworkFeeSummary | null;
}

export function getDefaultOperationFee(
  _ignoreOperation: 'mint' | 'burn' | 'distribute' | 'send' | 'setInfo' | 'updatePermissions' | 'createToken'
): string {
  // Neutral default without hardcoded base token formatting
  return('0');
}

/**
 * Calculate operation fees for different token operations
 */
export async function calculateOperationFee(
  client: UserClient,
  operation: 'mint' | 'burn' | 'distribute' | 'send' | 'setInfo' | 'updatePermissions' | 'createToken',
  token?: TokenAddress,
  amount?: bigint,
  recipient?: string,
  accessMode?: 'public' | 'private',
  targetAccount?: string,
  permissions?: PermissionFlagNames[],
  adjustMethod?: typeof KeetaNet.lib.Block.AdjustMethod[keyof typeof KeetaNet.lib.Block.AdjustMethod]
): Promise<OperationFeeResult> {
  // Get default fee as fallback
  const getDefaultFee = () => {
    const defaultFee = getDefaultOperationFee(operation);
    return({
      fee: '0',
      feeKta: defaultFee,
      loading: false as const,
      error: null,
      summary: null
    });
  };

  if (operation === 'send' || operation === 'distribute') {
    return getDefaultFee();
  }

  try {
    // Use circuit breaker and throttling to prevent resource exhaustion
    return(await EnhancedNetworkErrorHandler.executeWithProtection(
      async () => {
        await warmupClient(client);

        const fee = await quoteOperationFee({
          client,
          operation,
          token,
          amount,
          recipient,
          accessMode,
          targetAccount,
          permissions,
          adjustMethod
        });

        let feeKta = '0';
        let summary: BuilderNetworkFeeSummary | null = null;
        const baseToken = client.baseToken;
        if (baseToken) {
          type TokenAddressish = {
            publicKeyString?: {
              toString?: () => string;
              get?: () => string;
            };
          };
          const getPublicKeyString = (token: TokenAddressish): string => {
            if (typeof token.publicKeyString?.toString === 'function') {
              return token.publicKeyString.toString();
            }
            if (typeof token.publicKeyString?.get === 'function') {
              return token.publicKeyString.get();
            }
            return'';
          };

          const baseTokenAddress = getPublicKeyString(baseToken);
          let rawMetadata: string | undefined;
          try {
            const tokenState = await client.state({ account: baseToken });
            rawMetadata = typeof tokenState.info?.metadata === 'string' ? tokenState.info.metadata : undefined;
          } catch {
            rawMetadata = undefined;
          }
          const processed = await processTokenMetadata(baseTokenAddress, rawMetadata, undefined, baseTokenAddress);
          const decimalPlaces = typeof processed.decimalPlaces === 'number' && processed.decimalPlaces >= 0 ? processed.decimalPlaces : 0;
          const fieldType: TokenFieldType = processed.fieldType || 'decimalPlaces';
          const ticker = processed.ticker || (processed.isBaseToken ? 'KTA' : '');
          const formatted = formatTokenAmountWithCommas(fee, decimalPlaces, fieldType);
          feeKta = `${formatted} ${ticker}`.trim();
          summary = {
            amount: fee.toString(),
            formatted,
            token: baseTokenAddress || null,
            decimalPlaces,
            fieldType,
            ticker
          };
        } else {
          feeKta = fee.toString();
        }

        return({ fee: fee.toString(), feeKta, loading: false, error: null, summary });
      },
      getDefaultFee,
      `calculateOperationFee-${operation}`
    ));

  } catch {
    return(getDefaultFee());
  }
}
