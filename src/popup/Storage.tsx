import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Database, ExternalLink, FileText } from 'lucide-react';
import { z } from 'zod';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { SkeletonCard } from './components/SkeletonCard';
import { decodeBase64 } from '../lib/base64';
import { safeParseJsonSimple } from '../lib/safe-json';
import * as KeetaNet from '@keetanetwork/keetanet-client';

type StorageRow = {
  address: string;
  name?: string;
  description?: string;
  metadata?: string;
  permissions?: {
    allowDeposits?: boolean;
    allowHolding?: boolean;
  };
};

type StorageACLWithInfoRow = {
  entity: {
    isStorage: () => boolean;
    publicKeyString: { get: () => string };
  };
  info?: {
    name?: string;
    description?: string;
    metadata?: string;
  };
  permissions?: {
    base?: {
      flags?: string[];
    };
  };
};

type ClientWithStorageInfo = {
  listACLsByPrincipalWithInfo?: (account: string) => Promise<StorageACLWithInfoRow[]>;
};

const Storage = React.memo(function Storage() {
  const { client, account, network } = useUserClient();
  const [storageAccounts, setStorageAccounts] = useState<StorageRow[]>([]);
  const [loading, setLoading] = useState(false);
  const storageCacheRef = useRef<Map<string, StorageRow[]>>(new Map());
  const accountAddress = account?.publicKeyString?.toString?.() ?? '';
  const cacheKey = accountAddress ? `${network}:${accountAddress}` : null;

  const StorageInfoSchema = useMemo(
    () =>
      z
        .object({
          name: z.string().optional(),
          description: z.string().optional(),
          metadata: z.string().optional()
        })
        .passthrough(),
    []
  );

  const isPrintable = useCallback((value: string): boolean => {
    for (const char of value) {
      const code = char.charCodeAt(0);
      if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
        return false;
      }
    }
    return true;
  }, []);

  const deriveMetadata = useCallback(
    (raw?: string): string | undefined => {
      if (!raw || typeof raw !== 'string') {
        return undefined;
      }
      const trimmed = raw.trim();
      if (!trimmed) {
        return undefined;
      }

      const looksLikeJson = (value: string): boolean => {
        const candidate = value.trim();
        if (!candidate) {
          return false;
        }
        const first = candidate[0];
        if (first === '{' || first === '[' || first === '"') {
          return true;
        }
        // Simple numeric JSON detection (e.g. "123", "-10.5")
        return/^[+-]?[0-9.eE\s]+$/.test(candidate);
      };

      const tryParse = (value: string): string | undefined => {
        if (!looksLikeJson(value)) {
          return undefined;
        }
        const parsed = safeParseJsonSimple(value);
        if (typeof parsed === 'string') {
          return parsed;
        }
        if (parsed && typeof parsed === 'object') {
          return JSON.stringify(parsed);
        }
        return undefined;
      };

      const decoded = (() => {
        try {
          return decodeBase64(trimmed);
        } catch {
          return undefined;
        }
      })();

      const decodedJson = decoded ? tryParse(decoded) : undefined;
      if (decodedJson) {
        return decodedJson;
      }

      if (decoded && decoded !== trimmed && isPrintable(decoded)) {
        return decoded;
      }

      const parsed = tryParse(trimmed);
      return parsed ?? trimmed;
    },
    [isPrintable]
  );

  // Load storage accounts
  const loadStorageAccounts = useCallback(async ({ force }: { force?: boolean } = {}) => {
    if (!client || !cacheKey) {
      setStorageAccounts([]);
      return;
    }

    if (!force) {
      const cachedRows = storageCacheRef.current.get(cacheKey);
      if (cachedRows) {
        setStorageAccounts(cachedRows);
        return;
      }
    }

    try {
      setLoading(true);
      secureLogger.debug('Loading storage accounts from ACLs');

      const lowLevel = client as typeof client & ClientWithStorageInfo;
      const accountAddress = account?.publicKeyString?.toString?.();

      let storageRows: StorageRow[];

      if (lowLevel.listACLsByPrincipalWithInfo && accountAddress) {
        try {
          const method = lowLevel.listACLsByPrincipalWithInfo;
          if (typeof method !== 'function') {
            secureLogger.warn('listACLsByPrincipalWithInfo is not a function in Storage; returning empty list.');
            storageRows = [];
          } else {
            const rows = await method.call(lowLevel, accountAddress);
            storageRows = rows
              .filter((row) => {
                try {
                  // Ensure isStorage is called with proper context
                  const isStorageMethod = row.entity?.isStorage;
                  if (typeof isStorageMethod !== 'function') {
                    return false;
                  }
                  return isStorageMethod.call(row.entity);
                } catch {
                  return false;
                }
              })
              .map((acl) => {
                const entityAddress = acl.entity?.publicKeyString?.get?.() ?? '';
                const permissionFlags = Array.isArray(acl.permissions?.base?.flags)
                  ? acl.permissions?.base?.flags
                  : [];

                const parsedInfo = StorageInfoSchema.safeParse(acl.info ?? {});
                const info = parsedInfo.success ? parsedInfo.data : {};

                const infoName = info.name?.trim?.() ?? '';
                const infoDescription = info.description?.trim?.() ?? '';
                const displayName = infoDescription || infoName;
                const description = infoDescription || infoName;
                const metadata = deriveMetadata(info.metadata);

                return{
                  address: entityAddress,
                  name: displayName,
                  description,
                  metadata,
                  permissions: {
                    allowDeposits: permissionFlags.includes('STORAGE_DEPOSIT'),
                    allowHolding: permissionFlags.includes('STORAGE_CAN_HOLD')
                  }
                } satisfies StorageRow;
              });
          }
        } catch (error) {
          secureLogger.error('Storage.listACLsByPrincipalWithInfo failed:', {
            name: error instanceof Error ? error.name : 'UnknownError',
            message: error instanceof Error ? error.message : String(error)
          });
          storageRows = [];
        }
      } else {
        const acls = await client.listACLsByPrincipal();
        const storageACLs = acls.filter((acl) => {
          try {
            return typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false;
          } catch {
            return false;
          }
        });

        storageRows = storageACLs.map((acl) => {
          const entityAddress =
            acl.entity?.publicKeyString?.toString?.() || acl.entity?.toString?.() || String(acl.entity || '');

          const permissionFlags = Array.isArray(acl.permissions?.base?.flags)
            ? acl.permissions?.base?.flags
            : [];

          const rawInfo =
            (typeof acl.entity === 'object' && acl.entity && 'info' in acl.entity
              ? (acl.entity as { info?: unknown }).info
              : undefined) ?? {};

          const parsedInfo = StorageInfoSchema.safeParse(rawInfo);
          const info = parsedInfo.success ? parsedInfo.data : {};

          const infoName =
            (info.name && typeof info.name === 'string' && info.name.trim()) ||
            (typeof (rawInfo as { name?: unknown }).name === 'string'
              ? ((rawInfo as { name?: string }).name?.trim() ?? '')
              : '');

          const infoDescription =
            (info.description && typeof info.description === 'string' && info.description.trim()) ||
            (typeof (rawInfo as { description?: unknown }).description === 'string'
              ? ((rawInfo as { description?: string }).description?.trim() ?? '')
              : '');

          const displayName = infoDescription || infoName;
          const description = infoDescription || infoName;
          const metadata = deriveMetadata(info.metadata);

          return{
            address: entityAddress,
            name: displayName,
            description,
            metadata,
            permissions: {
              allowDeposits: permissionFlags.includes('STORAGE_DEPOSIT'),
              allowHolding: permissionFlags.includes('STORAGE_CAN_HOLD')
            }
          } satisfies StorageRow;
        });
      }

      // Hydrate missing info via state() when info is absent from ACLs
      const rowsNeedingInfo = storageRows.filter((row) => !(row.name || row.description));
      if (rowsNeedingInfo.length > 0 && typeof client.state === 'function') {
        const enriched = await Promise.allSettled(
          storageRows.map(async (row) => {
            if (row.name || row.description) {
              return row;
            }

            try {
              const accountRef = KeetaNet.lib.Account.fromPublicKeyString(row.address);
              const state = await client.state({ account: accountRef });
              const info = (state as { info?: { name?: string; description?: string; metadata?: string }}).info;
              const name = info?.description?.trim?.() || info?.name?.trim?.() || row.name;
              const description = info?.description?.trim?.() || info?.name?.trim?.() || row.description;
              const metadata = row.metadata ?? deriveMetadata(info?.metadata);
              return{ ...row, name, description, metadata };
            } catch (error) {
              secureLogger.warn('Storage: failed to hydrate info from state', { address: row.address, error });
              return row;
            }
          })
        );

        storageRows = enriched
          .map((result, index) => (result.status === 'fulfilled' ? result.value : storageRows[index]))
          .filter(Boolean) as StorageRow[];
      }

      secureLogger.info('Loaded storage accounts', { count: storageRows.length });
      storageCacheRef.current.set(cacheKey, storageRows);
      setStorageAccounts(storageRows);
    } catch (error) {
      secureLogger.error('Failed to load storage accounts:', error);
      setStorageAccounts([]);
    } finally {
      setLoading(false);
    }
  }, [StorageInfoSchema, account?.publicKeyString, cacheKey, client, deriveMetadata]);

  useEffect(() => {
    void loadStorageAccounts();
  }, [loadStorageAccounts]);

  const explorerBase = useMemo(() => {
    return network === 'main'
      ? 'https://explorer.keeta.com/account/'
      : 'https://explorer.test.keeta.com/account/';
  }, [network]);

  const StorageCardSkeleton: React.FC = () => (
    <SkeletonCard
      className="token-card"
      iconSkeleton={true}
      metaSkeletons={2}
      amountSkeleton={false}
    />
  );

  const renderStorageCard = useCallback((storage: StorageRow) => {
    return(
      <div key={storage.address} className="token-card">
        <div className="token-card-icon">
          <Database className="h-4 w-4 token-card-icon--storage" />
        </div>

        <div className="token-card-meta token-card-meta--storage">
          <div className="token-card-name">{storage.name || 'Storage Account'}</div>
          {storage.description && (
            <div className="token-card-description">
              {storage.description}
            </div>
          )}
          <div className="token-card-permissions">
            {storage.permissions?.allowDeposits && (
              <span className="token-card-permission-tag">
                DEPOSIT
              </span>
            )}
            {storage.permissions?.allowHolding && (
              <span className="token-card-permission-tag">
                HOLD
              </span>
            )}
          </div>
        </div>

        <div className="token-card-amount">
          <a
            href={`${explorerBase}${storage.address}`}
            target="_blank"
            rel="noopener noreferrer"
            className="token-card-explorer-button"
            title="View storage details"
          >
            <ExternalLink className="h-4 w-4 token-card-explorer-icon" />
          </a>
        </div>
      </div>
    );
  }, [explorerBase]);

  const shouldShowSkeleton = loading && storageAccounts.length === 0;

  const skeletonItems = useMemo(() => {
    return Array.from({ length: 3 }, (_, i) => (
      <StorageCardSkeleton key={`skeleton-${i}`} />
    ));
  }, []);

  return(
    <div className="virtualized-card-list storage-container">
      <div
        className="activity-card-list"
        aria-live="polite"
      >
        {shouldShowSkeleton ? (
          skeletonItems
        ) : storageAccounts.length === 0 ? (
          <div className="virtual-table-empty">
            No storage accounts found. Enable trading on a dApp to create one.
          </div>
        ) : (
          storageAccounts.map((row) => renderStorageCard(row))
        )}
      </div>
    </div>
  );
});

export default Storage;
