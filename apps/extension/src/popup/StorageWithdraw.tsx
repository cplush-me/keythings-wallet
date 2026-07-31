import React, { useCallback, useState, useEffect } from 'react';
import { Send, Loader2, ChevronDown, CheckCircle2, Wallet, ArrowLeft, Clock, UserRoundPlus, Plus, X } from 'lucide-react';
import AutoFitText from './components/AutoFitText';
import ActionButton from './components/ActionButton';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import { FromSelector } from './components/FromSelector';
import { Schema, Either, ParseResult } from 'effect';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { Button, Input } from '@keythings/extension-ui';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateTokenBalancesQueries } from '~/lib/use-token-balance';
import { useUserClient } from '../lib/use-user-client';
import { secureLogger } from '../lib/secure-logger';
import { sanitizeAndReportInput } from '../lib/ui-security';
import { formatTokenAmountWithCommas, getTokenIconFromMetadata, getTokenIconDataUrl, createFallbackTokenIcon, getTokenTicker, getTokenDisplayName, extractDecimalsAndFieldTypeFromMetadata, getBaseTokenIcon, parseDecimalStringToBigInt } from '../lib/keeta-amount-utils';
import { getContacts, type ContactRecord } from '~/features/contacts/model/contacts';
import { assertSignerAccount } from '../lib/keeta-account-types';
import { showToast } from '~/lib/ui-store';
import { normalizeDefaultPermission } from '../lib/permissions-utils';
import { readAccountDefaultPermission } from '@keetanetwork/wallet-core';

import { PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL, getCryptoIconUrl } from './lib/assets';
const SHORT_WAIT_TIME = 1500; // Time in ms to show processing state for better UX


type StorageWithdrawProps = {
	storageAddress: string;
	onBack: () => void;
	onNavigateToAddContact?: () => void;
};

const WithdrawFormSchema = Schema.Struct({
	tokenAddress: Schema.String.pipe(Schema.minLength(1, { message: () => 'Token address is required.' })),
	recipient: Schema.String.pipe(Schema.minLength(1, { message: () => 'Recipient address is required.' })),
	amount: Schema.String.pipe(
		Schema.filter((val) => /^\d*\.?\d*$/.test(val.trim()), { message: () => 'Amount must be a valid number.' }),
		Schema.filter((val) => {
			const num = parseFloat(val);
			return !isNaN(num) && num > 0;
		}, { message: () => 'Amount must be greater than 0.' })
	)
});

type AssetRow = {
	tokenAddress: string;
	amount: bigint;
	formatted: string;
	ticker: string;
	name: string;
	isBaseToken: boolean;
	metadata?: string;
	decimalPlaces: number;
};

export const REQUIRED_WITHDRAW_FLAGS = ['SEND_ON_BEHALF', 'ACCESS'] as const

export const computeMissingWithdrawFlags = (params: {
	signerAddress: string
	aclEntries: Array<{ principal?: unknown; permissions?: unknown }>
	defaultPermission?: unknown
}): Array<string> => {
	const resolvePrincipal = (principal: unknown): string | null => {
		if (!principal) {
			return (null);
		}
		if (typeof principal === 'string') {
			return (principal);
		}
		if (typeof principal === 'object') {
			const pk = Reflect.get(principal as Record<string, unknown>, 'publicKeyString');
			if (typeof pk === 'string') {
				return (pk);
			}
			if (pk && typeof pk === 'object' && typeof (pk as { get?: () => unknown }).get === 'function') {
				const got = (pk as { get: () => unknown }).get();
				return (typeof got === 'string' ? got : null);
			}
		}
		return (null);
	};

	const signer = params.aclEntries.find((entry) => resolvePrincipal(entry.principal) === params.signerAddress);
	const signerPermission = normalizeDefaultPermission(signer?.permissions) ?? new KeetaNet.lib.Permissions([])
	const defaultPermission = normalizeDefaultPermission(params.defaultPermission) ?? new KeetaNet.lib.Permissions([])
	const effectivePermissions = KeetaNet.lib.Permissions.combine(defaultPermission, signerPermission)

	return (REQUIRED_WITHDRAW_FLAGS.filter((flag) => !effectivePermissions.has(new KeetaNet.lib.Permissions([flag]))))
}

export const StorageWithdraw: React.FC<StorageWithdrawProps> = ({ storageAddress, onBack, onNavigateToAddContact }) => {
	const { client, account } = useUserClient();
	const queryClient = useQueryClient();

	const [withdrawForm, setWithdrawForm] = useState<{ tokenAddress: string; recipient: string; amount: string }>(
		{ tokenAddress: '', recipient: '', amount: '' }
	);
	const [step, setStep] = useState<'form' | 'review' | 'processing' | 'result'>('form');
	const [withdrawErrors, setWithdrawErrors] = useState<{ tokenAddress?: string; recipient?: string; amount?: string; form?: string }>({});
	const [withdrawing, setWithdrawing] = useState(false);
	const [processingVideoError, setProcessingVideoError] = useState(false);
	const [tokenSelectorOpen, setTokenSelectorOpen] = useState(false);
	const [contactsMenuOpen, setContactsMenuOpen] = useState(false);

	const [assets, setAssets] = useState<AssetRow[]>([]);
	const [loadingAssets, setLoadingAssets] = useState(false);

	// Contacts state
	const [contacts, setContacts] = useState<ContactRecord[]>([]);
	const [loadingContacts, setLoadingContacts] = useState(false);

	// Short address helper
	const shortAddress = (addr: string) => `${addr.slice(0, 8)}...${addr.slice(-6)}`;
	const isRecord = (value: unknown): value is Record<string, unknown> =>
		typeof value === 'object' && value !== null;

	// Load contacts on mount
	const accountAddress = account?.publicKeyString?.toString() ?? '';
	useEffect(() => {
		const loadContacts = async () => {
			if (!accountAddress) {
				setContacts([]);
				setLoadingContacts(false);
				return;
			}
			setLoadingContacts(true);
			try {
				const contactsList = await getContacts(accountAddress);
				// Filter to only Keeta network contacts for storage withdrawals
				setContacts(contactsList.filter(c => !c.network || c.network === 'keeta'));
			} catch (error) {
				secureLogger.warn('StorageWithdraw: failed to load contacts', error);
			} finally {
				setLoadingContacts(false);
			}
		};
		void loadContacts();
	}, [accountAddress]);

	const loadAssets = useCallback(async () => {
		if (!client || !storageAddress) return;
		setLoadingAssets(true);
		try {
			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);

			// Use client.state to fetch storage account state including balances
			const state = await client.state({ account: storageAccount }) as {
				balances?: Array<{
					token: { publicKeyString: { get: () => string }};
					balance?: bigint;
				}>;
			};

			const balancesArray = state.balances ?? [];

			if (balancesArray.length === 0) {
				setAssets([]);
				return;
			}

			const baseTokenAddr = client.baseToken?.publicKeyString?.get?.() ?? '';

			// Build loadedAssets array from balances
			const loadedAssets: AssetRow[] = [];

			for (const balanceEntry of balancesArray) {
				const tokenAddress = balanceEntry.token?.publicKeyString?.get?.() ?? '';
				const amount = balanceEntry.balance ?? 0n;

				// Skip zero balances
				if (amount <= 0n) continue;

				// Fetch token metadata to get name, ticker, and icon
				let ticker = 'TOKEN';
				let name = 'Unknown Token';
				let metadata: string | undefined;
				let decimalPlaces = 0;

				try {
					const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(tokenAddress);
					const tokenState = await client.state({ account: tokenAccount }) as {
						info?: {
							metadata?: string;
							name?: string;
							description?: string;
						};
					};

					// Get fallback values from info fields (conventional mapping)
					// info.name = typically the ticker/symbol
					// info.description = typically the full display name
					const infoTicker = tokenState.info?.name || '';
					const infoName = tokenState.info?.description || '';

					if (tokenState.info?.metadata) {
						metadata = tokenState.info.metadata;
						const extractedTicker = getTokenTicker(metadata);
						const extractedName = getTokenDisplayName(metadata);
						const { decimalPlaces: extractedDecimals } = extractDecimalsAndFieldTypeFromMetadata(metadata);
						// Use metadata values with info fields as fallback
						ticker = extractedTicker || infoTicker || ticker;
						name = extractedName || infoName || extractedTicker || infoTicker || name;
						decimalPlaces = extractedDecimals;
					} else if (infoTicker || infoName) {
						// Fallback: use info fields when no metadata is present
						ticker = infoTicker || ticker;
						name = infoName || infoTicker || name;
					}
				} catch (err) {
					secureLogger.warn('StorageWithdraw: failed to fetch token metadata', { tokenAddress, err });
				}

				const isBaseToken = tokenAddress === baseTokenAddr;
				const formatted = formatTokenAmountWithCommas(amount, decimalPlaces);

				loadedAssets.push({
					tokenAddress,
					amount,
					formatted,
					ticker,
					name,
					isBaseToken,
					metadata,
					decimalPlaces
				});
			}

			// Sort: Base token first, then by amount (desc)
			loadedAssets.sort((a, b) => {
				if (a.isBaseToken) return -1;
				if (b.isBaseToken) return 1;
				if (b.amount > a.amount) return 1;
				if (b.amount < a.amount) return -1;
				return 0;
			});

			setAssets(loadedAssets);
		} catch (error) {
			const errorDetails = error instanceof Error
				? { message: error.message, stack: error.stack }
				: JSON.stringify(error);
			secureLogger.error('StorageWithdraw: failed to load assets', errorDetails);
		} finally {
			setLoadingAssets(false);
		}
	}, [client, storageAddress]);

	useEffect(() => {
		void loadAssets();
	}, [loadAssets]);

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

	const handleAssetClick = useCallback((asset: AssetRow) => {
		handleWithdrawFieldChange('tokenAddress', asset.tokenAddress);
		setTokenSelectorOpen(false);
	}, [handleWithdrawFieldChange]);

	const handleSelectContact = useCallback((contact: ContactRecord) => {
		handleWithdrawFieldChange('recipient', contact.address);
		setContactsMenuOpen(false);
	}, [handleWithdrawFieldChange]);

	const handleReview = useCallback(() => {
		if (!client || !storageAddress) {
			setWithdrawErrors({ form: 'Unlock your wallet to withdraw from storage.' });
			return;
		}

		const validation = Schema.validateEither(WithdrawFormSchema)(withdrawForm);
		if (Either.isLeft(validation)) {
			const fieldErrors: { tokenAddress?: string; recipient?: string; amount?: string; form?: string } = {};
			const issues = ParseResult.ArrayFormatter.formatIssueSync(validation.left.issue);
			for (const issue of issues) {
				const field = issue.path[0];
				if (field === 'tokenAddress' || field === 'recipient' || field === 'amount') {
					fieldErrors[field] = issue.message;
				}
			}
			setWithdrawErrors(fieldErrors);
			return;
		}

		// Additional balance check
		const selectedAsset = assets.find(a => a.tokenAddress === validation.right.tokenAddress);
		const decimals = selectedAsset?.decimalPlaces ?? 0;
		let amountBigInt: bigint;
		try {
			amountBigInt = parseDecimalStringToBigInt(validation.right.amount, decimals);
		} catch {
			setWithdrawErrors({ amount: 'Invalid amount.' });
			return;
		}

		if (selectedAsset && amountBigInt > selectedAsset.amount) {
			setWithdrawErrors({ amount: 'Insufficient balance.' });
			return;
		}

		setWithdrawErrors({});
		setStep('review');
	}, [client, storageAddress, withdrawForm, assets]);

	const handleWithdraw = useCallback(async () => {
		if (!client || !storageAddress) return;

		try {
			setWithdrawing(true);
			setWithdrawErrors({});

			// Re-validate just in case
			const validation = Schema.validateEither(WithdrawFormSchema)(withdrawForm);
			if (Either.isLeft(validation)) {
				setStep('form');
				return;
			}

			const storageAccount = KeetaNet.lib.Account.fromPublicKeyString(storageAddress);
			const recipientAccount = KeetaNet.lib.Account.fromPublicKeyString(validation.right.recipient);

			const builder = client.initBuilder();
			const signerAccount = assertSignerAccount(client.account ?? client.signer ?? undefined);
			builder.updateAccounts({
				account: client.account,
				signer: signerAccount
			});

			const signerAddress = signerAccount.publicKeyString?.get?.() ?? signerAccount.publicKeyString?.toString?.() ?? '';
			if (!signerAddress) {
				const message = 'Unable to resolve signer address for withdraw';
				setWithdrawErrors({ form: message });
				showToast(message, 'error');
				setStep('review');
				return;
			}

			try {
				const [aclRaw, storageStateRaw] = await Promise.all([
					client.listACLsByEntity({ account: storageAccount }),
					client.state({ account: storageAccount })
				]);

				const aclEntries = Array.isArray(aclRaw) ? aclRaw : [];
				const defaultPermission = readAccountDefaultPermission(storageStateRaw.info);
				const missingFlags = computeMissingWithdrawFlags({
					signerAddress,
					aclEntries,
					defaultPermission
				});

				try {
					globalThis.console?.log?.('[StorageWithdraw] permission precheck', {
						storageAddress,
						signerAddress,
						aclCount: aclEntries.length,
						defaultPermissionType: defaultPermission === null ? 'null' : typeof defaultPermission,
						missingFlags
					});
				} catch {
					// ignore logging failures
				}

				if (missingFlags.length > 0) {
					const missingList = missingFlags.join(', ');
					const message = `Missing storage permissions: ${missingList}. Ask the storage owner to grant access or enable public access.`;
					setWithdrawErrors({ form: message });
					showToast(message, 'error');
					setStep('review');
					return;
				}
			} catch (error) {
				secureLogger.warn('StorageWithdraw: permission pre-check failed', error);
			}

			const selectedAsset = assets.find(a => a.tokenAddress === validation.right.tokenAddress);
			const decimals = selectedAsset?.decimalPlaces ?? 0;
			const amountBigInt = parseDecimalStringToBigInt(validation.right.amount, decimals);

			const tokenAccount = KeetaNet.lib.Account.fromPublicKeyString(
				validation.right.tokenAddress.trim()
			) as unknown as Parameters<typeof builder.send>[2];

			// Pass { account: storageAccount } as the 5th parameter to specify the sender context
			// This tells the SDK that the transfer originates from the storage account
			builder.send(recipientAccount, amountBigInt, tokenAccount, undefined, { account: storageAccount });

			// Transition to processing state
			setStep('processing');

			// Minimum wait time for UX
			const waitPromise = new Promise(resolve => setTimeout(resolve, SHORT_WAIT_TIME));

			await Promise.all([
				client.publishBuilder(builder),
				waitPromise
			]);

			// The withdrawal moved funds out of storage and paid a fee.
			await invalidateTokenBalancesQueries(queryClient);

			setWithdrawForm({ tokenAddress: '', recipient: '', amount: '' });
			setStep('result');
			void loadAssets();
			// onBack(); // Removed automatic close
		} catch (e) {
			secureLogger.error('StorageWithdraw: failed to withdraw from storage', e);
			const message = (() => {
				if (e instanceof Error && e.message) {
					return (`Failed to withdraw from storage: ${e.message}`);
				}
				if (typeof e === 'string' && e.trim().length > 0) {
					return (`Failed to withdraw from storage: ${e}`);
				}
				return ('Failed to withdraw from storage. Please check the details and try again.');
			})();

			try {
				globalThis.console?.log?.('[StorageWithdraw] publishBuilder failed', {
					message
				});
			} catch {
				// ignore logging failures
			}

			setWithdrawErrors({ form: message });
			showToast(message, 'error');
			setStep('review'); // Go back to review on error
		} finally {
			setWithdrawing(false);
		}
	}, [client, storageAddress, withdrawForm, loadAssets, assets]);
	const hasAccessToManage = !!account && !!client;
	const selectedAsset = assets.find(a => a.tokenAddress === withdrawForm.tokenAddress);

	const getPageTitle = () => {
		switch (step) {
			case 'review': return 'Review Transaction';
			case 'processing': return 'Processing';
			case 'result': return 'Transaction Complete';
			default: return 'Withdraw Assets';
		}
	};

	const getPageSubtitle = () => {
		switch (step) {
			case 'review': return 'Double check the details before sending.';
			case 'processing': return 'Sending your transaction to the network.';
			case 'result': return 'Your assets have been sent successfully.';
			default: return 'Transfer tokens from this storage account.';
		}
	};

	const getTitleIcon = () => {
		switch (step) {
			case 'processing': return <Clock size={16} />;
			case 'result': return <CheckCircle2 size={16} />;
			case 'review': return undefined;
			default: return <Send size={16} />;
		}
	};

	let footerContent: React.ReactNode = null;

	if (step === 'form') {
		footerContent = (
			<ActionButton
				label="Review Transaction"
				icon={<Send size={16} />}
				variant="primary"
				fullWidth
				onClick={handleReview}
				disabled={withdrawing || !hasAccessToManage || !withdrawForm.tokenAddress || !withdrawForm.recipient || !withdrawForm.amount}
			/>
		);
	} else if (step === 'review') {
		footerContent = (
			<ActionButton
				label={withdrawing ? 'Processing...' : 'Confirm Send'}
				icon={withdrawing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
				variant="primary"
				fullWidth
				onClick={handleWithdraw}
				disabled={withdrawing}
			/>
		);
	}

	return (
		<PopupShellAction
			onBack={(step === 'processing' || step === 'result') ? undefined : (step === 'review' ? () => setStep('form') : onBack)}
			className="send-flow-shell"
			footer={footerContent}
		>
			<div className="send-flow token-form-page">
				{(step !== 'processing' && step !== 'result') && (
					<PopupPageHeader
						title={getPageTitle()}
						subtitle={getPageSubtitle()}
					/>
				)}

				{step === 'processing' ? (
					<div className="send-processing" role="status" aria-live="polite">
						<div className="send-processing-content">
							<div className="send-processing-visual">
								{processingVideoError ? (
									<div className="send-processing-fallback" role="img" aria-label="Keeta avatar">
										KEETA
									</div>
								) : (
									<video
										className="send-processing-video"
										autoPlay
										loop
										muted
										playsInline
										onError={() => setProcessingVideoError(true)}
										onLoadedData={() => setProcessingVideoError(false)}
									>
										<source src={PROCESSING_AVATAR_URL} type="video/mp4" />
										Your browser does not support the video tag.
									</video>
								)}
							</div>
							<h2 className="send-processing-title">Processing Transaction</h2>
							<p className="send-processing-description">
								Please wait while your transaction is being processed...
							</p>
						</div>
					</div>
				) : step === 'result' ? (
					<div className="send-result" role="status" aria-live="polite">
						<div className="send-result-content">
							<div className="send-result-icon">
								<CheckCircle2 size={48} />
							</div>
							<h2 className="send-result-title">Transaction Complete</h2>
							<p className="send-result-description">Your withdrawal was successful.</p>
							<div className="mt-8 w-full max-w-xs mx-auto">
								<Button
									type="button"
									variant="primary"
									className="w-full"
									onClick={onBack}
								>
									Close
								</Button>
							</div>
						</div>
					</div>
				) : step === 'form' ? (
					<>
						{/* From Section */}
						<div className="token-field-section">
							<h3 className="send-section-title">From</h3>
							<FromSelector
								walletName="Storage Account"
								address={shortAddress(storageAddress)}
							/>
						</div>

						{/* Recipient Address Section - matching SendFlow "To address" */}
						<div className="token-field-section">
							<div className="send-section-header">
								<h3 className="send-section-title">To address</h3>
								<Button
									type="button"
									className="send-contacts-button"
									onClick={() => setContactsMenuOpen(true)}
									variant="surface"
								>
									<UserRoundPlus size={16} />
									<span>Contacts</span>
									<ChevronDown size={14} />
								</Button>
							</div>
							<div className="send-input-wrapper">
								<Input
									type="text"
									className="send-input"
									placeholder="Enter a valid Keeta address"
									value={withdrawForm.recipient}
									onChange={(event) => handleWithdrawFieldChange('recipient', event.target.value)}
									disabled={withdrawing}
									autoComplete="off"
								/>
								{withdrawErrors.recipient ? (
									<span className="send-field-error" role="alert">
										{withdrawErrors.recipient}
									</span>
								) : null}
							</div>
						</div>

						{/* Amount Section - matching SendFlow "Amount (Token)" */}
						<div className="token-field-section">
							<div className="send-section-header">
								<h3 className="send-section-title">Amount (Token)</h3>
								<Button
									type="button"
									className="send-max-button"
									onClick={() => selectedAsset && handleWithdrawFieldChange('amount', selectedAsset.formatted)}
									variant="surface"
									disabled={!selectedAsset}
								>
									Available: {selectedAsset?.formatted ?? '0'}
								</Button>
							</div>
							<div className="send-amount-input-container">
								<Button
									type="button"
									className="send-token-selector"
									onClick={() => setTokenSelectorOpen(true)}
									variant="surface"
								>
									{selectedAsset ? (
										<>
											<div className="send-token-icon">
												{(() => {
													let iconSrc: string | null = null;
													try {
														let iconData = selectedAsset.metadata ? getTokenIconFromMetadata(selectedAsset.metadata) : null;
														if (!iconData && selectedAsset.ticker === 'KTA') {
															iconData = getBaseTokenIcon();
														}
														if (iconData) iconSrc = getTokenIconDataUrl(iconData);
													} catch { }
													if (!iconSrc) {
														const cryptoIconUrl = selectedAsset.ticker ? getCryptoIconUrl(selectedAsset.ticker) : undefined;
														if (cryptoIconUrl) {
															iconSrc = cryptoIconUrl;
														} else {
															const fb = createFallbackTokenIcon(selectedAsset.ticker);
															iconSrc = getTokenIconDataUrl(fb);
														}
													}
													return <img src={iconSrc} alt={`${selectedAsset.ticker} icon`} />;
												})()}
											</div>
											<span className="send-token-symbol">{selectedAsset.ticker || '—'}</span>
										</>
									) : (
										<span className="send-token-placeholder">Select Token</span>
									)}
									<ChevronDown size={12} />
								</Button>
								<Input
									type="text"
									className="send-amount-input"
									value={withdrawForm.amount}
									onChange={(event) => handleWithdrawFieldChange('amount', event.target.value)}
									placeholder="0.00"
									inputMode="decimal"
									autoComplete="off"
									disabled={withdrawing}
								/>
							</div>
							{withdrawErrors.amount ? (
								<span className="send-field-error" role="alert">
									{withdrawErrors.amount}
								</span>
							) : null}
							{withdrawErrors.tokenAddress ? (
								<span className="send-field-error" role="alert">
									{withdrawErrors.tokenAddress}
								</span>
							) : null}
						</div>

						{/* Form-level error */}
						<div
							className="send-form-error"
							role="alert"
							aria-live="polite"
							aria-atomic="true"
						>
							{withdrawErrors.form ?? ''}
						</div>



						{/* Token Selector Modal */}
						{tokenSelectorOpen && (
							<div className="send-token-menu-backdrop" onClick={() => setTokenSelectorOpen(false)}>
								<div
									className="send-token-menu"
									role="dialog"
									aria-labelledby="token-menu-title"
									aria-modal="true"
									onClick={(e) => e.stopPropagation()}
								>
									<div className="send-token-menu-header">
										<h3 id="token-menu-title" className="send-token-menu-title">Select Token</h3>
										<Button
											type="button"
											className="send-token-menu-close"
											onClick={() => setTokenSelectorOpen(false)}
											aria-label="Close token menu"
											variant="ghost"
										>
											<ArrowLeft size={16} />
										</Button>
									</div>
									<div className="send-token-menu-content">
										<div className="send-token-menu-list">
											{loadingAssets ? (
												<div className="flex items-center justify-center py-4 text-muted">
													<Loader2 size={16} className="animate-spin mr-2" />
													<span>Loading balances...</span>
												</div>
											) : assets.length === 0 ? (
												<div className="text-sm text-muted pl-1 py-4 text-center">
													No assets found in this storage.
												</div>
											) : (
												<ul role="listbox" aria-label="Available tokens">
													{assets.map((asset) => {
														let iconSrc: string | null = null;
														try {
															let iconData = asset.metadata ? getTokenIconFromMetadata(asset.metadata) : null;
															if (!iconData && asset.ticker === 'KTA') {
																iconData = getBaseTokenIcon();
															}
															if (iconData) iconSrc = getTokenIconDataUrl(iconData);
														} catch { }

														if (!iconSrc) {
															const cryptoIconUrl = asset.ticker ? getCryptoIconUrl(asset.ticker) : undefined;
															if (cryptoIconUrl) {
																iconSrc = cryptoIconUrl;
															} else {
																const fb = createFallbackTokenIcon(asset.ticker);
																iconSrc = getTokenIconDataUrl(fb);
															}
														}

														const fallbackLabel = asset.ticker?.substring(0, 2).toUpperCase() || 'T';
														const displayName =
															(asset.name === 'Keeta Token' || asset.name === 'Keeta' || asset.name === 'KeetaNet Base Token for the Network') && asset.ticker === 'KTA'
																? 'Keeta'
																: asset.name || 'Unknown';

														const isSelected = withdrawForm.tokenAddress === asset.tokenAddress;

														return (
															<li
																key={asset.tokenAddress}
																className={`token-card token-card--clickable${isSelected ? ' token-card--selected' : ''}`}
																onClick={() => handleAssetClick(asset)}
																role="option"
																aria-selected={isSelected}
																tabIndex={0}
																onKeyDown={(e) => {
																	if (e.key === 'Enter' || e.key === ' ') {
																		e.preventDefault();
																		handleAssetClick(asset);
																	}
																}}
															>
																<div className="token-card-icon">
																	{iconSrc ? (
																		<img src={iconSrc} alt={`${asset.ticker} icon`} />
																	) : (
																		<div className="token-card-fallback">
																			<span>{fallbackLabel}</span>
																		</div>
																	)}
																</div>
																<div className="token-card-meta">
																	<span className="token-card-name">{displayName}</span>
																	{asset.ticker ? <span className="token-card-symbol">{asset.ticker}</span> : null}
																</div>
																<div className="token-card-amount">
																	<span className="token-card-amount-value">{asset.formatted}</span>
																	{asset.ticker ? <span className="token-card-amount-ticker">{asset.ticker}</span> : null}
																</div>
															</li>
														);
													})}
												</ul>
											)}
										</div>
									</div>
								</div>
							</div>
						)}

						{/* Contacts Menu Modal */}
						{contactsMenuOpen && (
							<div className="send-contacts-menu-backdrop" onClick={() => setContactsMenuOpen(false)}>
								<div
									className="send-contacts-menu"
									role="dialog"
									aria-modal="true"
									onClick={(e) => e.stopPropagation()}
								>
									<div className="send-contacts-menu-header">
										<h3 className="send-contacts-menu-title">Select Contact</h3>
										<Button
											type="button"
											className="send-contacts-menu-close"
											onClick={() => setContactsMenuOpen(false)}
											aria-label="Close contact menu"
											variant="ghost"
										>
											<ArrowLeft size={16} />
										</Button>
									</div>
									<div className="send-contacts-menu-content">
										{loadingContacts ? (
											<div className="send-contacts-loading">Loading contacts...</div>
										) : (
											<ul className="send-contacts-menu-list">
												{/* Add Contact Row */}
												<li>
													<Button
														type="button"
														className="send-contacts-menu-item send-contacts-menu-item--add"
														onClick={() => {
															setContactsMenuOpen(false);
															onNavigateToAddContact?.();
														}}
														variant="surface"
													>
														<div className="send-contacts-menu-avatar" aria-hidden="true">
															<Plus size={16} />
														</div>
														<div className="send-contacts-menu-info">
															<span className="send-contacts-menu-name">Add a new contact</span>
														</div>
													</Button>
												</li>
												{/* Existing Contacts */}
												{contacts.map((contact) => (
													<li key={contact.id}>
														<Button
															type="button"
															className="send-contacts-menu-item"
															onClick={() => handleSelectContact(contact)}
															variant="surface"
														>
															<div className="send-contacts-menu-avatar" aria-hidden="true">
																<UserRoundPlus size={16} />
															</div>
															<div className="send-contacts-menu-info">
																<span className="send-contacts-menu-name">{contact.name}</span>
																<span className="send-contacts-menu-address">{shortAddress(contact.address)}</span>
															</div>
														</Button>
													</li>
												))}
											</ul>
										)}
									</div>
								</div>
							</div>
						)}
					</>
				) : (
					<div className="send-review-container">
						<section className="send-review-section">
							<div className="send-review-list">
								{/* Storage Account (From) */}
								<div className="send-review-list-item">
									<span className="send-review-label">From Storage</span>
									<div className="send-review-value-group">
										<span className="send-review-value">Storage Account</span>
										<div className="send-review-address">
											<Wallet size={14} className="wallet-icon" />
											<span className="send-review-subvalue">{shortAddress(storageAddress)}</span>
										</div>
									</div>
								</div>

								{/* Recipient (To) */}
								<div className="send-review-list-item">
									<span className="send-review-label">To</span>
									<div className="send-review-value-group">
										<span className="send-review-value">{shortAddress(withdrawForm.recipient)}</span>
										<div className="send-review-address">
											<Wallet size={14} className="wallet-icon" />
											<span className="send-review-subvalue">{shortAddress(withdrawForm.recipient)}</span>
										</div>
									</div>
								</div>

								{/* Amount & Token */}
								<div className="send-review-list-item">
									<span className="send-review-label">Amount</span>
									<div className="send-review-value-group">
										<span className="send-review-value send-review-value--number">
											{withdrawForm.amount}
										</span>
										<div className="send-review-token-symbol">
											<span>{selectedAsset?.ticker || 'TOKEN'}</span>
											{selectedAsset && (
												<div className="send-review-token-icon">
													{(() => {
														let iconSrc: string | null = null;
														try {
															const iconData = selectedAsset.metadata ? getTokenIconFromMetadata(selectedAsset.metadata) : null;
															if (iconData) iconSrc = getTokenIconDataUrl(iconData);
														} catch { }
														if (!iconSrc) {
															const cryptoIconUrl = selectedAsset.ticker ? getCryptoIconUrl(selectedAsset.ticker) : undefined;
															if (cryptoIconUrl) {
																iconSrc = cryptoIconUrl;
															} else {
																const fb = createFallbackTokenIcon(selectedAsset.ticker);
																iconSrc = getTokenIconDataUrl(fb);
															}
														}
														return <img src={iconSrc} alt="" />;
													})()}
												</div>
											)}
										</div>
									</div>
								</div>
							</div>
						</section>

						{withdrawErrors.form && (
							<div
								className="send-form-error"
								role="alert"
								aria-live="polite"
								aria-atomic="true"
							>
								{withdrawErrors.form ?? ''}
							</div>
						)}
					</div>
				)}

			</div>
		</PopupShellAction>
	);
};
