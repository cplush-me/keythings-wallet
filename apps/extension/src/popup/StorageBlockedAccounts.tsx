import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Copy, Loader2, Plus, Trash2, UserX } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { getBlockedAccountsFromSDK } from '~/lib/blocked-accounts';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { secureLogger } from '~/lib/secure-logger';
import { NetworkErrorHandler } from '~/lib/network-error-handler';
import { useUserClient } from '../lib/use-user-client';
import { applyBuilderPlan, buildUpdatePermissionsBundle } from '@keetanetwork/wallet-core';
import { showToast } from '~/lib/ui-store';

const short = (value: string): string => (value.length > 18 ? `${value.slice(0, 10)}...${value.slice(-6)}` : value);

type StorageBlockedAccountsProps = {
	onAddBlockedAccount?: () => void;
	storageAddress: string;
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
	const [copied, setCopied] = useState(false);

	useEffect(() => {
		if (!copied) {
			return;
		}
		const timeout = window.setTimeout(() => setCopied(false), 1200);
		return () => window.clearTimeout(timeout);
	}, [copied]);

	return (
		<div className="contacts-row">
			<div className="contacts-row-avatar" aria-hidden="true">
				<UserX size={18} />
			</div>
			<div className="contacts-row-info">
				<div className="contacts-row-name">Blocked Account</div>
				<div className="contacts-row-address" title={account.account}>
					{short(account.account)}
				</div>
			</div>
			<div className="contacts-row-actions">
				<button
					type="button"
					className={`contacts-row-action ${copied ? 'contacts-row-action--success' : ''}`}
					onClick={async () => {
						try {
							await copyTextToClipboardSecure(account.account);
							setCopied(true);
						} catch (error) {
							secureLogger.error('Failed to copy blocked account address', error);
						}
					}}
					aria-label="Copy address"
				>
					<Copy size={16} />
				</button>
				<button
					type="button"
					className="contacts-row-action contacts-row-action--danger"
					onClick={() => onRemove(account)}
					aria-label="Remove from blocked accounts"
					disabled={removing}
				>
					{removing ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
				</button>
			</div>
		</div>
	);
};

export const StorageBlockedAccounts: React.FC<StorageBlockedAccountsProps> = ({ onAddBlockedAccount, storageAddress, onAccountChange }) => {
	const { client } = useUserClient();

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

			if (!client || !storageAddress) {
				secureLogger.warn('Missing client or storage address when loading blocked accounts');
				setAccounts([]);
				setErrorMessage('Connect your wallet to manage blocked accounts.');
				return;
			}

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			secureLogger.debug('Loading blocked accounts from blockchain');
			const blockedAccounts = await getBlockedAccountsFromSDK(client, storageAccount);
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
	}, [client, storageAddress]);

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

			if (!client || !storageAddress) {
				throw new Error('Missing client or storage account');
			}

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const builder = client.initBuilder();
			const signerAccount = client.signer ?? undefined;
			const bundle = buildUpdatePermissionsBundle({
				principalAddress: account.account,
				permissions: ['ACCESS'],
				method: 'ADD',
				accountRef: 'account'
			});

			applyBuilderPlan(builder, bundle.plan, {
				account: storageAccount,
				signer: signerAccount
			});

			await builder.computeBlocks();
			await client.publishBuilder(builder);

			secureLogger.info('Blocked account removed from blockchain ACL', { account: account.account });
			showToast('Account unblocked successfully!', 'success');

			// Reload the list to reflect changes
			await loadAccounts();

			// Notify parent component to refresh storage state
			if (onAccountChange) {
				onAccountChange();
			}
		} catch (error) {
			secureLogger.error('Failed to remove blocked account from blockchain ACL', error);
			showToast('Failed to unblock account. Please try again.', 'error');
		} finally {
			setRemoveState({ accountId: null, processing: false });
		}
	};

	const sortedAccounts = useMemo(() => {
		return [...accounts].sort((a, b) => a.account.localeCompare(b.account));
	}, [accounts]);

	return (
		<div className="contacts-content developer-content">
			<div className="unified-page-header">
				<h1>Blocked Accounts</h1>
				<p>Manage accounts that are blocked from accessing your storage</p>
			</div>

			<div className="unified-section-header">
				<h3>Blocked addresses</h3>
				<Button
					type="button"
					className="contacts-add-text"
					onClick={onAddBlockedAccount}
					variant="ghost"
				>
					<Plus size={14} className="mr-2" />
					Add a blocked account
				</Button>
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
							<Button
								type="button"
								className="contacts-add-text"
								onClick={() => void loadAccounts()}
								disabled={loading}
								variant="ghost"
							>
								<Plus size={14} className="mr-2" />
								Retry loading
							</Button>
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
