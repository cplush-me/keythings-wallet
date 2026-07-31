import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Check, X, ChevronRight } from 'lucide-react';
import { QRCode } from 'react-qrcode-logo';
import { Button } from '@keythings/extension-ui';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import './styles/pages/payout-methods.css';
import { useKeeta } from '~/lib/keeta-provider';
import { shallow } from 'zustand/vanilla/shallow';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { secureLogger } from '~/lib/secure-logger';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { createFallbackTokenIcon, getTokenIconDataUrl, getTokenIconFromMetadata } from '~/lib/keeta-amount-utils';
import { useTokenService } from '~/lib/use-token-service';
import { processTokenMetadata } from '~/lib/token-service';
import { AssetMovement, getDefaultResolverConfig, lib as AnchorLib, AssetMovementErrors } from '~/lib/platform/keeta-anchor';
import type { AssetLocationLike, MovableAsset } from '~/lib/platform/keeta-anchor';
import { Schema, Either } from 'effect';

import { NETWORK_ICONS, getCryptoIconUrl } from './lib/assets';
import { resolveAnchorToken } from './lib/anchor-token-registry';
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
	onBackHandlerChange?: (handler: () => void) => void;
};

const AssetPairSchema = Schema.Struct({
	id: Schema.String,
	location: Schema.optional(Schema.String)
});

const AssetPathSchema = Schema.Struct({
	pair: Schema.Array(AssetPairSchema),
	rails: Schema.optional(Schema.Array(Schema.Unknown))
});

const SupportedAssetSchema = Schema.Struct({
	asset: Schema.optional(Schema.Union(Schema.String, Schema.Array(Schema.String))),
	paths: Schema.optional(Schema.Array(AssetPathSchema))
});

const SupportedAssetsSchema = Schema.Array(SupportedAssetSchema);

const ResolverTokenEntrySchema = Schema.Struct({
	token: Schema.String.pipe(Schema.minLength(1)),
	currency: Schema.String.pipe(Schema.minLength(1))
});

const ResolverTokensSchema = Schema.Array(ResolverTokenEntrySchema);

const AnchorCacheEntrySchema = Schema.Struct({
	address: Schema.String.pipe(Schema.minLength(1)),
	timestamp: Schema.Number
});

const EVM_CHAIN_LABELS: Record<string, { name: string; iconUrl?: string }> = {
	'1': { name: 'Ethereum', iconUrl: NETWORK_ICONS.ethereum },
	'11155111': { name: 'Ethereum Sepolia', iconUrl: NETWORK_ICONS.ethereum },
	'137': { name: 'Polygon', iconUrl: NETWORK_ICONS.polygon },
	'80002': { name: 'Polygon Amoy', iconUrl: NETWORK_ICONS.polygon },
	'42161': { name: 'Arbitrum One', iconUrl: NETWORK_ICONS.arbitrum },
	'421614': { name: 'Arbitrum Sepolia', iconUrl: NETWORK_ICONS.arbitrum },
	'43114': { name: 'Avalanche C-Chain', iconUrl: NETWORK_ICONS.avalanche },
	'43113': { name: 'Avalanche Fuji', iconUrl: NETWORK_ICONS.avalanche },
	'8453': { name: 'Base', iconUrl: BASE_NETWORK_ICON_URL },
	'84532': { name: 'Base Sepolia', iconUrl: BASE_NETWORK_ICON_URL }
};

const isCurrencyCode = (value: string): boolean => /^\$?[A-Z]{3,5}$/.test(value);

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
	const normalized = normalizeResolverCurrency(assetId);
	if (isCurrencyCode(normalized)) {
		return normalized;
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

const resolveAnchorAddress = (value: unknown): string | null => {
	if (!value) {
		return null;
	}
	if (typeof value === 'string') {
		return value.trim() || null;
	}
	if (typeof value === 'object') {
		const record = value as { address?: unknown; accountAddress?: unknown };
		if (typeof record.address === 'string' && record.address.trim()) {
			return record.address;
		}
		if (record.address && typeof record.address === 'object') {
			const nested = record.address as { accountAddress?: unknown };
			if (typeof nested.accountAddress === 'string' && nested.accountAddress.trim()) {
				return nested.accountAddress;
			}
		}
		if (typeof record.accountAddress === 'string' && record.accountAddress.trim()) {
			return record.accountAddress;
		}
	}
	return null;
};

const ReceiveFlow: React.FC<ReceiveFlowProps> = ({
	onBack,
	onFooterChange,
	onViewSupportedTokens,
	onBackHandlerChange
}) => {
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
	const viewBackHandlerRef = React.useRef<() => void>(() => { });
	const stableBackHandler = React.useCallback(() => {
		viewBackHandlerRef.current();
	}, []);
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
	const [anchorAssetMap, setAnchorAssetMap] = useState<Record<string, string>>({}); // Maps "location:externalId" -> keetaAssetId
	const latestAnchorRequestRef = React.useRef<string | null>(null);

	const assetMovementClient = React.useMemo(() => {
		if (!client) {
			return null;
		}

		try {
			const config = getDefaultResolverConfig(client);
			const resolver = new AnchorLib.Resolver(config);
			return new AssetMovement.Client(client, { resolver });
		} catch (error) {
			secureLogger.warn('Failed to initialize asset movement client', error);
			// Fallback to default client if resolver initialization fails
			try {
				return new AssetMovement.Client(client);
			} catch {
				return null;
			}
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
				const config = getDefaultResolverConfig(client);

				const resolver = new AnchorLib.Resolver(config);
				const tokens = await resolver.listTokens();

				const parsed = Schema.validateEither(ResolverTokensSchema)(tokens);
				if (Either.isLeft(parsed)) {
					if (!cancelled) {
						setResolverTokenLabels({});
					}
					secureLogger.warn('[ReceiveFlow] Invalid resolver token list');
					return;
				}

				const nextLabels: Record<string, string> = {};
				for (const entry of parsed.right) {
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
				const assetMap: Record<string, string> = {};

				for (const provider of providers ?? []) {
					const parsed = Schema.validateEither(SupportedAssetsSchema)(provider.serviceInfo.supportedAssets ?? []);
					if (Either.isLeft(parsed)) {
						continue;
					}

					for (const supported of parsed.right) {
						// Extract keeta asset ID - handle string or array (fiat/crypto pair)
						let keetaAssetId: string | undefined;
						if (typeof supported.asset === 'string') {
							keetaAssetId = supported.asset;
						} else if (Array.isArray(supported.asset)) {
							// If it's a pair, try to find the one that isn't a currency code
							const [left, right] = supported.asset;
							if (typeof left === 'string' && !isCurrencyCode(left)) {
								keetaAssetId = left;
							} else if (typeof right === 'string' && !isCurrencyCode(right)) {
								keetaAssetId = right;
							}
						}

						if (!keetaAssetId) {
							continue;
						}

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

								// Map external location:id back to the Keeta asset ID
								assetMap[`${asset.location}:${asset.id}`] = keetaAssetId;
							}
						}
					}
				}

				if (!cancelled) {
					setAnchorAssetMap(assetMap);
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
				}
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
					// 1. Try resolving using Anchor Registry (Manual overrides/fallbacks)
					// We check this first so that explicit overrides can fix issues with provider-provided labels
					const chainId = parseChainLocation(selectedChain.location as string)?.chainId;
					if (chainId) {
						const resolved = resolveAnchorToken(chainId, assetId);
						if (resolved) {
							const label = normalizeResolverCurrency(resolved.symbol);
							const iconUrl = resolved.iconUrl ?? getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
							return { id: assetId, label, iconUrl };
						}
					}

					// 2. Try resolving external ID to Internal Keeta ID using the anchor map
					const locationId = `${selectedChain.location}:${assetId}`;
					const internalId = anchorAssetMap[locationId];

					// If we have an internal Keeta ID, use its metadata
					if (internalId) {
						// a. Try resolver labels (usually symbols like "$USDC")
						const resolverLabel = resolverTokenLabels[internalId];
						if (resolverLabel) {
							const label = normalizeResolverCurrency(resolverLabel);
							const iconUrl = getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
							return { id: assetId, label, iconUrl };
						}

						// b. Try Keeta metadata service
						try {
							const processed = await processTokenMetadata(
								internalId,
								undefined,
								undefined,
								baseTokenAddress,
								getTokenMetadata
							);
							const label = processed.ticker || processed.name || assetId;
							const metadataIcon = processed.metadata ? getTokenIconFromMetadata(processed.metadata) : null;
							const metadataIconUrl = metadataIcon ? getTokenIconDataUrl(metadataIcon) : undefined;
							const iconUrl = metadataIconUrl
								?? (processed.ticker ? getCryptoIconUrl(processed.ticker) : undefined)
								?? getFallbackIconUrl(label);
							return { id: assetId, label, iconUrl };
						} catch {
							// continue to next resolution step
						}
					}

					// 3. Fallback to basic labeling
					if (isChainAssetId(assetId) || isCurrencyCode(assetId)) {
						const label = normalizeResolverCurrency(formatAssetLabel(assetId));
						const iconUrl = isChainAssetId(assetId)
							? getChainIcon(selectedChain)
							: getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
						return { id: assetId, label, iconUrl };
					}

					const label = normalizeResolverCurrency(formatAssetLabel(assetId));
					const iconUrl = getCryptoIconUrl(label) ?? getFallbackIconUrl(label);
					return { id: assetId, label, iconUrl };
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
	}, [baseTokenAddress, getTokenMetadata, resolverTokenLabels, anchorAssetMap, selectedChain]);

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

		if (!client) {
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
				const parsed = Schema.validateEither(AnchorCacheEntrySchema)(safeParseJsonSimple(cachedData));
				if (Either.isRight(parsed)) {
					const ageMs = Date.now() - parsed.right.timestamp;
					const oneDayMs = 24 * 60 * 60 * 1000;
					if (ageMs < oneDayMs) {
						setAnchorDepositAddress(parsed.right.address);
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

			let response;
			let lastError;
			let kycError: string | null = null;

			for (const provider of providers) {
				try {
					const requestPayload = {
						asset: assetId as MovableAsset,
						destinationLocation: keetaLocation,
						destinationAddress: address,
						sourceLocation: chain.location,
						account: client.account
					} as Parameters<typeof provider.createPersistentForwardingAddress>[0];

					response = await provider.createPersistentForwardingAddress(requestPayload);

					if (response) {
						break;
					}
				} catch (error) {
					lastError = error;
					const errorMessage = error instanceof Error ? error.message : String(error);

					if (errorMessage.includes('User Not Onboarded') || errorMessage.includes('Internal Server Error')) {
						try {
							// Cast to any because shareKYCAttributes might not be in the strict type definition yet
							if (typeof (provider as any).shareKYCAttributes === 'function') {
								await (provider as any).shareKYCAttributes({
									account: client.account,
									signer: client.account
								});
								response = await provider.createPersistentForwardingAddress({
									asset: assetId as MovableAsset,
									destinationLocation: keetaLocation,
									destinationAddress: address,
									sourceLocation: chain.location,
									account: client.account
								} as Parameters<typeof provider.createPersistentForwardingAddress>[0]);
								if (response) break;
							}
						} catch (retryError) {
							if (errorMessage.includes('User Not Onboarded')) {
								kycError = 'Identity Verification Required. Please go to Certificates settings to verify your identity, then try again.';
							}
							continue;
						}
					}

					// Continue to next provider
				}
			}

			if (!response) {
				if (kycError) {
					setAnchorError(kycError);
					setAnchorDepositAddress(null);
					return;
				}
				throw lastError || new Error('All providers failed');
			}

			if (latestAnchorRequestRef.current !== requestKey) {
				return;
			}

			const parsedResponse = Schema.validateEither(AnchorCacheEntrySchema)({
				address: response?.address,
				timestamp: Date.now()
			});

			if (Either.isLeft(parsedResponse)) {
				setAnchorError('Invalid anchor deposit address received.');
				setAnchorDepositAddress(null);
				return;
			}

			// Cache the address in localStorage
			try {
				localStorage.setItem(cacheKey, JSON.stringify(parsedResponse.right));
			} catch {
				// Ignore cache write errors
			}

			setAnchorDepositAddress(parsedResponse.right.address);
		} catch (error) {
			secureLogger.error('Failed to create anchor deposit address', error);
			const errorMessage = error instanceof Error ? error.message : 'Unable to contact anchor service.';
			setAnchorError(errorMessage);
			setAnchorDepositAddress(null);
		} finally {
			if (latestAnchorRequestRef.current === requestKey) {
				setAnchorLoading(false);
			}
		}
	}, [address, assetMovementClient, client, keetaChainId, network]);

	const [direction, setDirection] = useState<'forward' | 'backward' | 'none'>('none');

	const handleChainSelect = useCallback((chainId: string) => {
		setSelectedChainId(chainId);
		setSelectedAssetId(null);
		setAnchorDepositAddress(null);
		setAnchorError(null);
		setCopied(false);
		setDirection('forward');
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
		setDirection('forward');
		setView('qr');

		if (selectedChain.type === 'anchor') {
			void handleCreateAnchorDepositAddress(selectedChain, assetId);
		}
	}, [handleCreateAnchorDepositAddress, selectedChain]);

	const handleBackToChains = useCallback(() => {
		setDirection('backward');
		setView('chains');
		setSelectedChainId(null);
		setSelectedAssetId(null);
		setCopied(false);
		setAnchorError(null);
		setAnchorLoading(false);
	}, []);

	const handleBackToAssets = useCallback(() => {
		setDirection('backward');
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

	useEffect(() => {
		viewBackHandlerRef.current =
			view === 'chains' ? onBack : view === 'assets' ? handleBackToChains : handleBackToAssets;
	}, [handleBackToAssets, handleBackToChains, onBack, view]);

	useEffect(() => {
		if (!onBackHandlerChange) {
			return;
		}

		onBackHandlerChange(stableBackHandler);

		return () => {
			onBackHandlerChange(onBack);
		};
	}, [onBack, onBackHandlerChange, stableBackHandler]);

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

	const getAnimationStyle = (): React.CSSProperties => {
		// Use standard journey animation timing (240ms)
		const timing = '240ms cubic-bezier(0.2, 0.8, 0.2, 1) forwards';
		if (direction === 'forward') {
			return { animation: `journey-forward-enter ${timing}` };
		}
		if (direction === 'backward') {
			return { animation: `journey-backward-enter ${timing}` };
		}
		return {};
	};

	// Render chain selection list
	if (view === 'chains') {
		return (
			<div className="receive-flow" key="chains" style={getAnimationStyle()}>
				<PopupPageHeader
					title="Select Network"
					subtitle="Choose a network to receive funds on"
				/>
				<div className="send-payout-section px-3">
					<div className="send-payout-section-label">Network</div>
					<div className="send-payout-list-grouped">
						{receiveChains.map((chain) => (
							<button
								key={chain.id}
								className="send-payout-item"
								type="button"
								onClick={() => handleChainSelect(chain.id)}
							>
								<div className="send-payout-item-icon" aria-hidden="true">
									<img src={getChainIcon(chain)} alt={chain.name} />
								</div>
								<div className="send-payout-item-meta">
									<span className="send-payout-item-label">{chain.name}</span>
									<span className="send-payout-item-subtitle">
										{chain.type === 'keeta'
											? shortenAddress(address)
											: 'Select to choose token'}
									</span>
								</div>
								<div className="send-payout-item-arrow" aria-hidden="true">
									<ChevronRight size={18} />
								</div>
							</button>
						))}
					</div>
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
			<div className="receive-flow" key="assets" style={getAnimationStyle()}>
				<PopupPageHeader
					title="Select Token"
					subtitle={`Choose a token to receive on ${selectedChain.name}`}
				/>
				<div className="send-payout-section px-3">
					<div className="send-payout-section-label">Tokens</div>
					<div className="send-payout-list-grouped">
						{assetOptions.map((asset) => {
							const assetHint = selectedChain.type === 'keeta' ? '' : formatAssetLabel(asset.id);
							const iconUrl = asset.iconUrl ?? getChainIcon(selectedChain);
							return (
								<button
									key={asset.id}
									className="send-payout-item"
									type="button"
									onClick={() => handleAssetSelect(asset.id)}
								>
									<div className="send-payout-item-icon" aria-hidden="true" style={{ position: 'relative' }}>
										<img src={iconUrl} alt={asset.label} />
										{selectedChain.type !== 'keeta' && (
											<img
												src={getChainIcon(selectedChain)}
												alt={selectedChain.name}
												className="token-card-chain-badge border border-bg"
											/>
										)}
									</div>
									<div className="send-payout-item-meta">
										<div className="token-name-row" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
											<span className="send-payout-item-label">{asset.label}</span>
											{selectedChain.type !== 'keeta' && (
												<span className="token-chain-pill">{selectedChain.name}</span>
											)}
										</div>
										<span className="send-payout-item-subtitle">
											{assetHint && asset.label !== assetHint ? assetHint : ''}
										</span>
									</div>
									<div className="send-payout-item-arrow" aria-hidden="true">
										<ChevronRight size={18} />
									</div>
								</button>
							);
						})}
					</div>
				</div>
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
		);
	}

	// Render QR code view
	const displayAddress = getDisplayAddress();
	const isLoading = selectedChain?.type === 'anchor' && anchorLoading;
	const hasError = selectedChain?.type === 'anchor' && anchorError;

	return (
		<div className="receive-flow receive-qr-view" key="qr" style={getAnimationStyle()}>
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
