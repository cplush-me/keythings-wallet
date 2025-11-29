import type * as KeetaNet from '@keetanetwork/keetanet-client';
import { encodeBase64 } from './base64';
import { ensureDefaultPermission, toOptionalBaseFlagNames } from './permissions-utils';
import { assertCanUpdateTokenInfo } from './token-permissions';
import { assertSignerAccount, type TokenAddress } from './keeta-account-types';
import { extractPublishIdentifier } from './token-access-control';
import { secureLogger } from './secure-logger';
import { parseMetadata } from './keeta-amount-utils';
import { z } from 'zod';

/**
 * Parsed token metadata structure.
 * Uses 'ticker' to align with Keeta SDK naming convention.
 */
export type ParsedTokenMetadata = {
  displayName?: string;
  /** Token ticker/symbol - aligned with SDK naming */
  ticker?: string;
  decimalPlaces?: number;
  accessMode?: 'private' | 'public';
  [key: string]: unknown;
};

const ParsedTokenMetadataSchema: z.ZodType<ParsedTokenMetadata> = z.object({
  displayName: z.string().optional(),
  ticker: z.string().optional(),
  decimalPlaces: z.number().int().optional(),
  accessMode: z.enum(['private', 'public']).optional()
}).catchall(z.unknown());

export function parseTokenMetadata(metadataBase64?: string | null): ParsedTokenMetadata | null {
  const metadataRecord = parseMetadata(metadataBase64 ?? undefined);
  if (!metadataRecord) {
    return(null);
  }

  const parsed = ParsedTokenMetadataSchema.safeParse(metadataRecord);
  if (!parsed.success) {
    return(null);
  }

  return(parsed.data);
}

/**
 * Update token display name and ticker.
 * @param params.ticker - Token ticker/symbol (aligned with SDK naming)
 */
export async function updateTokenInfo(params: {
  client: KeetaNet.UserClient;
  token: TokenAddress;
  adminAddress: string;
  name: string;
  ticker: string;
}): Promise<string> {
  const { client, token, adminAddress, name, ticker } = params;

  await assertCanUpdateTokenInfo({ client, token, adminAddress });

  const builder = client.initBuilder();

  // CRITICAL: Update accounts context to establish proper permission checks
  const signerAccount = assertSignerAccount(client.account);
  builder.updateAccounts({ signer: signerAccount, account: client.account });

  let accountState: Awaited<ReturnType<KeetaNet.UserClient['state']>> | null = null;
  try {
    accountState = await client.state({ account: token });
  } catch (error) {
    secureLogger.warn('Could not load token state, continuing with defaults:', error);
  }

  // Preserve existing metadata payload so we do not lose decimals/access mode
  let metadata: ParsedTokenMetadata = {};
  if (accountState?.info?.metadata) {
    const decoded = parseTokenMetadata(accountState.info.metadata);
    if (decoded) {
      metadata = decoded;
    }
  }

  const mergedMetadata: ParsedTokenMetadata = {
    ...metadata,
    displayName: name,
    ticker
  };

  const metadataBase64 = encodeBase64(JSON.stringify(mergedMetadata));

  // Preserve existing default permissions (required by Keeta for identifier accounts)
  const flags: string[] | undefined = accountState?.info?.defaultPermission?.base?.flags;
  const defaultPerm = ensureDefaultPermission(
    Array.isArray(flags) ? toOptionalBaseFlagNames(flags) : undefined
  );

  // Use ticker for on-chain name (short identifier); description holds the long name
  builder.setInfo(
    {
      name: ticker,
      description: name,
      metadata: metadataBase64,
      defaultPermission: defaultPerm
    },
    { account: token }
  );

  await builder.computeBlocks();
  const publishResult = await client.publishBuilder(builder);
  return(extractPublishIdentifier(publishResult));
}
