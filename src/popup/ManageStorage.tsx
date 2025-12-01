import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Database, ExternalLink, HardDrive, Loader2 } from 'lucide-react';
import { BackButton, Button } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { SkeletonCard } from './components/SkeletonCard';
import StorageDetail from './StorageDetail';
import { decodeBase64 } from '../lib/base64';
import { safeParseJsonSimple } from '../lib/safe-json';
import { z } from 'zod';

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

type StorageACLRow = {
  entity?: unknown;
  permissions?: {
    base?: {
      flags?: string[];
    };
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
    supply?: bigint;
  };
  balances?: Array<{
    token: {
      publicKeyString: { get: () => string };
    };
    balance?: bigint;
  }>;
  permissions?: {
    base?: {
      flags?: string[];
    };
  };
};

type ClientWithStorageInfo = {
  listACLsByPrincipalWithInfo?: (account: string) => Promise<StorageACLWithInfoRow[]>;
};

type ManageStorageProps = {
  onBack?: () => void;
};

const ManageStorage: React.FC<ManageStorageProps> = ({ onBack }) => {
  const { client, account, network } = useUserClient();
  const [storageAccounts, setStorageAccounts] = useState<StorageRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedStorageAddress, setSelectedStorageAddress] = useState<string | null>(null);

  const accountAddress = account?.publicKeyString?.toString?.() ?? '';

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

  const loadStorageAccounts = useCallback(async () => {
    if (!client || !accountAddress) {
      setStorageAccounts([]);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const cacheKey = `${network}:${accountAddress}`;
      secureLogger.debug('ManageStorage: loading storage accounts', { cacheKey });

      const lowLevel = client as typeof client & ClientWithStorageInfo;
      let storageRows: StorageRow[];

      if (lowLevel.listACLsByPrincipalWithInfo) {
        try {
          const method = lowLevel.listACLsByPrincipalWithInfo;
          if (typeof method !== 'function') {
            secureLogger.warn('listACLsByPrincipalWithInfo is not a function in ManageStorage; returning empty list.');
            storageRows = [];
          } else {
            const rows = await method.call(lowLevel, accountAddress);
            storageRows = rows
              .filter((row) => {
                try {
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
                const info = acl.info;
                const balances = acl.balances || [];
                const held = balances.find((b: { token: { publicKeyString: { get: () => string }}; balance?: bigint }) => b.token?.publicKeyString?.get?.() === entityAddress)?.balance ?? 0n;
                const total = info?.supply ?? 0n;
                const distributed = total - held;

                return{
                  address: entityAddress,
                  name: info?.name || `Storage ${entityAddress.slice(0, 8)}...`,
                  supply: total,
                  distributed,
                  held,
                  metadata: info?.metadata
                };
              });
          }
        } catch (error) {
          secureLogger.error('ManageStorage.listACLsByPrincipalWithInfo failed:', {
            name: error instanceof Error ? error.name : 'UnknownError',
            message: error instanceof Error ? error.message : String(error)
          });
          storageRows = [];
        }
      } else {
        const acls = await client.listACLsByPrincipal();
        const storageACLs = acls.filter((acl: StorageACLRow) => {
          try {
            const { entity } = acl;
            if (!entity || typeof entity !== 'object') {
              return false;
            }
            const candidate = entity as { isStorage?: () => boolean };
            return typeof candidate.isStorage === 'function' ? candidate.isStorage() : false;
          } catch {
            return false;
          }
        });

        storageRows = storageACLs.map((acl: StorageACLRow) => {
          const { entity } = acl;

          const entityAddress = (() => {
            if (entity && typeof entity === 'object') {
              const withAddress = entity as {
                publicKeyString?: { toString?: () => string };
                toString?: () => string;
              };
              return(
                withAddress.publicKeyString?.toString?.() ||
                withAddress.toString?.() ||
                String(entity)
              );
            }
            return String(entity ?? '');
          })();

          const rawInfo =
            entity && typeof entity === 'object' && 'info' in entity
              ? (entity as { info?: unknown }).info
              : undefined;

          const parsedInfo = StorageInfoSchema.safeParse(rawInfo ?? {});
          const info = parsedInfo.success ? parsedInfo.data : {};

          const infoName =
            (info.name && typeof info.name === 'string' && info.name.trim()) ||
            (typeof (rawInfo as { name?: unknown })?.name === 'string'
              ? ((rawInfo as { name?: string }).name?.trim() ?? '')
              : '');

          const infoDescription =
            (info.description && typeof info.description === 'string' && info.description.trim()) ||
            (typeof (rawInfo as { description?: unknown })?.description === 'string'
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
              allowDeposits: Array.isArray(acl.permissions?.base?.flags)
                ? acl.permissions?.base?.flags.includes('STORAGE_DEPOSIT')
                : false,
              allowHolding: Array.isArray(acl.permissions?.base?.flags)
                ? acl.permissions?.base?.flags.includes('STORAGE_CAN_HOLD')
                : false
            }
          } as StorageRow;
        });
      }

      setStorageAccounts(storageRows);
    } catch (e) {
      secureLogger.error('ManageStorage: failed to load storage accounts', e);
      setStorageAccounts([]);
      setError('Failed to load storage accounts');
    } finally {
      setLoading(false);
    }
  }, [StorageInfoSchema, accountAddress, client, deriveMetadata, network]);

  useEffect(() => {
    void loadStorageAccounts();
  }, [loadStorageAccounts]);

  const explorerBase = useMemo(
    () => (network === 'main' ? 'https://explorer.keeta.com/account/' : 'https://explorer.test.keeta.com/account/'),
    [network]
  );

  const StorageCardSkeleton: React.FC = () => (
    <SkeletonCard className="token-card" iconSkeleton metaSkeletons={2} amountSkeleton={false} />
  );

  const renderStorageCard = useCallback(
    (storage: StorageRow) => (
      <div
        key={storage.address}
        className="token-card token-card--clickable"
        onClick={() => setSelectedStorageAddress(storage.address)}
        role="button"
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setSelectedStorageAddress(storage.address);
          }
        }}
      >
        <div className="token-card-icon">
          <Database className="h-4 w-4 token-card-icon--storage" />
        </div>
        <div className="token-card-meta token-card-meta--storage">
          <div className="token-card-name">{storage.name || 'Storage Account'}</div>
          {storage.description && <div className="token-card-description">{storage.description}</div>}
          {storage.metadata && <div className="token-card-description token-card-description--metadata">{storage.metadata}</div>}
          <div className="token-card-permissions">
            {storage.permissions?.allowDeposits && <span className="token-card-permission-tag">DEPOSIT</span>}
            {storage.permissions?.allowHolding && <span className="token-card-permission-tag">HOLD</span>}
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
    ),
    [explorerBase]
  );

  const shouldShowSkeleton = loading && storageAccounts.length === 0;

  const skeletonItems = useMemo(
    () => Array.from({ length: 3 }, (_, index) => <StorageCardSkeleton key={`storage-skeleton-${index}`} />),
    []
  );

  if (selectedStorageAddress) {
    return(
      <StorageDetail
        storageAddress={selectedStorageAddress}
        onBack={() => {
          setSelectedStorageAddress(null);
          void loadStorageAccounts();
        }}
      />
    );
  }

  return(
    <div className="developer-page contacts-page sliding-panel sliding-panel--current">
      <div className="contacts-navbar developer-navbar">
        <div className="contacts-navbar-left">
          {onBack ? (
            <BackButton onClick={onBack} icon={<ArrowLeft size={14} />}>
              Back
            </BackButton>
          ) : null}
        </div>
        <div className="contacts-navbar-center" />
        <div className="contacts-navbar-right">
          <div className="contacts-navbar-title developer-navbar-title">
            <HardDrive size={16} />
            <span>Manage Storage</span>
          </div>
        </div>
      </div>

      <div className="contacts-content developer-content developer-content--manage-tokens">
        <div className="unified-page-header">
          <h1>Manage Storage</h1>
          <p>View your storage accounts and their permissions.</p>
        </div>

        {!accountAddress || !client ? (
          <div className="developer-error" role="alert">
            <AlertTriangle size={24} />
            <p>Unlock your wallet to manage storage accounts.</p>
          </div>
        ) : null}

        {error && (
          <div className="developer-error" role="alert">
            <p>{error}</p>
            <Button
              type="button"
              variant="surface"
              size="compact"
              onClick={() => {
                void loadStorageAccounts();
              }}
            >
              Retry
            </Button>
          </div>
        )}

        <div className="virtualized-card-list developer-manage-tokens-list" aria-busy={loading} aria-live="polite">
          <div className="activity-card-list">
            {shouldShowSkeleton
              ? skeletonItems
              : storageAccounts.length === 0
                ? (
                  <div className="virtual-table-empty">No storage accounts found.</div>
                  )
                : storageAccounts.map((row) => renderStorageCard(row))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ManageStorage;
