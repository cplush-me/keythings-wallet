import * as KeetaNet from '@keetanetwork/keetanet-client';
import { encodeBase64 } from './base64';
import { assertSignerAccount } from './keeta-account-types';

export type TokenCreationAccessMode = 'private' | 'public';

export interface TokenCreationIconData {
  type?: 'letter' | 'image';
  letter?: string;
  bgColor?: string;
  textColor?: string;
  shape?: 'circle' | 'square';
  imageData?: string;
  [key: string]: unknown;
}

export interface TokenCreationKisMetadata {
  v: '2';
  icon?: string;
  iconType?: string;
  [key: string]: unknown;
}

/**
 * Parameters for creating a new token.
 * Uses 'ticker' to align with Keeta SDK naming convention.
 */
export interface CreateTokenParams {
  client: KeetaNet.UserClient;
  adminAddress?: string;
  name: string;
  initialSupply: bigint;
  /** Token ticker - aligned with SDK naming (use this instead of 'symbol') */
  ticker?: string;
  decimalPlaces?: number;
  accessMode?: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
  kisMetadata?: TokenCreationKisMetadata;
}

const MAX_METADATA_SIZE = 5464;

function ensureMetadataSize(metadata: { [key: string]: unknown }): string {
  const metadataJson = JSON.stringify(metadata);
  const metadataBase64 = encodeBase64(metadataJson);

  if (metadataBase64.length > MAX_METADATA_SIZE) {
    throw (new Error(
      `Metadata too large (${metadataBase64.length} chars), exceeds Keeta limit of ${MAX_METADATA_SIZE}`
    ));
  }

  return (metadataBase64);
}

function buildMetadata(params: {
  ticker: string;
  decimalPlaces: number;
  accessMode: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
  kisMetadata?: TokenCreationKisMetadata;
}): { metadataBase64: string; metadata: { [key: string]: unknown } } {
  const { ticker, decimalPlaces, accessMode, icon, kisMetadata } = params;

  // Metadata structure V2 (Standardized):
  // - ticker: Short symbol/ticker (e.g., "BTC")
  // - decimalPlaces: Number of decimal places (number type)
  // - accessMode: 'public' or 'private'
  // - v: '2' (Schema version)
  // - icon: Base64 string of the image (flattened)
  // - iconType: MIME type (e.g., 'image/webp')
  const metadata: { [key: string]: unknown } = {
    ticker,
    decimalPlaces, // Ensure this is a number
    accessMode,
    v: '2'
  };

  // Handle icon data - Flattened for V2
  if (icon?.type === 'image' && icon.imageData) {
    const dataUrl = icon.imageData;

    // Check if it's already just base64 or a data URL
    let base64Part = dataUrl;
    let mimeType = 'image/webp'; // Default to webp for V2

    if (dataUrl.startsWith('data:')) {
      const parts = dataUrl.split(',', 2);
      base64Part = parts[1];
      const mimeSegment = dataUrl.split(';', 1)[0];
      mimeType = mimeSegment.split(':')[1] || 'image/webp';
    }

    metadata.icon = base64Part;
    metadata.iconType = mimeType;
  } else if (kisMetadata) {
    // Legacy support: If V1 KIS metadata is passed, flatten it to V2
    // Check if it's V1 structure
    const v1Kis = kisMetadata as unknown as { icon?: { imageData?: string; mimeType?: string } | string; iconType?: string };
    if (v1Kis.icon && typeof v1Kis.icon !== 'string' && v1Kis.icon.imageData) {
      metadata.icon = v1Kis.icon.imageData;
      metadata.iconType = v1Kis.icon.mimeType || 'image/webp';
    } else if (v1Kis.icon && typeof v1Kis.icon === 'string') {
      // Already V2-like
      metadata.icon = v1Kis.icon;
      metadata.iconType = v1Kis.iconType || 'image/webp';
    }
  }

  const metadataBase64 = ensureMetadataSize(metadata);
  return { metadataBase64, metadata };
}

export async function createTokenWithMetadata(params: CreateTokenParams): Promise<string> {
  const {
    client,
    adminAddress,
    name,
    initialSupply,
    ticker,
    decimalPlaces = 8,
    accessMode = 'public',
    icon,
    kisMetadata
  } = params;

  // eslint-disable-next-line no-console
  console.log('createTokenWithMetadata called');
  const ownerAccount = assertSignerAccount(client.account);

  // Validate adminAddress if provided
  if (adminAddress && adminAddress.length > 0) {
    try {
      // Validate that the adminAddress is a valid Keeta account address
      KeetaNet.lib.Account.fromPublicKeyString(adminAddress);
    } catch {
      throw new Error(`Invalid adminAddress: ${adminAddress}. Must be a valid Keeta account address.`);
    }
  }

  const builder = client.initBuilder();

  // CRITICAL: Update accounts context to establish proper permission checks
  builder.updateAccounts({ signer: ownerAccount, account: ownerAccount });

  const pendingToken = builder.generateIdentifier(
    KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN,
    { account: ownerAccount, signer: ownerAccount }
  );

  // eslint-disable-next-line no-console
  console.log('Computing blocks...');
  await builder.computeBlocks();

  const tokenTicker = ticker ?? name;
  // eslint-disable-next-line no-console
  console.log('Building metadata...');
  const { metadataBase64 } = buildMetadata({
    ticker: tokenTicker,
    decimalPlaces,
    accessMode,
    icon,
    kisMetadata
  });
  // eslint-disable-next-line no-console
  console.log('Metadata built, size:', metadataBase64.length);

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

  // eslint-disable-next-line no-console
  console.log('Publishing builder...');
  await client.publishBuilder(builder);
  // eslint-disable-next-line no-console
  console.log('Builder published, token address:', tokenAddress);
  return tokenAddress;
}
