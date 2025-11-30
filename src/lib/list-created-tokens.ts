import type * as KeetaNet from '@keetanetwork/keetanet-client';
import {
  extractDecimalsAndFieldTypeFromMetadata,
  getTokenAccessModeFromMetadata,
  getTokenDisplayName,
  getTokenTicker
} from './keeta-amount-utils';
import type { TokenInfo } from '~/types/token';
import { secureLogger } from './secure-logger';

// Snapshot of the shape returned by the experimental listACLsByPrincipalWithInfo
// SDK method. We keep the structure explicit here so downstream helpers do not
// rely on `any` while we work with the SDK team on an official typed surface.
type ACLWithInfoRow = {
  entity: {
    isToken: () => boolean;
    publicKeyString: { get: () => string };
  };
  info: {
    name?: string;
    supply?: bigint;
    metadata?: string;
    description?: string;
  };
  balances: {
    token: { publicKeyString: { get: () => string } };
    balance: bigint;
  }[];
  permissions?: {
    base?: {
      flags?: string[];
    };
  };
};

type PrincipalWithInfoClient = KeetaNet.UserClient & {
  listACLsByPrincipalWithInfo?: (account: string) => Promise<ACLWithInfoRow[]>;
};

export async function listCreatedTokens(client: KeetaNet.UserClient, accountAddress: string): Promise<TokenInfo[]> {
  const lowLevelClient = client as PrincipalWithInfoClient;

  if (!lowLevelClient.listACLsByPrincipalWithInfo) {
    secureLogger.warn('listACLsByPrincipalWithInfo not available on client; returning empty list.');
    return ([]);
  }

  const rows = await lowLevelClient.listACLsByPrincipalWithInfo(accountAddress);

  return (rows
    .filter((row) => row.entity.isToken())
    .map((row) => {
      const address = row.entity.publicKeyString.get();
      const supply = row.info.supply ?? 0n;
      const held = row.balances.find((b) => b.token.publicKeyString.get() === address)?.balance ?? 0n;


      const metadata = row.info.metadata;
      const { decimalPlaces, fieldType } = extractDecimalsAndFieldTypeFromMetadata(metadata);

      const rawDisplayName = getTokenDisplayName(metadata);
      // SDK pattern: info.name = ticker, info.description = full display name (see token-metadata.ts:114)
      const fallbackName = row.info.description;
      let displayName =
        typeof rawDisplayName === 'string' && rawDisplayName.length > 0
          ? rawDisplayName
          : (typeof fallbackName === 'string' && fallbackName.length > 0 ? fallbackName : '');
      let ticker = getTokenTicker(metadata) || row.info.name || displayName || '';

      if (!displayName) {
        displayName = `Token ${address.slice(0, 8)}...`;
      }

      if (!ticker) {
        ticker = displayName;
      }

      const accessMode = getTokenAccessModeFromMetadata(metadata) ?? 'public';

      const adminCount = row.permissions?.base?.flags?.includes('ADMIN') ? 1 : (row.permissions === undefined ? 1 : 0);


      return ({
        name: displayName,
        address,
        supply,
        distributed: supply - held,
        ticker,
        admins: adminCount,
        decimalPlaces,
        fieldType,
        accessMode,
        metadata: row.info.metadata
      } satisfies TokenInfo);
    }));
}
