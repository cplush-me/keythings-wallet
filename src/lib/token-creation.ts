import * as KeetaNet from '@keetanetwork/keetanet-client';
import { encodeBase64 } from './base64';
import { assertSignerAccount } from './keeta-account-types';
import { extractPublishIdentifier } from './token-access-control';
import type { TokenMetadataV2 } from '~/types/token';

export type TokenCreationAccessMode = 'private' | 'public';

export interface TokenCreationIconData {
  type?: 'letter' | 'image' | 'svg';
  letter?: string;
  bgColor?: string;
  textColor?: string;
  shape?: 'circle' | 'square';
  /** Base64 raster image data URL (for type='image') */
  imageData?: string;
  /** Raw SVG string (for type='svg') */
  svgData?: string;
  [key: string]: unknown;
}

// V1 KisMetadata type removed - V2 only

/**
 * Parameters for creating a new token.
 * Uses V2 metadata schema aligned 1:1 with KeetaNet SDK.
 */
export interface CreateTokenParams {
  client: KeetaNet.UserClient;
  adminAddress?: string;
  /** Display name (long form) - stored in AccountInfo.description and metadata.name */
  name: string;
  initialSupply: bigint;
  /** Token ticker - aligned with SDK naming (use this instead of 'symbol') */
  ticker?: string;
  decimalPlaces?: number;
  accessMode?: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
}

const MAX_METADATA_SIZE = 5464;

function ensureMetadataSize(metadata: TokenMetadataV2): string {
  const metadataJson = JSON.stringify(metadata);
  const metadataBase64 = encodeBase64(metadataJson);

  if (metadataBase64.length > MAX_METADATA_SIZE) {
    throw(new Error(
      `Metadata too large (${metadataBase64.length} chars), exceeds Keeta limit of ${MAX_METADATA_SIZE}`
    ));
  }

  return(metadataBase64);
}

/**
 * Build V2 metadata for token creation.
 * Strict V2 schema - no V1 fallbacks.
 */
function buildMetadata(params: {
  ticker: string;
  name?: string;
  decimalPlaces: number;
  accessMode: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
}): { metadataBase64: string; metadata: TokenMetadataV2 } {
  const { ticker, name, decimalPlaces, accessMode, icon } = params;

  // V2 Metadata Schema (aligned 1:1 with KeetaNet SDK):
  // - v: '2' (Schema version)
  // - ticker: Short symbol/ticker (e.g., "BTC") - SDK naming
  // - decimalPlaces: Number of decimal places (number type) - SDK naming
  // - accessMode: 'public' or 'private'
  // - name: Display name (optional)
  // - iconSvg: SVG string (preferred, most efficient)
  // - icon/iconType: Raster fallback (WebP/PNG)
  const metadata: TokenMetadataV2 = {
    v: '2',
    ticker,
    decimalPlaces,
    accessMode
  };

  // Include name if provided
  if (name) {
    metadata.name = name;
  }

  // Handle icon data - V2 supports SVG (preferred) or raster (fallback)
  if (icon?.type === 'svg' && icon.svgData) {
    // SVG icon (preferred - vector, scalable, most efficient)
    metadata.iconSvg = icon.svgData;
  } else if (icon?.type === 'image' && icon.imageData) {
    // Raster icon fallback
    const dataUrl = icon.imageData;

    // Extract base64 and MIME type from data URL or use raw base64
    let base64Part = dataUrl;
    let mimeType = 'image/webp'; // Default to webp for V2

    if (dataUrl.startsWith('data:')) {
      const parts = dataUrl.split(',', 2);
      base64Part = parts[1] || '';
      const mimeSegment = dataUrl.split(';', 1)[0];
      mimeType = mimeSegment.split(':')[1] || 'image/webp';
    }

    metadata.icon = base64Part;
    metadata.iconType = mimeType;
  }

  const metadataBase64 = ensureMetadataSize(metadata);
  return({ metadataBase64, metadata });
}

export async function createTokenWithMetadata(params: CreateTokenParams): Promise<{ tokenAddress: string; transactionHash: string }> {
  const {
    client,
    adminAddress,
    name,
    initialSupply,
    ticker,
    decimalPlaces = 8,
    accessMode = 'public',
    icon
  } = params;

  const ownerAccount = assertSignerAccount(client.account);

  // Validate adminAddress if provided
  if (adminAddress && adminAddress.length > 0) {
    try {
      // Validate that the adminAddress is a valid Keeta account address
      KeetaNet.lib.Account.fromPublicKeyString(adminAddress);
    } catch {
      throw(new Error(`Invalid adminAddress: ${adminAddress}. Must be a valid Keeta account address.`));
    }
  }

  const builder = client.initBuilder();

  // CRITICAL: Update accounts context to establish proper permission checks
  builder.updateAccounts({ signer: ownerAccount, account: ownerAccount });

  const pendingToken = builder.generateIdentifier(
    KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN,
    { account: ownerAccount, signer: ownerAccount }
  );

  await builder.computeBlocks();

  const tokenTicker = ticker ?? name;
  const { metadataBase64 } = buildMetadata({
    ticker: tokenTicker,
    name,
    decimalPlaces,
    accessMode,
    icon
  });

  const defaultPermissions = accessMode === 'private'
    ? new KeetaNet.lib.Permissions([])
    : new KeetaNet.lib.Permissions(['ACCESS']);

  builder.setInfo(
    {
      name: tokenTicker || name,
      description: name,
      metadata: metadataBase64,
      defaultPermission: defaultPermissions
    },
    { account: pendingToken.account }
  );

  const tokenAddress = KeetaNet.lib.Account.toPublicKeyString(pendingToken.account);

  const supply = typeof initialSupply === 'bigint' ? initialSupply : BigInt(initialSupply);
  builder.modifyTokenSupply(supply, { account: pendingToken.account });

  // Resolve creator/admin principal: prefer provided adminAddress, otherwise use ownerAccount
  const creatorAccount = adminAddress && adminAddress.length > 0
    ? KeetaNet.lib.Account.fromPublicKeyString(adminAddress)
    : ownerAccount;

  // Grant full token admin permissions following SDK standards
  // OWNER: Full control over the token
  // ADMIN: Administrative privileges
  // UPDATE_INFO: Can update token metadata
  // TOKEN_ADMIN_MODIFY_BALANCE: Can distribute tokens (modify individual balances)
  // TOKEN_ADMIN_SUPPLY: Can mint/burn tokens (modify total supply)
  builder.updatePermissions(
    creatorAccount,
    new KeetaNet.lib.Permissions([
      'OWNER',
      'ADMIN',
      'UPDATE_INFO',
      'TOKEN_ADMIN_MODIFY_BALANCE',
      'TOKEN_ADMIN_SUPPLY'
    ]),
    undefined,
    undefined,
    { account: pendingToken.account }
  );

  const publishResult = await client.publishBuilder(builder);
  const transactionHash = extractPublishIdentifier(publishResult);

  // Return both the token address and hash for optimistic updates
  return({
    tokenAddress,
    transactionHash
  });
}

