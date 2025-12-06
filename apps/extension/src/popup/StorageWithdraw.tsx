import React, { useCallback, useState } from 'react';
import { Send, Loader2 } from 'lucide-react';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { z } from 'zod';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { Button, Input } from '~/components/ui';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { sanitizeAndReportInput } from '../lib/ui-security';
import './pages/storage.css';

type StorageWithdrawProps = {
	storageAddress: string;
	onBack: () => void;
};

const WithdrawFormSchema = z.object({
	tokenAddress: z.string().trim().min(1, 'Token address is required.'),
	recipient: z.string().trim().min(1, 'Recipient address is required.'),
	amount: z
		.string()
		.trim()
		.regex(/^\d+$/, 'Amount must be a positive whole number of base units.')
});

export const StorageWithdraw: React.FC<StorageWithdrawProps> = ({ storageAddress, onBack }) => {
	const { client, account } = useUserClient();

	const [withdrawForm, setWithdrawForm] = useState<{ tokenAddress: string; recipient: string; amount: string }>(
		{ tokenAddress: '', recipient: '', amount: '' }
	);
	const [withdrawErrors, setWithdrawErrors] = useState<{ tokenAddress?: string; recipient?: string; amount?: string; form?: string }>({});
	const [withdrawing, setWithdrawing] = useState(false);

	const handleWithdrawFieldChange = useCallback(
		(field: keyof typeof withdrawForm, value: string) => {
			const maxLength = field === 'amount' ? 64 : 128;
			const sanitized = sanitizeAndReportInput(value, `storage-detail.withdraw.${field}`, {
				maxLength,
				preserveNewLines: false
			});
			setWithdrawForm((prev) => ({ ...prev, [field]: sanitized }));
			setWithdrawErrors((prev) => {
				if (!prev[field]) {
					return prev;
				}
				const next = { ...prev };
				delete (next as { [key: string]: unknown })[field];
				return next;
			});
		},
		[]
	);

	const handleWithdraw = useCallback(async () => {
		if (!client || !storageAddress) {
			setWithdrawErrors({ form: 'Unlock your wallet to withdraw from storage.' });
			return;
		}

		const validation = WithdrawFormSchema.safeParse(withdrawForm);
		if (!validation.success) {
			const fieldErrors: { tokenAddress?: string; recipient?: string; amount?: string; form?: string } = {};
			for (const issue of validation.error.issues) {
				const field = issue.path[0];
				if (field === 'tokenAddress' || field === 'recipient' || field === 'amount') {
					fieldErrors[field] = issue.message;
				}
			}
			setWithdrawErrors(fieldErrors);
			return;
		}

		try {
			setWithdrawing(true);
			setWithdrawErrors({});

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(validation.data.recipient);

			const builder = client.initBuilder();
			const signerAccount = client.signer ?? undefined;
			builder.updateAccounts({
				account: storageAccount,
				...(signerAccount ? { signer: signerAccount } : {})
			});

			const amountBigInt = BigInt(validation.data.amount);

			const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(
				validation.data.tokenAddress.trim()
			) as unknown as Parameters<typeof builder.send>[2];

			builder.send(recipientAccount, amountBigInt, tokenAccount);
			await client.publishBuilder(builder);

			// Optionally clear form or show success message
			setWithdrawForm({ tokenAddress: '', recipient: '', amount: '' });
			// In a real app we might want to navigate back or show a success toast
		} catch (e) {
			secureLogger.error('StorageWithdraw: failed to withdraw from storage', e);
			setWithdrawErrors({ form: 'Failed to withdraw from storage. Please check the details and try again.' });
		} finally {
			setWithdrawing(false);
		}
	}, [client, storageAddress, withdrawForm]);

	const hasAccessToManage = !!account && !!client;

	return(
		<PopupShellAction
			title="Withdraw Assets"
			titleIcon={<Send size={16} />}
			onBack={onBack}
			className="storage-detail-page"
		>
			<div className="manage-storage-content">
				<PopupPageHeader
					title="Withdraw Assets"
					subtitle="Transfer tokens from this storage account."
				/>

				<div className="manage-storage-scroll-container">
					<div className="token-field-section">
						{withdrawErrors.form && <p className="field-error mb-4" role="alert">{withdrawErrors.form}</p>}

						<div className="storage-detail-withdraw-grid">
							<div className={`token-input-wrapper ${withdrawErrors.tokenAddress ? 'input-error' : ''}`}>
								<span className="token-field-label">Token Address</span>
								<Input
									value={withdrawForm.tokenAddress}
									onChange={(event) => handleWithdrawFieldChange('tokenAddress', event.target.value)}
									placeholder="Token address"
									disabled={withdrawing}
									className={withdrawErrors.tokenAddress ? 'input-error-text' : ''}
									autoComplete="off"
								/>
							</div>
							{withdrawErrors.tokenAddress && <p className="field-error">{withdrawErrors.tokenAddress}</p>}

							<div className={`token-input-wrapper ${withdrawErrors.recipient ? 'input-error' : ''}`}>
								<span className="token-field-label">Recipient Address</span>
								<Input
									value={withdrawForm.recipient}
									onChange={(event) => handleWithdrawFieldChange('recipient', event.target.value)}
									placeholder="Recipient address"
									disabled={withdrawing}
									className={withdrawErrors.recipient ? 'input-error-text' : ''}
									autoComplete="off"
								/>
							</div>
							{withdrawErrors.recipient && <p className="field-error">{withdrawErrors.recipient}</p>}

							<div className={`token-input-wrapper ${withdrawErrors.amount ? 'input-error' : ''}`}>
								<span className="token-field-label">Amount (Base Units)</span>
								<Input
									value={withdrawForm.amount}
									onChange={(event) => handleWithdrawFieldChange('amount', event.target.value)}
									placeholder="e.g. 1000000"
									disabled={withdrawing}
									className={withdrawErrors.amount ? 'input-error-text' : ''}
									autoComplete="off"
								/>
							</div>
							{withdrawErrors.amount && <p className="field-error">{withdrawErrors.amount}</p>}
						</div>
					</div>

					<div className="action-footer">
						<Button
							type="button"
							variant="primary"
							className="w-full"
							onClick={handleWithdraw}
							disabled={withdrawing || !hasAccessToManage}
						>
							{withdrawing ? <Loader2 size={16} className="animate-spin mr-2" /> : <Send size={16} className="mr-2" />}
							Withdraw Assets
						</Button>
					</div>
				</div>
			</div>
		</PopupShellAction>
	);
};
