import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Database, ExternalLink } from 'lucide-react';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { SkeletonCard } from './components/SkeletonCard';

type StorageRow = {
  address: string;
  name?: string;
  description?: string;
  permissions?: {
    allowDeposits?: boolean;
    allowHolding?: boolean;
  };
};

const Storage = React.memo(function Storage() {
  const { client, account, network } = useUserClient();
  const [storageAccounts, setStorageAccounts] = useState<StorageRow[]>([]);
  const [loading, setLoading] = useState(false);
  const storageCacheRef = useRef<Map<string, StorageRow[]>>(new Map());
  const accountAddress = account?.publicKeyString?.toString?.() ?? '';
  const cacheKey = accountAddress ? `${network}:${accountAddress}` : null;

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

      const acls = await client.listACLsByPrincipal();
      
      const storageACLs = acls.filter((acl) => {
        try {
          return typeof acl.entity?.isStorage === 'function' ? acl.entity.isStorage() : false;
        } catch {
          return false;
        }
      });

      const storageRows: StorageRow[] = storageACLs.map((acl) => {
        const entityAddress =
          acl.entity?.publicKeyString?.toString?.() || acl.entity?.toString?.() || String(acl.entity || '');

        const permissionFlags = Array.isArray(acl.permissions?.base?.flags)
          ? acl.permissions?.base?.flags
          : [];

        return {
          address: entityAddress,
          name:
            (typeof acl.entity === 'object' && acl.entity && 'info' in acl.entity
              ? (acl.entity as { info?: { name?: string } }).info?.name
              : undefined) || 'DEX Storage Account',
          description:
            (typeof acl.entity === 'object' && acl.entity && 'info' in acl.entity
              ? (acl.entity as { info?: { description?: string } }).info?.description
              : undefined) || 'Storage account for trading operations',
          permissions: {
            allowDeposits: permissionFlags.includes('STORAGE_DEPOSIT'),
            allowHolding: permissionFlags.includes('STORAGE_CAN_HOLD'),
          },
        } satisfies StorageRow;
      });

      secureLogger.info('Loaded storage accounts', { count: storageRows.length });
      storageCacheRef.current.set(cacheKey, storageRows);
      setStorageAccounts(storageRows);
    } catch (error) {
      secureLogger.error('Failed to load storage accounts:', error);
      setStorageAccounts([]);
    } finally {
      setLoading(false);
    }
  }, [client, cacheKey]);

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
    return (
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

  return (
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
