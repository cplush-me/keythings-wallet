import type * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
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
const ACLWithInfoRowSchema = z.object({
  entity: z.object({
    isToken: z.function(),
    publicKeyString: z.object({
      get: z.function()
    })
  }),
  info: z.object({
    name: z.string().optional(),
    supply: z.bigint().optional(),
    metadata: z.string().optional(),
    description: z.string().optional()
  }),
  balances: z.array(z.object({
    token: z.object({
      publicKeyString: z.object({
        get: z.function()
      })
    }),
    balance: z.bigint()
  })),
  permissions: z.object({
    base: z.object({
      flags: z.array(z.string()).optional()
    }).optional()
  }).optional()
});

export async function listCreatedTokens(client: KeetaNet.UserClient, accountAddress: string): Promise<TokenInfo[]> {
  const lowLevelClient = client as KeetaNet.UserClient & {
    listACLsByPrincipalWithInfo?: (account: string) => Promise<unknown[]>;
  };

  if (!lowLevelClient.listACLsByPrincipalWithInfo) {
    secureLogger.warn('listACLsByPrincipalWithInfo not available on client; returning empty list.');
    return([]);
  }

  const rawRows = await lowLevelClient.listACLsByPrincipalWithInfo(accountAddress);
  const rowsParse = z.array(ACLWithInfoRowSchema).safeParse(rawRows);

  if (!rowsParse.success) {
    secureLogger.error('Failed to parse ACL rows:', rowsParse.error);
    return([]);
  }

  const rows = rowsParse.data;

  return(rows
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
      let ticker = getTokenTicker(metadata) ?? row.info.name ?? displayName ?? '';

      if (!displayName) {
        displayName = `Token ${(address as string).slice(0, 8)}...`;
      }

      if (!ticker) {
        ticker = displayName;
      }

      const accessMode = getTokenAccessModeFromMetadata(metadata) ?? 'public';

      const adminCount = row.permissions?.base?.flags?.includes('ADMIN') ? 1 : (row.permissions === undefined ? 1 : 0);

      const tokenInfo: TokenInfo = {
        name: displayName,
        address: address as string,
        supply,
        distributed: supply - held,
        ticker,
        admins: adminCount,
        decimalPlaces,
        fieldType,
        accessMode,
        metadata: row.info.metadata
      };

      return(tokenInfo);
    }));
}
