import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Check, X } from 'lucide-react';
import { QRCode } from 'react-qrcode-logo';
import { Button } from '@keythings/extension-ui';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { createFallbackTokenIcon, getTokenIconDataUrl, getTokenIconFromMetadata } from '~/lib/keeta-amount-utils';
import { processTokenMetadata, useTokenService } from '~/lib/token-service';
import { AssetMovement, getDefaultResolverConfig, lib as AnchorLib } from '~/lib/platform/keeta-anchor';
import type { AssetLocationLike, MovableAsset } from '~/lib/platform/keeta-anchor';
import { z } from 'zod';

import { NETWORK_ICONS, getCryptoIconUrl } from './lib/assets';
const BASE_NETWORK_ICON_URL = NETWORK_ICONS.base;
const KEETA_NETWORK_ICON_URL = NETWORK_ICONS.keeta;

const ASSET_MOVEMENT_KEETA_MAINNET_ID = 21378n;
const ASSET_MOVEMENT_KEETA_TESTNET_ID = 1413829460n;

type ReceiveView = 'chains' | 'assets' | 'qr';

type ReceiveChainType = 'keeta' | 'anchor';

type ReceiveChainOption = {
	id: string;
	type: ReceiveChainType;
	name: string;
	iconUrl?: string;
	location?: AssetLocationLike;
	assets: string[];
};

type ReceiveAssetOption = {
	id: string;
	label: string;
	iconUrl?: string;
};

type ReceiveFlowProps = {
	onBack: () => void;
	onFooterChange?: (footer: React.ReactNode) => void;
	onViewSupportedTokens?: () => void;
};

const SupportedAssetsSchema = z.array(
	z.object({
		paths: z.array(
			z.object({
				pair: z.array(
					z.object({
						id: z.string(),
						location: z.string().optional()
					})
				).length(2)
			})
		)
	})
);

const ResolverTokensSchema = z.array(
	z.object({
		token: z.string().min(1),
		currency: z.string().min(1)
	})
);

const AnchorCacheEntrySchema = z.object({
	address: z.string().min(1),
	timestamp: z.number()
});

const EVM_CHAIN_LABELS: Record<string, { name: string; iconUrl?: string }> = {
	'1': { name: 'Ethereum', iconUrl: NETWORK_ICONS.ethereum },
	'137': { name: 'Polygon', iconUrl: NETWORK_ICONS.polygon },
	'42161': { name: 'Arbitrum One', iconUrl: NETWORK_ICONS.arbitrum },
	'43114': { name: 'Avalanche C-Chain', iconUrl: NETWORK_ICONS.avalanche },
	'8453': { name: 'Base', iconUrl: BASE_NETWORK_ICON_URL }
};

const isCurrencyCode = (value: string): boolean => /^[A-Z]{3}$/.test(value);

const isChainAssetId = (value: string): boolean =>
	value.startsWith('evm:') ||
	value.startsWith('solana:') ||
	value.startsWith('bitcoin:') ||
	value.startsWith('tron:');

const shortenAddress = (addr: string): string => {
	if (addr.length <= 16) return addr;
	return `${addr.slice(0, 8)}...${addr.slice(-6)}`;
};

const parseChainLocation = (location: string): { chainType: string; chainId: string } | null => {
	if (!location.startsWith('chain:')) {
		return null;
	}
	const [prefix, chainType, ...rest] = location.split(':');
	if (prefix !== 'chain' || !chainType || rest.length === 0) {
		return null;
	}
	return { chainType, chainId: rest.join(':') };
};

const getChainMeta = (location: string): { name: string; iconUrl?: string } => {
	const parsed = parseChainLocation(location);
	if (!parsed) {
		return { name: location };
	}

	if (parsed.chainType === 'evm') {
		const known = EVM_CHAIN_LABELS[parsed.chainId];
		if (known) {
			return known;
		}
		return { name: `EVM ${parsed.chainId}` };
	}

	if (parsed.chainType === 'solana') {
		return { name: 'Solana', iconUrl: NETWORK_ICONS.solana };
	}
	if (parsed.chainType === 'bitcoin') {
		return { name: 'Bitcoin', iconUrl: NETWORK_ICONS.bitcoin };
	}
	if (parsed.chainType === 'tron') {
		const label = parsed.chainId === 'mainnet' ? 'Tron' : `Tron (${parsed.chainId})`;
		return { name: label, iconUrl: NETWORK_ICONS.tron };
	}

	return { name: parsed.chainType.toUpperCase() };
};

const normalizeResolverCurrency = (currency: string): string => {
	const trimmed = currency.trim();
	if (!trimmed) {
		return currency;
	}
	return trimmed.startsWith('$') ? trimmed.slice(1) : trimmed;
};

const formatAssetLabel = (assetId: string): string => {
	if (isCurrencyCode(assetId)) {
		return assetId;
	}
	if (assetId.startsWith('evm:')) {
		return `EVM ${shortenAddress(assetId.slice(4))}`;
	}
	if (assetId.startsWith('solana:')) {
		return `Solana ${shortenAddress(assetId.slice(7))}`;
	}
	if (assetId.startsWith('bitcoin:')) {
		return `Bitcoin ${shortenAddress(assetId.slice(8))}`;
	}
	if (assetId.startsWith('tron:')) {
		return `Tron ${shortenAddress(assetId.slice(5))}`;
	}
	return shortenAddress(assetId);
};

const getChainIcon = (chain: ReceiveChainOption): string => {
	if (chain.iconUrl) {
		return chain.iconUrl;
	}
	const fallback = createFallbackTokenIcon(chain.name);
	return getTokenIconDataUrl(fallback);
};

const getFallbackIconUrl = (symbol: string): string => {
	const fallback = createFallbackTokenIcon(symbol);
	return getTokenIconDataUrl(fallback);
};

const ReceiveFlow: React.FC<ReceiveFlowProps> = ({ onBack, onFooterChange, onViewSupportedTokens }) => {
	const { client, account, network } = useKeeta(
		(state) => ({
			client: state.client,
			account: state.account,
			network: state.network
		}),
		shallow
	);

	const { baseTokenAddress, getTokenMetadata } = useTokenService();
	const address = account?.publicKeyString?.toString?.() ?? '';

	const [view, setView] = useState<ReceiveView>('chains');
	const [selectedChainId, setSelectedChainId] = useState<string | null>(null);
	const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
	const [assetOptions, setAssetOptions] = useState<ReceiveAssetOption[]>([]);
	const [copied, setCopied] = useState(false);
	const copyTimeoutRef = React.useRef<number | null>(null);

	// Base/Anchor specific state
	const [anchorDepositAddress, setAnchorDepositAddress] = useState<string | null>(null);
	const [anchorLoading, setAnchorLoading] = useState(false);
	const [anchorError, setAnchorError] = useState<string | null>(null);
	const [chainsLoading, setChainsLoading] = useState(false);
	const [chainsError, setChainsError] = useState<string | null>(null);
	const [anchorChains, setAnchorChains] = useState<ReceiveChainOption[]>([]);
	const [assetsLoading, setAssetsLoading] = useState(false);
	const [resolverTokenLabels, setResolverTokenLabels] = useState<Record<string, string>>({});
	const latestAnchorRequestRef = React.useRef<string | null>(null);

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

	const keetaChainId = network === 'main'
		? ASSET_MOVEMENT_KEETA_MAINNET_ID
		: network === 'test'
			? ASSET_MOVEMENT_KEETA_TESTNET_ID
			: null;

	useEffect(() => {
		if (!client) {
			setResolverTokenLabels({});
			return;
		}

		let cancelled = false;

		const fetchResolverTokens = async () => {
			try {
				const resolver = new AnchorLib.Resolver(getDefaultResolverConfig(client));
				const tokens = await resolver.listTokens();
				const parsed = ResolverTokensSchema.safeParse(tokens);
				if (!parsed.success) {
					if (!cancelled) {
						setResolverTokenLabels({});
					}
					secureLogger.warn('[ReceiveFlow] Invalid resolver token list');
					return;
				}

				const nextLabels: Record<string, string> = {};
				for (const entry of parsed.data) {
					const label = normalizeResolverCurrency(entry.currency);
					if (label) {
						nextLabels[entry.token] = label;
					}
				}

				if (!cancelled) {
					setResolverTokenLabels(nextLabels);
				}
			} catch (error) {
				if (!cancelled) {
					setResolverTokenLabels({});
				}
				secureLogger.warn('[ReceiveFlow] Failed to load resolver tokens', error);
			}
		};

		void fetchResolverTokens();

		return () => {
			cancelled = true;
		};
	}, [client]);

	const receiveChains = React.useMemo<ReceiveChainOption[]>(() => {
		const keetaChain: ReceiveChainOption = {
			id: 'keeta',
			type: 'keeta',
			name: 'Keeta Network',
			iconUrl: KEETA_NETWORK_ICON_URL,
			assets: ['keeta-address']
		};

		return [keetaChain, ...anchorChains];
	}, [anchorChains]);

	const selectedChain = receiveChains.find((chain) => chain.id === selectedChainId) ?? null;

	useEffect(() => {
		if (selectedChainId && !selectedChain) {
			setSelectedChainId(null);
			setSelectedAssetId(null);
			setView('chains');
		}
	}, [selectedChain, selectedChainId]);

	useEffect(() => {
		if (!assetMovementClient) {
			setAnchorChains([]);
			setChainsError(null);
			setChainsLoading(false);
			return;
		}

		if (!keetaChainId) {
			setAnchorChains([]);
			setChainsLoading(false);
			setChainsError('Anchor receive is not available.');
			return;
		}

		let cancelled = false;
		setChainsLoading(true);
		setChainsError(null);

		const keetaLocation: AssetLocationLike = `chain:keeta:${keetaChainId}` as AssetLocationLike;

		const fetchSupportedChains = async () => {
			try {
				const providers = await assetMovementClient.getProvidersForTransfer({
					to: keetaLocation
				});

				if (cancelled) {
					return;
				}

				const chainAssets = new Map<string, Set<string>>();

				for (const provider of providers ?? []) {
					const parsed = SupportedAssetsSchema.safeParse(provider.serviceInfo.supportedAssets ?? []);
					if (!parsed.success) {
						continue;
					}

					for (const supported of parsed.data) {
						for (const path of supported.paths ?? []) {
							for (const asset of path.pair ?? []) {
								if (!asset.location || !asset.location.startsWith('chain:')) {
									continue;
								}
								if (asset.location.startsWith('chain:keeta:')) {
									continue;
								}
								const existing = chainAssets.get(asset.location) ?? new Set<string>();
								existing.add(asset.id);
								chainAssets.set(asset.location, existing);
							}
						}
					}
				}

				const nextChains: ReceiveChainOption[] = Array.from(chainAssets.entries()).map(([location, assets]) => {
					const meta = getChainMeta(location);
					return ({
						id: location,
						type: 'anchor',
						name: meta.name,
						iconUrl: meta.iconUrl,
						location: location as AssetLocationLike,
						assets: Array.from(assets)
					});
				});

				nextChains.sort((a, b) => a.name.localeCompare(b.name));
				setAnchorChains(nextChains);
				setChainsLoading(false);
			} catch (error) {
				if (cancelled) {
					return;
				}
				secureLogger.warn('Failed to load anchor receive chains', error);
				setAnchorChains([]);
				setChainsError('Unable to load supported networks.');
				setChainsLoading(false);
			}
		};

		void fetchSupportedChains();

		return () => {
			cancelled = true;
		};
	}, [assetMovementClient, keetaChainId]);

	useEffect(() => {
		if (!selectedChain) {
			setAssetOptions([]);
			setAssetsLoading(false);
			return;
		}

		setAssetOptions([]);
		setAssetsLoading(true);
		let cancelled = false;

		const loadAssets = async () => {
			if (selectedChain.type === 'keeta') {
				setAssetOptions([{
					id: 'keeta-address',
					label: 'Keeta address (all tokens)',
					iconUrl: KEETA_NETWORK_ICON_URL
				}]);
				setAssetsLoading(false);
				return;
			}

			const options = await Promise.all(
				selectedChain.assets.map(async (assetId) => {
					const resolverLabel = resolverTokenLabels[assetId];
					if (resolverLabel) {
						const iconUrl = getCryptoIconUrl(resolverLabel) ?? getFallbackIconUrl(resolverLabel);
						return { id: assetId, label: resolverLabel, iconUrl };
					}

					if (isChainAssetId(assetId) || isCurrencyCode(assetId)) {
						const label = formatAssetLabel(assetId);
						const iconUrl = isChainAssetId(assetId)
							? getChainIcon(selectedChain)
							: getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
						return { id: assetId, label, iconUrl };
					}

					try {
						const processed = await processTokenMetadata(
							assetId,
							undefined,
							undefined,
							baseTokenAddress,
							getTokenMetadata
						);
						const label = processed.ticker || processed.name || assetId;
						const metadataIcon = processed.metadata
							? getTokenIconFromMetadata(processed.metadata)
							: null;
						const metadataIconUrl = metadataIcon ? getTokenIconDataUrl(metadataIcon) : undefined;
						const iconUrl = metadataIconUrl
							?? (processed.ticker ? getCryptoIconUrl(processed.ticker) : undefined)
							?? getFallbackIconUrl(label);
						return { id: assetId, label, iconUrl };
					} catch {
						const label = formatAssetLabel(assetId);
						const iconUrl = getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
						return { id: assetId, label, iconUrl };
					}
				})
			);

			if (!cancelled) {
				options.sort((a, b) => a.label.localeCompare(b.label));
				setAssetOptions(options);
				setAssetsLoading(false);
			}
		};

		void loadAssets();

		return () => {
			cancelled = true;
		};
	}, [baseTokenAddress, getTokenMetadata, resolverTokenLabels, selectedChain]);

	const handleCopyAddress = useCallback(async () => {
		const addressToCopy = selectedChain?.type === 'anchor' ? anchorDepositAddress : address;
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

	const handleCreateAnchorDepositAddress = useCallback(async (chain: ReceiveChainOption, assetId: string) => {
		if (!assetMovementClient || !address || !chain.location) {
			setAnchorError('Anchor receive is not available.');
			setAnchorDepositAddress(null);
			return;
		}

		if (!keetaChainId) {
			setAnchorError('Anchor receive is not available.');
			setAnchorDepositAddress(null);
			return;
		}

		const requestKey = `${chain.location}:${assetId}`;
		latestAnchorRequestRef.current = requestKey;

		const cacheKey = `keythings:anchor-deposit:${address}:${network ?? 'unknown'}:${chain.location}:${assetId}`;
		try {
			const cachedData = localStorage.getItem(cacheKey);
			if (cachedData) {
				const parsed = AnchorCacheEntrySchema.safeParse(safeParseJsonSimple(cachedData));
				if (parsed.success) {
					const ageMs = Date.now() - parsed.data.timestamp;
					const oneDayMs = 24 * 60 * 60 * 1000;
					if (ageMs < oneDayMs) {
						setAnchorDepositAddress(parsed.data.address);
						setAnchorLoading(false);
						return;
					}
				}
			}
		} catch {
			// Ignore cache errors, proceed to fetch
		}

		setAnchorLoading(true);
		setAnchorError(null);

		try {
			const keetaLocation: AssetLocationLike = `chain:keeta:${keetaChainId}` as AssetLocationLike;

			const providers = await assetMovementClient.getProvidersForTransfer({
				asset: assetId as MovableAsset,
				from: chain.location,
				to: keetaLocation
			});

			if (latestAnchorRequestRef.current !== requestKey) {
				return;
			}

			if (!providers || providers.length === 0) {
				setAnchorError('No anchor providers available for this transfer route.');
				setAnchorDepositAddress(null);
				return;
			}

			const provider = providers[0];

			const response = await provider.createPersistentForwardingAddress({
				asset: assetId as MovableAsset,
				destinationLocation: keetaLocation,
				destinationAddress: address,
				sourceLocation: chain.location
			});

			if (latestAnchorRequestRef.current !== requestKey) {
				return;
			}

			const parsedResponse = AnchorCacheEntrySchema.safeParse({
				address: response?.address,
				timestamp: Date.now()
			});

			if (!parsedResponse.success) {
				setAnchorError('Invalid anchor deposit address received.');
				setAnchorDepositAddress(null);
				return;
			}

			// Cache the address in localStorage
			try {
				localStorage.setItem(cacheKey, JSON.stringify(parsedResponse.data));
			} catch {
				// Ignore cache write errors
			}

			setAnchorDepositAddress(parsedResponse.data.address);
		} catch (error) {
			secureLogger.error('Failed to create anchor deposit address', error);
			setAnchorError('Unable to contact anchor service.');
			setAnchorDepositAddress(null);
		} finally {
			if (latestAnchorRequestRef.current === requestKey) {
				setAnchorLoading(false);
			}
		}
	}, [address, assetMovementClient, keetaChainId, network]);

	const handleChainSelect = useCallback((chainId: string) => {
		setSelectedChainId(chainId);
		setSelectedAssetId(null);
		setAnchorDepositAddress(null);
		setAnchorError(null);
		setCopied(false);
		setView('assets');
	}, []);

	const handleAssetSelect = useCallback((assetId: string) => {
		if (!selectedChain) {
			return;
		}
		setSelectedAssetId(assetId);
		setAnchorDepositAddress(null);
		setAnchorError(null);
		setCopied(false);
		setView('qr');

		if (selectedChain.type === 'anchor') {
			void handleCreateAnchorDepositAddress(selectedChain, assetId);
		}
	}, [handleCreateAnchorDepositAddress, selectedChain]);

	const handleBackToChains = useCallback(() => {
		setView('chains');
		setSelectedChainId(null);
		setSelectedAssetId(null);
		setCopied(false);
		setAnchorError(null);
		setAnchorLoading(false);
	}, []);

	const handleBackToAssets = useCallback(() => {
		setView('assets');
		setSelectedAssetId(null);
		setCopied(false);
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
				<ActionButton
					type="button"
					label="Close"
					icon={<X size={18} />}
					variant="primary"
					fullWidth
					onClick={onBack}
				/>
			);
		}

		return () => {
			if (onFooterChange) {
				onFooterChange(null);
			}
		};
	}, [onBack, onFooterChange]);

	const getDisplayAddress = (): string => {
		if (selectedChain?.type === 'anchor') {
			return anchorDepositAddress ?? '';
		}
		return address;
	};

	const getChainTitle = (): string => {
		if (!selectedChain) return 'Receive Address';
		const selectedAssetLabel = assetOptions.find((asset) => asset.id === selectedAssetId)?.label;
		if (selectedChain.type === 'anchor' && selectedAssetLabel) {
			return `${selectedChain.name} - ${selectedAssetLabel}`;
		}
		return selectedChain.name;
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
					{receiveChains.map((chain) => (
						<div
							key={chain.id}
							className="token-card token-card--clickable receive-chain-row"
							role="button"
							tabIndex={0}
							onClick={() => handleChainSelect(chain.id)}
							onKeyDown={(e) => {
								if (e.key === 'Enter' || e.key === ' ') {
									e.preventDefault();
									handleChainSelect(chain.id);
								}
							}}
						>
							<div className="token-card-icon" aria-hidden="true">
								<img src={getChainIcon(chain)} alt={chain.name} />
							</div>
							<div className="token-card-meta">
								<span className="token-card-name">{chain.name}</span>
								<span className="token-card-symbol receive-chain-address">
									{chain.type === 'keeta'
										? shortenAddress(address)
										: 'Select to choose token'}
								</span>
							</div>
						</div>
					))}
				</div>
				{chainsLoading && (
					<div className="receive-qr-loading">
						<div className="receive-loading-spinner" />
						<span>Loading networks...</span>
					</div>
				)}
				{chainsError && (
					<div className="receive-qr-error">
						<span>{chainsError}</span>
					</div>
				)}
			</div>
		);
	}

	if (view === 'assets') {
		if (!selectedChain) {
			return null;
		}

		return (
			<div className="receive-flow">
				<button type="button" className="receive-back-link" onClick={handleBackToChains}>
					Back
				</button>
				<PopupPageHeader
					title="Select Token"
					subtitle={`Choose a token to receive on ${selectedChain.name}`}
				/>
				<div className="receive-chains-list">
					{assetOptions.map((asset) => {
						const assetHint = selectedChain.type === 'keeta' ? '' : formatAssetLabel(asset.id);
						const iconUrl = asset.iconUrl ?? getChainIcon(selectedChain);
						return (
							<div
								key={asset.id}
								className="token-card token-card--clickable receive-chain-row"
								role="button"
								tabIndex={0}
								onClick={() => handleAssetSelect(asset.id)}
								onKeyDown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										handleAssetSelect(asset.id);
									}
								}}
							>
								<div className="token-card-icon" aria-hidden="true">
									<img src={iconUrl} alt={asset.label} />
								</div>
								<div className="token-card-meta">
									<span className="token-card-name">{asset.label}</span>
									<span className="token-card-symbol receive-chain-address">
										{assetHint && asset.label !== assetHint ? assetHint : ''}
									</span>
								</div>
							</div>
						);
					})}
					{assetsLoading && (
						<div className="receive-qr-loading">
							<div className="receive-loading-spinner" />
							<span>Loading tokens...</span>
						</div>
					)}
					{!assetsLoading && assetOptions.length === 0 && (
						<div className="receive-qr-error">
							<span>No supported assets available for this network.</span>
						</div>
					)}
				</div>
			</div>
		);
	}

	// Render QR code view
	const displayAddress = getDisplayAddress();
	const isLoading = selectedChain?.type === 'anchor' && anchorLoading;
	const hasError = selectedChain?.type === 'anchor' && anchorError;

	return (
		<div className="receive-flow receive-qr-view">
			<button type="button" className="receive-back-link" onClick={handleBackToAssets}>
				Back
			</button>
			<PopupPageHeader title="Receive Address" subtitle={getChainTitle()} />

			<div className="receive-qr-container">
				{isLoading && (
					<div className="receive-qr-loading">
						<div className="receive-loading-spinner" />
						<span>Generating deposit address...</span>
					</div>
				)}

				{
					hasError && (
						<div className="receive-qr-error">
							<span>{anchorError}</span>
							{/* Don't show Retry for testnet - it won't help */}
							{network === 'main' && selectedChain?.type === 'anchor' && selectedAssetId && (
								<Button
									type="button"
									variant="surface"
									onClick={() => void handleCreateAnchorDepositAddress(selectedChain, selectedAssetId)}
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
									logoImage={selectedChain ? getChainIcon(selectedChain) : KEETA_NETWORK_ICON_URL}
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
