import React, { useCallback, useEffect, useState } from 'react';
import { QrCode, Copy, Check } from 'lucide-react';
import { QRCode } from 'react-qrcode-logo';
import { Button } from '~/components/shadcn';
import { PopupPageHeader } from './components/PopupPageHeader';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { useTokenService } from '~/lib/token-service';
import { AssetMovement } from '@keetanetwork/anchor';
import type { AssetLocationLike, MovableAsset } from '@keetanetwork/anchor/services/asset-movement/common.js';
import './pages/receive.css';

const BASE_NETWORK_ICON_URL = new URL('../../../../icons/base-network-logo.png', import.meta.url).href;
const KEETA_NETWORK_ICON_URL = new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href;

const ASSET_MOVEMENT_KEETA_MAINNET_ID = 21378n;
const ASSET_MOVEMENT_KEETA_TESTNET_ID = 1413829460n;
const ASSET_MOVEMENT_BASE_CHAIN_ID = 8453n;

type ReceiveView = 'chains' | 'qr';
type ReceiveChain = 'keeta' | 'base';

type ReceiveFlowProps = {
	onBack: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onViewSupportedTokens?: () => void;
};

// Chain configuration with icons and names
const CHAIN_CONFIG = {
	keeta: {
		name: 'Keeta Network',
		description: 'Receive KTA and tokens on Keeta',
		iconBg: 'linear-gradient(135deg, #6366f1, #8b5cf6)'
	},
	base: {
		name: 'Base',
		description: 'Receive via Base chain bridge',
		iconBg: 'linear-gradient(135deg, #0052ff, #3b82f6)'
	}
} as const;

const ReceiveFlow: React.FC<ReceiveFlowProps> = ({ onBack, onFooterChange, onViewSupportedTokens }) => {
	const { client, account, network } = useKeeta(
		(state) => ({
			client: state.client,
			account: state.account,
			network: state.network
		}),
		shallow
	);

	const { baseTokenAddress } = useTokenService();
	const address = account?.publicKeyString?.toString?.() ?? '';

	const [view, setView] = useState<ReceiveView>('chains');
	const [selectedChain, setSelectedChain] = useState<ReceiveChain | null>(null);
	const [copied, setCopied] = useState(false);
	const copyTimeoutRef = React.useRef<number | null>(null);

	// Base/Anchor specific state
	const [anchorDepositAddress, setAnchorDepositAddress] = useState<string | null>(null);
	const [anchorLoading, setAnchorLoading] = useState(false);
	const [anchorError, setAnchorError] = useState<string | null>(null);

	const assetMovementClient = React.useMemo(() => {
		if (!client) {
			return null;
		}

		try {
			return new AssetMovement.Client(client);
		} catch (error) {
			secureLogger.warn('Failed to initialize asset movement client', error);
			return null;
		}
	}, [client]);

	const handleCopyAddress = useCallback(async () => {
		const addressToCopy = selectedChain === 'base' ? anchorDepositAddress : address;
		if (!addressToCopy) {
			return;
		}

		try {
			await copyTextToClipboardSecure(addressToCopy);
			setCopied(true);
			if (copyTimeoutRef.current) {
				clearTimeout(copyTimeoutRef.current);
			}
			copyTimeoutRef.current = window.setTimeout(() => {
				setCopied(false);
				copyTimeoutRef.current = null;
			}, 2000);
		} catch (error) {
			secureLogger.error('Failed to copy address', error);
		}
	}, [address, anchorDepositAddress, selectedChain]);

	const handleCreateAnchorDepositAddress = useCallback(async () => {
		if (!assetMovementClient || !baseTokenAddress || !address) {
			setAnchorError('Anchor receive is not available.');
			setAnchorDepositAddress(null);
			return;
		}

		// Base chain receive is only supported on mainnet
		if (network !== 'main') {
			setAnchorError('Base chain receive is only available on mainnet.');
			setAnchorDepositAddress(null);
			return;
		}

		const currentKeetaChainId = ASSET_MOVEMENT_KEETA_MAINNET_ID;

		// Check localStorage cache first
		const cacheKey = `keythings:anchor-deposit:${address}:${network}`;
		try {
			const cachedData = localStorage.getItem(cacheKey);
			if (cachedData) {
				const parsed = safeParseJsonSimple(cachedData) as { address: string; timestamp: number };
				const ageMs = Date.now() - parsed.timestamp;
				const oneDayMs = 24 * 60 * 60 * 1000;
				if (parsed.address && ageMs < oneDayMs) {
					setAnchorDepositAddress(parsed.address);
					setAnchorLoading(false);
					return;
				}
			}
		} catch {
			// Ignore cache errors, proceed to fetch
		}

		setAnchorLoading(true);
		setAnchorError(null);

		try {
			const keetaLocation: AssetLocationLike = `chain:keeta:${currentKeetaChainId}` as AssetLocationLike;
			const baseLocation: AssetLocationLike = `chain:evm:${ASSET_MOVEMENT_BASE_CHAIN_ID}` as AssetLocationLike;

			const providers = await assetMovementClient.getProvidersForTransfer({
				asset: baseTokenAddress as MovableAsset,
				from: baseLocation,
				to: keetaLocation
			});

			if (!providers || providers.length === 0) {
				setAnchorError('No anchor providers available for this transfer route.');
				setAnchorDepositAddress(null);
				return;
			}

			const provider = providers[0];

			const response = await provider.createPersistentForwardingAddress({
				asset: baseTokenAddress as MovableAsset,
				destinationLocation: keetaLocation,
				destinationAddress: address,
				sourceLocation: baseLocation
			});

			if (!response || typeof response.address !== 'string') {
				setAnchorError('Invalid anchor deposit address received.');
				setAnchorDepositAddress(null);
				return;
			}

			// Cache the address in localStorage
			try {
				localStorage.setItem(cacheKey, JSON.stringify({ address: response.address, timestamp: Date.now() }));
			} catch {
				// Ignore cache write errors
			}

			setAnchorDepositAddress(response.address);
		} catch (error) {
			secureLogger.error('Failed to create anchor deposit address', error);
			setAnchorError('Unable to contact anchor service.');
			setAnchorDepositAddress(null);
		} finally {
			setAnchorLoading(false);
		}
	}, [address, assetMovementClient, baseTokenAddress, network]);

	// Hydrate anchor address from cache on mount
	useEffect(() => {
		if (!address) return;

		const cacheKey = `keythings:anchor-deposit:${address}:${network}`;
		try {
			const cachedData = localStorage.getItem(cacheKey);
			if (cachedData) {
				const parsed = safeParseJsonSimple(cachedData) as { address: string; timestamp: number };
				const ageMs = Date.now() - parsed.timestamp;
				const oneDayMs = 24 * 60 * 60 * 1000;
				if (parsed.address && ageMs < oneDayMs) {
					setAnchorDepositAddress(parsed.address);
				}
			}
		} catch {
			// Ignore cache errors
		}
	}, [address, network]);

	const handleChainSelect = useCallback(
		(chain: ReceiveChain) => {
			setSelectedChain(chain);
			setCopied(false);
			setView('qr');

			if (chain === 'base') {
				void handleCreateAnchorDepositAddress();
			}
		},
		[handleCreateAnchorDepositAddress]
	);

	const handleBackToChains = useCallback(() => {
		setView('chains');
		setSelectedChain(null);
		setCopied(false);
		// Preserve cached anchor address - don't clear it
		setAnchorError(null);
		setAnchorLoading(false);
	}, []);

	// Cleanup timeout on unmount
	useEffect(() => {
		return () => {
			if (copyTimeoutRef.current) {
				clearTimeout(copyTimeoutRef.current);
			}
		};
	}, []);

	// Update footer with Close button
	useEffect(() => {
		if (onFooterChange) {
			onFooterChange(
				<Button
					type="button"
					variant="primary"
					size="default"
					className="receive-close-btn"
					onClick={onBack}
					style={{ width: '100%' }}
				>
					Close
				</Button>
			);
		}

		return () => {
			if (onFooterChange) {
				onFooterChange(null);
			}
		};
	}, [onBack, onFooterChange]);

	const shortenAddress = (addr: string): string => {
		if (addr.length <= 16) return addr;
		return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
	};

	const getDisplayAddress = (): string => {
		if (selectedChain === 'base') {
			return anchorDepositAddress ?? '';
		}
		return address;
	};

	const getChainTitle = (): string => {
		if (!selectedChain) return 'Receive Address';
		return `Your ${CHAIN_CONFIG[selectedChain].name} Address`;
	};

	// Render chain selection list
	if (view === 'chains') {
		return (
			<div className="receive-flow">
				<PopupPageHeader
					title="Select Network"
					subtitle="Choose a network to receive funds on"
				/>
				<div className="receive-chains-list">
					{(['keeta', 'base'] as const).map((chain) => (
						<div
							key={chain}
							className="receive-chain-card"
							role="button"
							tabIndex={0}
							onClick={() => handleChainSelect(chain)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									handleChainSelect(chain);
								}
							}}
						>
							<div className="receive-chain-icon">
								<img src={chain === 'keeta' ? KEETA_NETWORK_ICON_URL : BASE_NETWORK_ICON_URL} alt={CHAIN_CONFIG[chain].name} />
							</div>
							<div className="receive-chain-info">
								<span className="receive-chain-name">{CHAIN_CONFIG[chain].name}</span>
								<span className="receive-chain-address">
									{chain === 'base'
										? (anchorDepositAddress ? shortenAddress(anchorDepositAddress) : 'Select to generate address')
										: shortenAddress(address)}
								</span>
							</div>
							<div className="receive-chain-actions">
								<button
									type="button"
									className="receive-qr-btn"
									onClick={(e) => {
										e.stopPropagation();
										handleChainSelect(chain);
									}}
									title="Show QR Code"
								>
									<QrCode size={18} />
								</button>
								<button
									type="button"
									className="receive-copy-btn"
									onClick={(e) => {
										e.stopPropagation();
										setSelectedChain(chain);
										void handleCopyAddress();
									}}
									title="Copy Address"
								>
									<Copy size={18} />
								</button>
							</div>
						</div>
					))}
				</div>
			</div>
		);
	}

	// Render QR code view
	const displayAddress = getDisplayAddress();
	const isLoading = selectedChain === 'base' && anchorLoading;
	const hasError = selectedChain === 'base' && anchorError;

	return (
		<div className="receive-flow receive-qr-view">
			<PopupPageHeader title="Receive Address" subtitle={getChainTitle()} />

			<div className="receive-qr-container">
				{isLoading && (
					<div className="receive-qr-loading">
						<div className="receive-loading-spinner" />
						<span>Generating deposit address…</span>
					</div >
				)}

				{
					hasError && (
						<div className="receive-qr-error">
							<span>{anchorError}</span>
							{/* Don't show Retry for testnet - it won't help */}
							{network === 'main' && (
								<Button
									type="button"
									variant="surface"
									size="compact"
									onClick={() => void handleCreateAnchorDepositAddress()}
								>
									Retry
								</Button>
							)}
						</div>
					)
				}

				{
					!isLoading && !hasError && displayAddress && (
						<>
							<div className="receive-qr-frame">
								<QRCode
									value={displayAddress}
									size={180}
									logoImage={selectedChain === 'keeta' ? KEETA_NETWORK_ICON_URL : BASE_NETWORK_ICON_URL}
									logoWidth={44}
									logoHeight={44}
									removeQrCodeBehindLogo={true}
									logoPaddingStyle="circle"
									qrStyle="dots"
									ecLevel="H"
									id="receive-qr-code"
								/>
							</div>

							<div className="receive-address-display">
								<span className="receive-full-address">{displayAddress}</span>
								<button type="button" className="receive-copy-action-inline" onClick={handleCopyAddress} title="Copy Address">
									{copied ? <Check size={16} className="text-success" /> : <Copy size={16} />}
								</button>
							</div>

							<div className="receive-disclaimer">
								<span>This can only be used to receive </span>
								{onViewSupportedTokens ? (
									<button type="button" className="receive-supported-link" onClick={onViewSupportedTokens}>
										compatible tokens
									</button>
								) : (
									<span>compatible tokens</span>
								)}
								<span>.</span>
							</div>
						</>
					)
				}
			</div >
		</div >
	);
};

export default ReceiveFlow;
