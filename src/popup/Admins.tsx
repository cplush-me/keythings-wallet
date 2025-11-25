import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Trash2, Shield } from 'lucide-react';
import { Button } from '~/components/ui';
import './components/contacts-row.css';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import type { TokenAccount } from '~/lib/keeta-account-types';
import type { PermissionFlagNames } from '~/lib/keeta-sdk-service';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

type AdminsProps = {
  onAddAdmin?: () => void;
  userClient?: KeetaNet.UserClient;
  tokenAccount?: TokenAccount;
  onAccountChange?: () => void;
  reloadKey?: number | string;
};

type AdminAccount = {
  account: string;
  permissions: string[];
};

type RemoveState = {
  accountId: string | null;
  processing: boolean;
};

const AdminRow: React.FC<{
  admin: AdminAccount;
  onRemove: (admin: AdminAccount) => void;
  removing: boolean;
}> = ({ admin, onRemove, removing }) => {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timeout = window.setTimeout(() => setCopied(false), 1200);
    return () => window.clearTimeout(timeout);
  }, [copied]);

  const handleCopy = useCallback(async () => {
    try {
      await copyTextToClipboardSecure(admin.account);
      setCopied(true);
    } catch (error) {
      secureLogger.error('Failed to copy admin address', error);
    }
  }, [admin.account]);

  const getPermissionLabel = (permissions: string[]) => {
    if (permissions.includes('OWNER')) return 'OWNER';
    if (permissions.includes('ADMIN')) return 'ADMIN';
    if (permissions.includes('MINT')) return 'MINT';
    if (permissions.includes('BURN')) return 'BURN';
    if (permissions.includes('DISTRIBUTE')) return 'DISTRIBUTE';
    if (permissions.includes('UPDATE_INFO')) return 'UPDATE';
    return 'CUSTOM';
  };

  const getPermissionColor = (permissions: string[]) => {
    if (permissions.includes('OWNER')) return 'permission-tag--owner';
    if (permissions.includes('ADMIN')) return 'permission-tag--admin';
    if (permissions.includes('MINT') || permissions.includes('BURN')) return 'permission-tag--mint';
    if (permissions.includes('DISTRIBUTE')) return 'permission-tag--distribute';
    if (permissions.includes('UPDATE_INFO')) return 'permission-tag--update';
    return 'permission-tag--custom';
  };

  return (
    <div className="contacts-row">
      <div className="contacts-row-avatar" aria-hidden="true">
        <Shield size={18} />
      </div>
      <div className="contacts-row-info">
        <div className="contacts-row-name">Admin Account</div>
        <div className="contacts-row-address" title={admin.account}>
          {short(admin.account)}
        </div>
      </div>
      <div className="contacts-row-actions">
        <Button
          type="button"
          className="contacts-row-action"
          onClick={handleCopy}
          title="Copy address"
          variant="surface"
          size="compact"
        >
          {copied ? (
            <Copy size={14} className="text-green-500" />
          ) : (
            <Copy size={14} />
          )}
        </Button>
        <Button
          type="button"
          className="contacts-row-action"
          onClick={() => onRemove(admin)}
          disabled={removing}
          title="Remove admin"
          variant="surface"
          size="compact"
        >
          {removing ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Trash2 size={14} />
          )}
        </Button>
      </div>
      <div className="contacts-row-permissions">
        <span className={`permission-tag ${getPermissionColor(admin.permissions)}`}>
          {getPermissionLabel(admin.permissions)}
        </span>
      </div>
    </div>
  );
};

const Admins: React.FC<AdminsProps> = ({
  onAddAdmin,
  userClient,
  tokenAccount,
  onAccountChange,
  reloadKey: _reloadKey,
}) => {
  const [admins, setAdmins] = useState<AdminAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [removeState, setRemoveState] = useState<RemoveState>({
    accountId: null,
    processing: false,
  });

  // Load actual admin accounts from blockchain using ACL system
  const loadAdmins = useCallback(async () => {
    if (!userClient || !tokenAccount) {
      return;
    }

    try {
      setLoading(true);
      
      // Get all ACL entries for this token using listACLsByEntity
      const aclEntries = await userClient.listACLsByEntity({ account: tokenAccount });
      
      // Filter for entries with administrative permissions
      const adminAcls = aclEntries.filter(acl => {
        const flags = acl.permissions?.base?.flags || [];
        // Admin permissions include: OWNER, ADMIN, TOKEN_ADMIN_SUPPLY, TOKEN_ADMIN_MODIFY_BALANCE, etc.
        return flags.some(flag => 
          flag === 'OWNER' ||
          flag === 'ADMIN' ||
          flag === 'TOKEN_ADMIN_SUPPLY' ||
          flag === 'TOKEN_ADMIN_MODIFY_BALANCE' ||
          flag === 'UPDATE_INFO' ||
          flag === 'PERMISSION_DELEGATE_ADD' ||
          flag === 'PERMISSION_DELEGATE_REMOVE'
        );
      });
      
      // Map ACL entries to AdminAccount format
      const adminAccounts: AdminAccount[] = adminAcls.map(acl => ({
        account: acl.principal.publicKeyString.get(),
        permissions: acl.permissions?.base?.flags || [],
      }));
      
      setAdmins(adminAccounts);
      secureLogger.info('Loaded admin accounts from blockchain', {
        count: adminAccounts.length,
      });
    } catch (error) {
      secureLogger.error('Failed to load admin accounts', error);
      setAdmins([]);
    } finally {
      setLoading(false);
    }
  }, [userClient, tokenAccount]);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const handleRemoveAdmin = useCallback(async (admin: AdminAccount) => {
    if (!userClient || !tokenAccount) {
      return;
    }

    setRemoveState({ accountId: admin.account, processing: true });

    try {
      // Determine the signer's rights on this token to decide what can be revoked
      const signerAddress = userClient.signer?.publicKeyString.get();
      const aclEntries = await userClient.listACLsByEntity({ account: tokenAccount });
      const signerAcl = signerAddress
        ? aclEntries.find((acl) => acl.principal.publicKeyString.get() === signerAddress)
        : undefined;
      const signerFlags: string[] = signerAcl?.permissions?.base?.flags || [];
      const signerIsOwner = signerFlags.includes('OWNER');

      // Build a permission removal using SUBTRACT
      // Target: the admin account to revoke
      const target = KeetaNet.lib.Account.fromPublicKeyString(admin.account);

      // Determine which permissions can be removed based on signer's rights
      const builder = userClient.initBuilder();
      const signerAccount = userClient.signer ?? undefined;
      builder.updateAccounts({ account: tokenAccount, ...(signerAccount ? { signer: signerAccount } : {}) });

      if (admin.permissions.includes('OWNER')) {
        // Only OWNER can remove OWNER permission
        if (!signerIsOwner) {
          secureLogger.warn('Attempted to remove OWNER permission without OWNER rights');
          alert('Only the current token owner can remove ownership.');
          setRemoveState({ accountId: null, processing: false });
          return;
        }
        
        // Check if this is the only owner
        // Note: The network currently enforces "exactly 1 owner" validation,
        // but this check can be removed at the network protocol level.
        // We attempt to remove ownership anyway - if the network allows it, it will succeed.
        const ownerCount = aclEntries.filter(acl => 
          acl.permissions?.base?.flags?.includes('OWNER')
        ).length;
        
        if (ownerCount === 1) {
          // This is the only owner - attempt removal despite network validation
          // The network may reject this with "Invalid number of owners - Got 0/1"
          // This is a network-level limitation that needs to be removed at the protocol level
          secureLogger.info('Attempting to remove the only owner - network may reject if validation is still enforced', {
            account: admin.account,
            ownerCount,
          });
        }
        
        // OWNER and ACCESS cannot use SUBTRACT (delegation) - must use SET instead
        // To completely remove ownership, set permissions to empty array
        // This removes all permissions including OWNER and ACCESS
        builder.updatePermissions(
          target,
          new KeetaNet.lib.Permissions([]),
          tokenAccount,
          KeetaNet.lib.Block.AdjustMethod.SET,
          { account: tokenAccount },
        );
        
        // After removing OWNER, we're done - no need to process other permissions
        await userClient.publishBuilder(builder);
        
        secureLogger.info('Removed OWNER permission', { account: admin.account });
        
        if (onAccountChange) {
          onAccountChange();
        }
        
        // Reload local list to reflect changes immediately
        await loadAdmins();
        setRemoveState({ accountId: null, processing: false });
        return;
      }

      if (signerIsOwner) {
        // Owner can remove all admin permissions including ADMIN, ACCESS, etc.
        // First, remove all admin-type flags except OWNER and ACCESS (if not already handled)
        const adminFlagsToRemove = admin.permissions.filter(
          flag => flag !== 'OWNER' && flag !== 'ACCESS' &&
          (flag === 'ADMIN' || 
           flag === 'TOKEN_ADMIN_SUPPLY' ||
           flag === 'TOKEN_ADMIN_MODIFY_BALANCE' ||
           flag === 'UPDATE_INFO' ||
           flag === 'PERMISSION_DELEGATE_ADD' ||
           flag === 'PERMISSION_DELEGATE_REMOVE')
        );
        
        if (adminFlagsToRemove.length > 0) {
          builder.updatePermissions(
            target,
            new KeetaNet.lib.Permissions(adminFlagsToRemove),
            tokenAccount,
            KeetaNet.lib.Block.AdjustMethod.SUBTRACT,
            { account: tokenAccount },
          );
        }

        // Revoke ACCESS using SET (if present and OWNER was not removed)
        // ACCESS cannot use SUBTRACT, must use SET
        if (admin.permissions.includes('ACCESS') && !admin.permissions.includes('OWNER')) {
          // Get current permissions minus ACCESS
          const permissionsWithoutAccess = admin.permissions.filter(
            (flag) => flag !== 'ACCESS',
          ) as PermissionFlagNames;
          builder.updatePermissions(
            target,
            new KeetaNet.lib.Permissions(permissionsWithoutAccess),
            tokenAccount,
            KeetaNet.lib.Block.AdjustMethod.SET,
            { account: tokenAccount },
          );
        }
      } else {
        // Non-owner can only remove delegable flags (no ADMIN/OWNER/ACCESS)
        const delegableFlags = admin.permissions.filter(flag =>
          flag === 'TOKEN_ADMIN_SUPPLY' ||
          flag === 'TOKEN_ADMIN_MODIFY_BALANCE' ||
          flag === 'UPDATE_INFO' ||
          flag === 'PERMISSION_DELEGATE_ADD' ||
          flag === 'PERMISSION_DELEGATE_REMOVE'
        );
        
        if (delegableFlags.length > 0) {
          builder.updatePermissions(
            target,
            new KeetaNet.lib.Permissions(delegableFlags),
            tokenAccount,
            KeetaNet.lib.Block.AdjustMethod.SUBTRACT,
            { account: tokenAccount },
          );
        }
      }

      await userClient.publishBuilder(builder);

      secureLogger.info('Removed admin permissions', { account: admin.account, removedOwner: admin.permissions.includes('OWNER') });
      
      if (onAccountChange) {
        onAccountChange();
      }

      // Reload local list to reflect changes immediately
      await loadAdmins();
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      secureLogger.error('Failed to remove admin account', errorMessage);
      
      // Handle network-level owner validation error
      // This error comes from the Keeta network nodes enforcing "exactly 1 owner"
      // The validation check needs to be removed at the network protocol level
      if (errorMessage.includes('Invalid number of owners') || errorMessage.includes('Got 0/1')) {
        alert(
          'Cannot remove ownership: The network currently enforces "exactly 1 owner" validation.\n\n' +
          'This is a network-level limitation enforced by node voting logic. ' +
          'The check requiring exactly 1 owner needs to be removed at the network protocol level ' +
          'before ownership can be completely revoked.\n\n' +
          'Error: ' + errorMessage
        );
      } else {
        alert(`Failed to remove admin account: ${errorMessage}`);
      }
    } finally {
      setRemoveState({ accountId: null, processing: false });
    }
  }, [userClient, tokenAccount, onAccountChange, loadAdmins]);

  const sortedAdmins = useMemo(() => {
    return [...admins].sort((a, b) => a.account.localeCompare(b.account));
  }, [admins]);

  const handleAddAdmin = useCallback(() => {
    if (onAddAdmin) {
      onAddAdmin();
    }
  }, [onAddAdmin]);

  return (
    <div className="contacts-content developer-content developer-content--admins">
      <div className="unified-page-header">
        <h1>Admins</h1>
        <p>Manage accounts that have administrative permissions for your token</p>
      </div>
      
      <div className="unified-section-header">
        <h3>Token Admins</h3>
        <Button 
          type="button" 
          className="contacts-add-text" 
          onClick={handleAddAdmin}
          variant="surface"
          size="compact"
        >
          <Plus size={14} />
          Add an admin
        </Button>
      </div>
      
      <div className="virtualized-contacts-list">
        <div className="contacts-list" aria-live="polite">
          {loading ? (
            <div className="contacts-empty">
              <Loader2 size={18} className="animate-spin" />
              <span>Loading admins...</span>
            </div>
          ) : sortedAdmins.length === 0 ? (
            <div className="contacts-empty">
              <Shield size={18} />
              <p>No admins yet.</p>
            </div>
          ) : (
            sortedAdmins.map((admin) => (
              <AdminRow
                key={admin.account}
                admin={admin}
                onRemove={handleRemoveAdmin}
                removing={removeState.accountId === admin.account && removeState.processing}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default Admins;
