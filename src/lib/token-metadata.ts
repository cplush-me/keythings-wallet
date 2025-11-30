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
 * Parsed token metadata structure - V2 aligned with KeetaNet SDK.
 * Uses 'name' for display name and 'ticker' for symbol.
 * Icons: SVG preferred (iconSvg), raster fallback (icon/iconType).
 */
export type ParsedTokenMetadata = {
  /** Schema version */
  v?: '2';
  /** Display name (long form) - V2 uses 'name' not 'displayName' */
  name?: string;
  /** Token ticker/symbol - aligned with SDK naming */
  ticker?: string;
  /** Number of decimal places */
  decimalPlaces?: number;
  /** Access mode */
  accessMode?: 'private' | 'public';
  /** SVG icon string (preferred - vector, scalable, most efficient) */
  iconSvg?: string;
  /** Base64-encoded raster icon (fallback for complex images) */
  icon?: string;
  /** Icon MIME type for raster icon */
  iconType?: string;
  [key: string]: unknown;
};

const ParsedTokenMetadataSchema: z.ZodType<ParsedTokenMetadata> = z.object({
  v: z.literal('2').optional(),
  name: z.string().optional(),
  ticker: z.string().optional(),
  decimalPlaces: z.number().int().optional(),
  accessMode: z.enum(['private', 'public']).optional(),
  iconSvg: z.string().optional(),
  icon: z.string().optional(),
  iconType: z.string().optional()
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

  // V2: Use 'name' field (not 'displayName') for display name
  const mergedMetadata: ParsedTokenMetadata = {
    ...metadata,
    v: '2',
    name,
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
