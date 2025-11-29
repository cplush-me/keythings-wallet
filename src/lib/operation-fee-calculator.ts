import * as KeetaNet from '@keetanetwork/keetanet-client';
import type { UserClient } from '@keetanetwork/keetanet-client';
import { EnhancedNetworkErrorHandler } from './circuit-breaker';
import { assertSignerAccount, type TokenAccount } from './keeta-account-types';
import { Account, Permissions, fetchAccountDefaultPermissions, quoteBuilderFee, type PermissionFlagNames } from '@keetanetwork/wallet-core';
import { encodeBase64 } from './base64';
import { secureLogger } from './secure-logger';
import { processTokenMetadata, type TokenFieldType } from './token-service';
import { formatTokenAmountWithCommas } from './keeta-amount-utils';
import type { BuilderNetworkFeeSummary } from '~/types/dapp-requests';

const warmedClients = new WeakSet<UserClient>();

export async function warmupClient(client: UserClient): Promise<void> {
  if (warmedClients.has(client)) {return;}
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

/**
 * Calculate operation fees for different token operations
 */
export async function calculateOperationFee(
  client: UserClient,
  operation: 'mint' | 'burn' | 'distribute' | 'send' | 'setInfo' | 'updatePermissions' | 'createToken',
  tokenAccount?: TokenAccount,
  amount?: bigint,
  recipient?: string,
  accessMode?: 'public' | 'private',
  targetAccount?: string,
  permissions?: string[],
  adjustMethod?: typeof KeetaNet.lib.Block.AdjustMethod[keyof typeof KeetaNet.lib.Block.AdjustMethod]
): Promise<OperationFeeResult> {
  // Get default fee as fallback
  const getDefaultFee = () => {
    const defaultFee = getDefaultOperationFee(operation);
    return({
      fee: '0',
      feeKta: defaultFee,
      loading: false,
      error: null,
      summary: null
    } satisfies OperationFeeResult);
  };

  if (operation === 'send' || operation === 'distribute') {
    return(getDefaultFee());
  }

  try {
    // Use circuit breaker and throttling to prevent resource exhaustion
    return(await EnhancedNetworkErrorHandler.executeWithProtection(
      async () => {
        await warmupClient(client);
        const builder = client.initBuilder();
        const signerAccount = client.signer ?? undefined;

        switch (operation) {
          case 'mint': {
            if (amount === undefined) {throw(new Error('Amount is required for mint operation'));}
            if (!tokenAccount) {throw(new Error('Token account is required for mint operation'));}
            builder.updateAccounts({ account: tokenAccount, ...(signerAccount ? { signer: signerAccount } : {}) });
            builder.modifyTokenSupply(amount, { account: tokenAccount, signer: signerAccount });
            break;
          }
          case 'burn': {
            if (amount === undefined) {throw(new Error('Amount is required for burn operation'));}
            if (!tokenAccount) {throw(new Error('Token account is required for burn operation'));}
            builder.updateAccounts({ account: tokenAccount, ...(signerAccount ? { signer: signerAccount } : {}) });
            builder.modifyTokenSupply(-amount, { account: tokenAccount, signer: signerAccount });
            break;
          }
          case 'setInfo': {
            if (!tokenAccount) {throw(new Error('Token account is required for setInfo operation'));}
            builder.updateAccounts({ account: tokenAccount, ...(signerAccount ? { signer: signerAccount } : {}) });
            let defaultPermission;
            if (accessMode === 'public') {defaultPermission = new Permissions(['ACCESS']);}
            else if (accessMode === 'private') {defaultPermission = new Permissions([]);}
            else {defaultPermission = await fetchAccountDefaultPermissions(client, tokenAccount);}
            builder.setInfo({ name: 'TOKEN_UPDATE_PLACEHOLDER', description: 'Temporary description for fee calculation', metadata: '', defaultPermission }, { account: tokenAccount, signer: signerAccount });
            break;
          }
          case 'updatePermissions': {
            if (!targetAccount) {throw(new Error('Target account is required for updatePermissions operation'));}
            if (!tokenAccount) {throw(new Error('Token account is required for updatePermissions operation'));}
            const signerForPermissions = signerAccount ?? client.signer;
            builder.updateAccounts({ account: tokenAccount, ...(signerForPermissions ? { signer: signerForPermissions } : {}) });
            const targetAccountObj = Account.fromPublicKeyString(targetAccount);
            const permissionsList = permissions && permissions.length > 0 ? permissions : ['ACCESS'];
            const method = adjustMethod ?? KeetaNet.lib.Block.AdjustMethod.ADD;
            builder.updatePermissions(targetAccountObj, new Permissions(permissionsList as PermissionFlagNames), tokenAccount, method, { account: tokenAccount, ...(signerForPermissions ? { signer: signerForPermissions } : {}) });
            break;
          }
          case 'createToken': {
            const accountContext = client.account;
            if (!accountContext) {throw(new Error('Client account is required for createToken operation'));}
            const ownerAccount = signerAccount ?? assertSignerAccount(accountContext);
            builder.updateAccounts({ account: ownerAccount, signer: ownerAccount });
            const pendingToken = builder.generateIdentifier(KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN, { account: ownerAccount, signer: ownerAccount });
            await builder.computeBlocks();
            const defaultPermission = accessMode === 'private' ? new Permissions([]) : new Permissions(['ACCESS']);
            const placeholderMetadata = encodeBase64(JSON.stringify({ displayName: 'TOKEN_CREATE_PLACEHOLDER', symbol: 'TKN', decimalPlaces: 8, accessMode: accessMode ?? 'public', algorithm: 'TOKEN' }));
            builder.setInfo({ name: 'TOKEN_CREATE_PLACEHOLDER', description: 'Temporary token creation for fee calculation', metadata: placeholderMetadata, defaultPermission }, { account: pendingToken.account, signer: ownerAccount });
            if (amount !== undefined && amount > 0n) {builder.modifyTokenSupply(amount, { account: pendingToken.account, signer: ownerAccount });}
            builder.updatePermissions(ownerAccount, new Permissions(['OWNER', 'ADMIN', 'UPDATE_INFO', 'TOKEN_ADMIN_MODIFY_BALANCE']), undefined, undefined, { account: pendingToken.account, signer: ownerAccount });
            break;
          }
          default:
            throw(new Error(`Unsupported operation: ${operation}`));
        }

        const fee = await quoteBuilderFee(client, builder);

        let feeKta = '0';
        let summary: BuilderNetworkFeeSummary | null = null;
        const baseToken = client.baseToken;
        if (baseToken) {
          const baseTokenAddress = (baseToken.publicKeyString?.toString?.() as string | undefined) ?? (baseToken.publicKeyString?.get?.() as string | undefined) ?? '';
          let rawMetadata: string | undefined;
          try {
            const tokenState = await client.state({ account: baseToken });
            rawMetadata = typeof tokenState.info?.metadata === 'string' ? tokenState.info.metadata : undefined;
          } catch {
            rawMetadata = undefined;
          }
          const processed = await processTokenMetadata(baseTokenAddress, rawMetadata, undefined, baseTokenAddress);
          const decimals = typeof processed.decimals === 'number' && processed.decimals >= 0 ? processed.decimals : 0;
          const fieldType: TokenFieldType = processed.fieldType || (processed.isBaseToken ? 'decimalPlaces' : 'decimals');
          const ticker = processed.ticker || (processed.isBaseToken ? 'KTA' : '');
          const formatted = formatTokenAmountWithCommas(fee, decimals, fieldType);
          feeKta = `${formatted} ${ticker}`.trim();
          summary = {
            amount: fee.toString(),
            formatted,
            token: baseTokenAddress || null,
            decimals,
            fieldType,
            ticker
          } satisfies BuilderNetworkFeeSummary;
        } else {
          feeKta = fee.toString();
        }

        return({ fee: fee.toString(), feeKta, loading: false, error: null, summary } satisfies OperationFeeResult);
      },
      getDefaultFee,
      `calculateOperationFee-${operation}`
    ));

  } catch {
    return(getDefaultFee());
  }
}

/**
 * Get a default fee for operations when calculation fails
 */
export function getDefaultOperationFee(
  _operation: 'mint' | 'burn' | 'distribute' | 'send' | 'setInfo' | 'updatePermissions' | 'createToken'
): string {
  // Neutral default without hardcoded base token formatting
  return('0');
}
