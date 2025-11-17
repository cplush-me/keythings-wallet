import * as KeetaNet from '@keetanetwork/keetanet-client';
import { encodeBase64 } from './base64';
import { assertSignerAccount } from './keeta-account-types';

export const TOKEN_CREATION_MINTING_FEE_AMOUNT = 1000000000n; // 1 KTA (1 billion nanoKTA)
export const TOKEN_CREATION_MINTING_FEE_RECIPIENT = KeetaNet.lib.Account.fromPublicKeyString(
  'keeta_aab54c5hvzaam3d47sqk36p2nskzenlnyz5mbwehzqkv33emcphtcurc65fcw4a',
);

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
  version: '1.0';
  icon: {
    type: 'image';
    imageData: string;
    format: 'base64';
    mimeType: string;
    size?: number;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface CreateTokenParams {
  client: KeetaNet.UserClient;
  adminAddress?: string;
  name: string;
  initialSupply: bigint;
  symbol?: string;
  decimals?: number;
  accessMode?: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
  kisMetadata?: TokenCreationKisMetadata;
}

const MAX_METADATA_SIZE = 5464;

function ensureMetadataSize(metadata: Record<string, unknown>): string {
  const metadataJson = JSON.stringify(metadata);
  const metadataBase64 = encodeBase64(metadataJson);

  if (metadataBase64.length > MAX_METADATA_SIZE) {
    throw new Error(
      `Metadata too large (${metadataBase64.length} chars), exceeds Keeta limit of ${MAX_METADATA_SIZE}`,
    );
  }

  return metadataBase64;
}

function buildMetadata(params: {
  name: string;
  symbol: string;
  decimals: number;
  accessMode: TokenCreationAccessMode;
  icon?: TokenCreationIconData;
  kisMetadata?: TokenCreationKisMetadata;
}): { metadataBase64: string; metadata: Record<string, unknown> } {
  const { name, symbol, decimals, accessMode, icon, kisMetadata } = params;

  const metadata: Record<string, unknown> = {
    displayName: name,
    symbol,
    decimalPlaces: decimals,
    accessMode,
    algorithm: 'TOKEN',
  };

  if (kisMetadata) {
    metadata.kis = kisMetadata;
  }

  if (icon?.type === 'image' && icon.imageData) {
    const existingKis = metadata.kis as TokenCreationKisMetadata | undefined;
    if (existingKis?.icon?.imageData) {
      // Respect caller-supplied KIS payloads (already validated in UI layer)
      const metadataBase64 = ensureMetadataSize(metadata);
      return { metadataBase64, metadata };
    }

    const dataUrl = icon.imageData;
    if (!dataUrl.startsWith('data:')) {
      throw new Error('Icon data must be a data URL');
    }

    const [, base64Part] = dataUrl.split(',', 2);
    if (!base64Part) {
      throw new Error('Invalid icon data');
    }

    const mimeSegment = dataUrl.split(';', 1)[0];
    const mimeType = mimeSegment.split(':')[1] || 'image/png';

    metadata.kis = {
      version: '1.0',
      icon: {
        type: 'image',
        imageData: base64Part,
        format: 'base64',
        mimeType,
        size: base64Part.length,
      },
    } satisfies TokenCreationKisMetadata;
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
    symbol,
    decimals = 8,
    accessMode = 'public',
    icon,
    kisMetadata,
  } = params;

  const ownerAccount = assertSignerAccount(client.account);

  const builder = client.initBuilder();

  // CRITICAL: Update accounts context to establish proper permission checks
  builder.updateAccounts({ signer: ownerAccount, account: ownerAccount });

  const pendingToken = builder.generateIdentifier(
    KeetaNet.lib.Account.AccountKeyAlgorithm.TOKEN,
    { account: ownerAccount, signer: ownerAccount },
  );

  await builder.computeBlocks();

  const tokenSymbol = symbol || name;
  const { metadataBase64 } = buildMetadata({
    name,
    symbol: tokenSymbol,
    decimals,
    accessMode,
    icon,
    kisMetadata,
  });

  const defaultPermissions = accessMode === 'private'
    ? new KeetaNet.lib.Permissions([])
    : new KeetaNet.lib.Permissions(['ACCESS']);

  builder.setInfo(
    {
      name: tokenSymbol || name,
      description: name,
      metadata: metadataBase64,
      defaultPermission: defaultPermissions,
    },
    { account: pendingToken.account },
  );

  const tokenAddress = KeetaNet.lib.Account.toPublicKeyString(pendingToken.account);

  const supply = typeof initialSupply === 'bigint' ? initialSupply : BigInt(initialSupply);
  builder.modifyTokenSupply(supply, { account: pendingToken.account });

  if (!client.baseToken) {
    throw new Error('Base token is required to pay the token minting fee.');
  }

  builder.send(TOKEN_CREATION_MINTING_FEE_RECIPIENT, TOKEN_CREATION_MINTING_FEE_AMOUNT, client.baseToken);

  // Resolve creator/admin principal: prefer provided adminAddress, otherwise use ownerAccount
  const creatorAccount = adminAddress && adminAddress.length > 0
    ? await KeetaNet.lib.Account.fromPublicKeyString(adminAddress)
    : ownerAccount;

  builder.updatePermissions(
    creatorAccount,
    new KeetaNet.lib.Permissions(['OWNER', 'ADMIN', 'UPDATE_INFO', 'TOKEN_ADMIN_MODIFY_BALANCE']),
    undefined,
    undefined,
    { account: pendingToken.account },
  );

  await client.publishBuilder(builder);
  return tokenAddress;
}
