import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, Plus, Trash2, CheckCircle } from 'lucide-react';
import { Button } from '~/components/ui';
import './components/contacts-row.css';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { getAccountsWithAccess } from '~/lib/blocked-accounts';
import { getApprovedAccountName, removeApprovedAccountName } from '~/lib/approved-account-names';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import type { TokenAddress } from '~/lib/keeta-account-types';

const short = (value: string): string => (value.length > 12 ? `${value.slice(0, 8)}...${value.slice(-4)}` : value);

type ApprovedAccountsProps = {
  onAddApprovedAccount?: () => void;
  userClient?: KeetaNet.UserClient;
  tokenAccount?: TokenAddress;
  onAccountChange?: () => void;
  reloadKey?: number; // Add reload trigger like in Admins component
};

type RemoveState = {
  accountId: string | null;
  processing: boolean;
};

const ApprovedAccountRow: React.FC<{
  account: { account: string, permissions: string[] };
  onRemove: (account: { account: string, permissions: string[] }) => void;
  removing: boolean;
}> = ({ account, onRemove, removing }) => {
  const [accountName, setAccountName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Load the saved name for this account
  useEffect(() => {
    let cancelled = false;
    const loadName = async () => {
      const name = await getApprovedAccountName(account.account);
      if (!cancelled) {
        setAccountName(name);
      }
    };
    void loadName();
    return () => {
      cancelled = true;
    };
  }, [account.account]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timeout = window.setTimeout(() => setCopied(false), 1200);
    return() => window.clearTimeout(timeout);
  }, [copied]);

  return(
    <div className="contacts-row">
      <div className="contacts-row-avatar" aria-hidden="true">
        <CheckCircle size={18} />
      </div>
      <div className="contacts-row-info">
        <div className="contacts-row-name">{accountName || 'Approved Account'}</div>
        <div className="contacts-row-address" title={account.account}>
          {short(account.account)}
        </div>
      </div>
      <div className="contacts-row-actions">
        <Button
          type="button"
          className={`contacts-row-btn ${copied ? 'contacts-row-btn--success' : ''}`}
          onClick={async () => {
            try {
              await copyTextToClipboardSecure(account.account);
              setCopied(true);
            } catch (error) {
              secureLogger.error('Failed to copy approved account address', error);
            }
          }}
          disabled={copied}
          title={copied ? 'Copied!' : 'Copy address'}
          variant="surface"
          size="compact"
        >
          {copied ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}
        </Button>
        <Button
          type="button"
          className="contacts-row-btn contacts-row-btn--danger"
          onClick={() => onRemove(account)}
          disabled={removing}
          title="Remove from approved accounts"
          variant="danger"
          size="compact"
        >
          {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
        </Button>
      </div>
    </div>
  );
};

const ApprovedAccounts: React.FC<ApprovedAccountsProps> = ({ onAddApprovedAccount, userClient, tokenAccount, onAccountChange, reloadKey: _reloadKey }) => {
  const [accounts, setAccounts] = useState<Array<{ account: string, permissions: string[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [removeState, setRemoveState] = useState<RemoveState>({
    accountId: null,
    processing: false
  });

  const loadAccounts = useCallback(async () => {
    if (!userClient || !tokenAccount) {
      secureLogger.warn('Missing client or token when loading approved accounts');
      setAccounts([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      secureLogger.debug('Loading approved accounts from blockchain ACL');
      const accountsWithAccess = await getAccountsWithAccess(userClient, tokenAccount);
      setAccounts(accountsWithAccess);
      secureLogger.info('Loaded approved accounts from blockchain ACL', {
        count: accountsWithAccess.length
      });
    } catch (error) {
      secureLogger.error('Failed to load approved accounts from blockchain ACL', error);
      setAccounts([]);
    } finally {
      setLoading(false);
    }
  }, [userClient, tokenAccount]);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  const handleRemoveAccount = async (account: { account: string, permissions: string[] }) => {
    if (removeState.processing) {
      return;
    }
    setRemoveState({ accountId: account.account, processing: true });
    try {
      secureLogger.info('Removing approved account from blockchain ACL', { account: account.account });
      
      if (!userClient || !tokenAccount) {
        throw new Error('Missing client or token account');
      }
      
      // Remove ACCESS permission from blockchain via SDK
      const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(account.account);
      const builder = userClient.initBuilder();
      
      // Remove ACCESS permission
      builder.updatePermissions(
        targetAccount,
        new KeetaNet.lib.Permissions(['ACCESS']),
        tokenAccount,
        KeetaNet.lib.Block.AdjustMethod.SUBTRACT,
        { account: tokenAccount }
      );
      
      await userClient.publishBuilder(builder);
      
      // Remove the local name as well
      await removeApprovedAccountName(account.account);
      
      secureLogger.info('Approved account removed from blockchain ACL', { account: account.account });
      
      // Reload the list to reflect changes
      await loadAccounts();

      // Notify parent component to refresh token state
      if (onAccountChange) {
        onAccountChange();
      }
    } catch (error) {
      secureLogger.error('Failed to remove approved account from blockchain ACL', error);
    } finally {
      setRemoveState({ accountId: null, processing: false });
    }
  };

  const sortedAccounts = useMemo(() => {
    return[...accounts].sort((a, b) => a.account.localeCompare(b.account));
  }, [accounts]);

  return(
    <div className="contacts-content developer-content">
      <div className="unified-page-header">
        <h1>Approved Accounts</h1>
        <p>Manage accounts that are whitelisted to access your token</p>
      </div>
      
      <div className="unified-section-header">
        <h3>Approved addresses</h3>
        <button 
          type="button" 
          className="contacts-add-text" 
          onClick={onAddApprovedAccount}
        >
          <Plus size={14} />
          Approve an account
        </button>
      </div>
      
      <div className="virtualized-contacts-list">
        <div className="contacts-list" aria-live="polite">
            {loading ? (
              <div className="contacts-empty">
                <Loader2 size={18} className="animate-spin" />
                <span>Loading approved accounts...</span>
              </div>
            ) : sortedAccounts.length === 0 ? (
              <div className="contacts-empty">
                <CheckCircle size={18} />
                <p>No approved accounts yet.</p>
              </div>
            ) : (
              sortedAccounts.map((account) => (
                <ApprovedAccountRow
                  key={account.account}
                  account={account}
                  onRemove={handleRemoveAccount}
                  removing={removeState.processing && removeState.accountId === account.account}
                />
              ))
            )}
        </div>
      </div>
    </div>
  );
};

export default ApprovedAccounts;
