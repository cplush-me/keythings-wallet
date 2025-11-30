import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Loader2, Plus, Trash2, UserX } from 'lucide-react';
import { Button } from '~/components/ui';
import './components/contacts-row.css';
import { getBlockedAccountsFromSDK } from '~/lib/blocked-accounts';
import { getBlockedAccountName, removeBlockedAccountName } from '~/lib/blocked-account-names';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import { NetworkErrorHandler } from '~/lib/network-error-handler';
import type { TokenAddress } from '~/lib/keeta-account-types';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

type BlockedAccountsProps = {
  onAddBlockedAccount?: () => void;
  userClient?: KeetaNet.UserClient;
  tokenAccount?: TokenAddress;
  onAccountChange?: () => void;
};

type RemoveState = {
  accountId: string | null;
  processing: boolean;
};

const BlockedAccountRow: React.FC<{
  account: { account: string, permissions: string[] };
  onRemove: (account: { account: string, permissions: string[] }) => void;
  removing: boolean;
}> = ({ account, onRemove, removing }) => {
  const [accountName, setAccountName] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Load the saved name for this account
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const name = await getBlockedAccountName(account.account);
      if (!cancelled) {
        setAccountName(name);
      }
    };
    void load();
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
        <UserX size={18} />
      </div>
      <div className="contacts-row-info">
        <div className="contacts-row-name">{accountName || 'Blocked Account'}</div>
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
              secureLogger.error('Failed to copy blocked account address', error);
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
          title="Remove from blocked accounts"
          variant="danger"
          size="compact"
        >
          {removing ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
        </Button>
      </div>
    </div>
  );
};

const BlockedAccounts: React.FC<BlockedAccountsProps> = ({ onAddBlockedAccount, userClient, tokenAccount, onAccountChange }) => {
  const [accounts, setAccounts] = useState<Array<{ account: string, permissions: string[] }>>([]);
  const [loading, setLoading] = useState(true);
  const [removeState, setRemoveState] = useState<RemoveState>({
    accountId: null,
    processing: false
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMessage(null);

      if (!userClient || !tokenAccount) {
        secureLogger.warn('Missing client or token when loading blocked accounts');
        setAccounts([]);
        setErrorMessage('Connect your wallet to manage blocked accounts.');
        return;
      }

      secureLogger.debug('Loading blocked accounts from blockchain');
      const blockedAccounts = await getBlockedAccountsFromSDK(userClient, tokenAccount);
      setAccounts(blockedAccounts);
      secureLogger.info('Loaded blocked accounts from blockchain', {
        count: blockedAccounts.length
      });
    } catch (error) {
      const reason = error instanceof Error
        ? error.message
        : NetworkErrorHandler.getUserFriendlyMessage(error);
      secureLogger.error('Failed to load blocked accounts from blockchain', { reason });
      setAccounts([]);
      setErrorMessage(reason);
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
      secureLogger.info('Removing blocked account from blockchain ACL', { account: account.account });
      
      if (!userClient || !tokenAccount) {
        throw new Error('Missing client or token account');
      }
      
      // Grant ACCESS permission to unblock the account
      const targetAccount = KeetaNet.lib.Account.fromPublicKeyString(account.account);
      const builder = userClient.initBuilder();
      
      builder.updatePermissions(
        targetAccount,
        new KeetaNet.lib.Permissions(['ACCESS']),
        tokenAccount,
        KeetaNet.lib.Block.AdjustMethod.ADD,
        { account: tokenAccount }
      );
      
      await userClient.publishBuilder(builder);
      
      // Remove the local name as well
      await removeBlockedAccountName(account.account);
      
      secureLogger.info('Blocked account removed from blockchain ACL', { account: account.account });
      
      // Reload the list to reflect changes
      await loadAccounts();

      // Notify parent component to refresh token state
      if (onAccountChange) {
        onAccountChange();
      }
    } catch (error) {
      secureLogger.error('Failed to remove blocked account from blockchain ACL', error);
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
        <h1>Blocked Accounts</h1>
        <p>Manage accounts that are blocked from accessing your token</p>
      </div>
      
      <div className="unified-section-header">
        <h3>Blocked addresses</h3>
        <button 
          type="button" 
          className="contacts-add-text" 
          onClick={onAddBlockedAccount}
        >
          <Plus size={14} />
          Add a blocked account
        </button>
      </div>
      
      <div className="virtualized-contacts-list">
        <div className="contacts-list" aria-live="polite">
            {loading ? (
              <div className="contacts-empty">
                <Loader2 size={18} className="animate-spin" />
                <span>Loading blocked accounts...</span>
              </div>
            ) : errorMessage ? (
              <div className="contacts-empty" role="alert">
                <AlertTriangle size={18} />
                <p>{errorMessage}</p>
                <button
                  type="button"
                  className="contacts-add-text"
                  onClick={() => void loadAccounts()}
                  disabled={loading}
                >
                  <Plus size={14} />
                  Retry loading
                </button>
              </div>
            ) : sortedAccounts.length === 0 ? (
              <div className="contacts-empty">
                <UserX size={18} />
                <p>No blocked accounts yet.</p>
              </div>
            ) : (
              sortedAccounts.map((account) => (
                <BlockedAccountRow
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

export default BlockedAccounts;
