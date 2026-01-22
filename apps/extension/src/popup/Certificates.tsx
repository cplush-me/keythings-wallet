import React from 'react';
import {
	ArrowLeft,
	Check,
	Loader2,
	Search,
	FileText,
	ExternalLink,
	ShieldCheck,
	AlertCircle,
	Clock,
	RefreshCw,
	Plus,
	ChevronRight
} from 'lucide-react';
import ActionButton from './components/ActionButton';
import { PopupShellAction } from '~/popup/components/PopupShellAction';
import { PopupPageHeader } from '~/popup/components/PopupPageHeader';
import { Button, Input, Card } from '@keythings/extension-ui';
import { Schema, Either } from 'effect';
import { useUserClient } from '~/lib/use-user-client';
import {
	fetchAccountCertificates,
	parseIssuerName,
	parseSubjectInfo,
	formatCertificateValidity,
	isCertificateExpiringSoon,
	type Certificate
} from '~/lib/certificate-service';
import { secureLogger } from '~/lib/secure-logger';
import { getFlagSvg, type ISOCountryCode } from '@keetanetwork/currency-info';
import { KYC } from '~/lib/platform/keeta-anchor';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { safeParseJsonSimple } from '~/lib/safe-json';
import { generateSignedData } from '~/lib/platform/keeta-anchor';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';

type CertificatesProps = {
	onBack: () => void;
};

type CertificatesStep = 'list' | 'region' | 'provider' | 'connected';

type Region = {
	code: ISOCountryCode;
	name: string;
};

type Provider = {
	id: string;
	name: string;
	webURL: string;
};

type KYCProviderInstance = Awaited<
	ReturnType<InstanceType<typeof KYC.Client>['createVerification']>
>[number];

type KYCVerificationInstance = Awaited<ReturnType<KYCProviderInstance['startVerification']>>;
type GetCertificatesRequest = Parameters<InstanceType<typeof KYC.Client>['getCertificates']>[1];

const KYCProviderCertificateSchema = Schema.Struct({
	issuerDN: Schema.optional(Schema.String),
	subjectDN: Schema.optional(Schema.String)
});
const PENDING_VERIFICATION_STORAGE_KEY = 'keythings:certificates:pending-verification';
const PendingVerificationSchema = Schema.Struct({
	providerId: Schema.String,
	regionCode: Schema.String,
	requestId: Schema.String,
	webURL: Schema.optional(Schema.String),
	timestamp: Schema.Number,
	attemptCount: Schema.Number.pipe(Schema.clamp(0, 10))
});

/**
 * Flag component that renders country flag SVG from @keetanetwork/currency-info
 */
const CountryFlag: React.FC<{ code: ISOCountryCode; size?: number }> = ({ code, size = 20 }) => {
	const [svgContent, setSvgContent] = React.useState<string | null>(null);

	React.useEffect(() => {
		let cancelled = false;
		getFlagSvg(code)
			.then((svg) => {
				if (!cancelled) setSvgContent(svg);
			})
			.catch(() => {
				// Fallback: just show country code
				if (!cancelled) setSvgContent(null);
			});
		return () => {
			cancelled = true;
		};
	}, [code]);

	const dataUrl = React.useMemo(() => {
		if (!svgContent) {
			return (null);
		}
		try {
			return (`data:image/svg+xml;utf8,${encodeURIComponent(svgContent)}`);
		} catch {
			return (null);
		}
	}, [svgContent]);

	if (!dataUrl) {
		// Fallback: show country code badge
		return (
			<span
				className="certificates-flag-fallback"
				style={{
					display: 'inline-flex',
					alignItems: 'center',
					justifyContent: 'center',
					width: size,
					height: size * 0.75,
					fontSize: 10,
					fontWeight: 600,
					borderRadius: 3
				}}
			>
				{code}
			</span>
		);
	}

	return (
		<span
			style={{
				display: 'inline-flex',
				alignItems: 'center',
				justifyContent: 'center',
				width: size,
				height: size * 0.75,
				borderRadius: 2,
				overflow: 'hidden'
			}}
		>
			<img
				src={dataUrl}
				alt={code}
				style={{
					width: '100%',
					height: '100%',
					objectFit: 'cover'
				}}
			/>
		</span>
	);
};

const Certificates: React.FC<CertificatesProps> = ({ onBack }) => {
	const { client } = useUserClient();

	const persistPendingVerification = React.useCallback((payload: {
		readonly providerId: string;
		readonly regionCode: string;
		readonly requestId: string;
		readonly webURL?: string;
		readonly timestamp: number;
		readonly attemptCount: number;
	}) => {
		if (typeof window === 'undefined') {
			return;
		}

		try {
			window.localStorage.setItem(
				PENDING_VERIFICATION_STORAGE_KEY,
				JSON.stringify({
					...payload,
					timestamp: payload.timestamp ?? Date.now(),
					attemptCount: payload.attemptCount ?? 0
				})
			);
		} catch (error) {
			secureLogger.debug('[Certificates] Failed to persist pending verification', error);
		}
	}, []);

	const clearPendingVerification = React.useCallback(() => {
		if (typeof window === 'undefined') {
			return;
		}

		try {
			window.localStorage.removeItem(PENDING_VERIFICATION_STORAGE_KEY);
		} catch (error) {
			secureLogger.debug('[Certificates] Failed to clear pending verification', error);
		}
	}, []);

	const getPendingVerification = React.useCallback((): {
		readonly providerId: string;
		readonly regionCode: string;
		readonly requestId: string;
		readonly webURL?: string;
		readonly timestamp: number;
		readonly attemptCount: number;
	} | null => {
		if (typeof window === 'undefined') {
			return null;
		}

		const raw = window.localStorage.getItem(PENDING_VERIFICATION_STORAGE_KEY);
		if (!raw) {
			return null;
		}

		const parsed = safeParseJsonSimple(raw);
		const result = Schema.validateEither(PendingVerificationSchema)(parsed);

		if (Either.isLeft(result)) {
			secureLogger.debug('[Certificates] Ignoring invalid persisted verification payload', result.left);
			return null;
		}

		return result.right;
	}, []);

	// Certificate state
	const [certificates, setCertificates] = React.useState<Certificate[]>([]);
	const [loadingCertificates, setLoadingCertificates] = React.useState(true);
	const [certificateError, setCertificateError] = React.useState<string | null>(null);

	// Regions state (fetched from SDK)
	const [regions, setRegions] = React.useState<Region[]>([]);
	const [loadingRegions, setLoadingRegions] = React.useState(false);
	const [regionsError, setRegionsError] = React.useState<string | null>(null);

	// Providers state (fetched from SDK)
	const [providers, setProviders] = React.useState<Provider[]>([]);
	const [loadingProviders, setLoadingProviders] = React.useState(false);
	const [providersError, setProvidersError] = React.useState<string | null>(null);

	// Onboarding flow state
	const [step, setStep] = React.useState<CertificatesStep>('list');
	const [selectedRegion, setSelectedRegion] = React.useState<Region | null>(null);
	const [selectedProvider, setSelectedProvider] = React.useState<Provider | null>(null);
	const [searchQuery, setSearchQuery] = React.useState('');
	const [connecting, setConnecting] = React.useState(false);
	const [publishingCertificates, setPublishingCertificates] = React.useState(false);

	// KYC Client ref
	const kycClientRef = React.useRef<InstanceType<typeof KYC.Client> | null>(null);

	/**
   * Initialize KYC client when user client is available
   */
	React.useEffect(() => {
		if (client && !kycClientRef.current) {
			kycClientRef.current = new KYC.Client(client);
		}
	}, [client]);

	/**
   * Fetch certificates from the SDK on mount and when client changes
   */
	const loadCertificates = React.useCallback(async () => {
		if (!client) {
			setCertificates([]);
			setLoadingCertificates(false);
			return;
		}

		setLoadingCertificates(true);
		setCertificateError(null);

		try {
			const certs = await fetchAccountCertificates(client);
			setCertificates(certs);
		} catch (error) {
			secureLogger.error('[Certificates] Failed to fetch certificates:', error);
			setCertificateError('Failed to load certificates. Please try again.');
		} finally {
			setLoadingCertificates(false);
		}
	}, [client]);

	React.useEffect(() => {
		void loadCertificates();
	}, [loadCertificates]);

	/**
   * Fetch supported countries/regions from the SDK
   */
	const loadRegions = React.useCallback(async () => {
		if (!kycClientRef.current) {
			setRegionsError('Wallet not connected');
			return;
		}

		setLoadingRegions(true);
		setRegionsError(null);

		try {
			const supportedCountries = await kycClientRef.current.getSupportedCountries();
			const regionList: Region[] = supportedCountries.map((country) => ({
				code: country.code as ISOCountryCode,
				name: country.name
			}));
			// Sort alphabetically by name
			regionList.sort((a, b) => a.name.localeCompare(b.name));
			setRegions(regionList);
		} catch (error) {
			secureLogger.error('[Certificates] Failed to fetch supported countries:', error);
			setRegionsError('Failed to load supported regions.');
		} finally {
			setLoadingRegions(false);
		}
	}, []);

	// Store raw KYC providers from SDK for verification flow
	const kycProvidersRef = React.useRef<KYCProviderInstance[]>([]);
	const activeVerificationRef = React.useRef<KYCVerificationInstance | null>(null);
	const verificationPollTimeoutRef = React.useRef<number | null>(null);
	const verificationPollAttemptsRef = React.useRef(0);
	const [verificationError, setVerificationError] = React.useState<string | null>(null);

	const VerificationResultSchema = Schema.Struct({
		certificate: Schema.instanceOf(KeetaNet.lib.Utils.Certificate.Certificate),
		intermediates: Schema.optional(Schema.Set(Schema.instanceOf(KeetaNet.lib.Utils.Certificate.Certificate)))
	});

	const VerificationResultsSchema = Schema.Array(VerificationResultSchema);

	const applyIssuedCertificates = React.useCallback(
		async (results: unknown): Promise<boolean> => {
			if (!client) {
				setVerificationError('Wallet not connected');
				return (false);
			}

			const parsed = Schema.validateEither(VerificationResultsSchema)(results);

			if (Either.isLeft(parsed)) {
				secureLogger.error('[Certificates] Invalid certificate payload from verification provider', parsed.left);
				setVerificationError('Verification succeeded but returned an invalid certificate payload.');
				return (false);
			}

			setPublishingCertificates(true);

			try {
				for (const entry of parsed.right) {
					const bundle =
						entry.intermediates && entry.intermediates.size > 0
							? new KeetaNet.lib.Utils.Certificate.Certificate.Bundle(entry.intermediates)
							: null;

					await client.modifyCertificate(
						KeetaNet.lib.Block.AdjustMethod.ADD,
						entry.certificate,
						bundle
					);
				}

				await loadCertificates();
				clearPendingVerification();
				return (true);
			} catch (error) {
				secureLogger.error('[Certificates] Failed to publish KYC certificates on-chain', error);
				setVerificationError('We received your certificate but could not save it on-chain. Please retry.');
				clearPendingVerification();
				setStep('list');
				setSelectedRegion(null);
				setSelectedProvider(null);
				setConnecting(false);
				return (false);
			} finally {
				setPublishingCertificates(false);
			}
		},
		[VerificationResultsSchema, client, clearPendingVerification, loadCertificates]
	);

	function stopVerificationPolling() {
		if (verificationPollTimeoutRef.current !== null) {
			window.clearTimeout(verificationPollTimeoutRef.current);
			verificationPollTimeoutRef.current = null;
		}
		activeVerificationRef.current = null;
		verificationPollAttemptsRef.current = 0;
	}

	function startVerificationPolling() {
		const verification = activeVerificationRef.current;
		if (!verification) {
			return;
		}

		if (verificationPollTimeoutRef.current !== null) {
			window.clearTimeout(verificationPollTimeoutRef.current);
			verificationPollTimeoutRef.current = null;
		}

		verificationPollAttemptsRef.current = 0;
		setVerificationError(null);

		const poll = async () => {
			const currentVerification = activeVerificationRef.current;
			if (!currentVerification) {
				return;
			}

			verificationPollAttemptsRef.current += 1;

			// Stop polling after a reasonable number of attempts to avoid hanging forever
			if (verificationPollAttemptsRef.current > 60) {
				secureLogger.warn('[Certificates] KYC polling exceeded maximum attempts; stopping verification polling.');
				setVerificationError('We could not confirm certificate issuance from the verification provider. If you completed verification, your certificate may appear later once the provider finishes processing.');
				stopVerificationPolling();
				return;
			}

			try {
				const response = await currentVerification.getCertificates();

				if ((response as { ok?: boolean }).ok) {
					const published = await applyIssuedCertificates((response as { results?: unknown }).results ?? []);

					if (published) {
						// Certificates issued: refresh and return to list
						handleClose();
						return;
					}

					stopVerificationPolling();
					return;
				}

				const retryAfterRaw = (response as { retryAfter?: number }).retryAfter;
				const retryAfter = typeof retryAfterRaw === 'number' && retryAfterRaw > 0 ? retryAfterRaw : 1000;

				verificationPollTimeoutRef.current = window.setTimeout(poll, retryAfter);
			} catch (error) {
				secureLogger.error('[Certificates] Failed to poll KYC certificates:', error);
				setVerificationError('Failed to contact verification provider. Certificates may not appear until the provider resolves the issue.');
				stopVerificationPolling();
			}
		};

		verificationPollTimeoutRef.current = window.setTimeout(poll, 1000);
	}

	React.useEffect(() => {
		return () => {
			stopVerificationPolling();
		};
	}, []);

	/**
   * Fetch providers for a specific region from the SDK
   */
	const loadProviders = React.useCallback(async (region: Region) => {
		if (!kycClientRef.current || !client?.account) {
			setProvidersError('Wallet not connected');
			return;
		}

		setLoadingProviders(true);
		setProvidersError(null);
		setProviders([]);

		try {
			// Create verification request to get providers for this region
			const kycProviders = await kycClientRef.current.createVerification({
				account: client.account,
				countryCodes: [region.code]
			});

			kycProvidersRef.current = kycProviders;

			const providerList: Provider[] = await Promise.all(
				kycProviders.map(async (p) => {
					let displayName = String(p.id);
					let webURL = '';

					try {
						const caCertificate = await p.ca();
						const parsed = Schema.validateEither(KYCProviderCertificateSchema)(caCertificate);

						if (Either.isRight(parsed)) {
							const dn = parsed.right.issuerDN ?? parsed.right.subjectDN;
							if (dn) {
								displayName = parseIssuerName(dn);
							}
						} else {
							secureLogger.debug('[Certificates] Unexpected KYC provider CA format', parsed.left);
						}
					} catch (error) {
						secureLogger.debug('[Certificates] Failed to resolve KYC provider CA for display name', error);
					}

					return {
						id: String(p.id),
						name: displayName,
						webURL
					};
				})
			);

			setProviders(providerList);
		} catch (error) {
			secureLogger.error('[Certificates] Failed to fetch providers:', error);
			setProvidersError('No providers available for this region.');
		} finally {
			setLoadingProviders(false);
		}
	}, [client?.account]);

	const handleStartAddCertificate = () => {
		stopVerificationPolling();
		setStep('region');
		setSelectedRegion(null);
		setSelectedProvider(null);
		setSearchQuery('');
		setConnecting(false);
		// Load regions when starting the flow
		void loadRegions();
	};

	const handleRegionSelect = (region: Region) => {
		setSelectedRegion(region);
		setStep('provider');
		setSelectedProvider(null);
		setConnecting(false);
		// Load providers for this region
		void loadProviders(region);
	};

	const handleProviderSelect = async (provider: Provider) => {
		setSelectedProvider(provider);
		setConnecting(true);
		setProvidersError(null);

		const kycProvider = kycProvidersRef.current.find((p) => String(p.id) === provider.id);

		if (!kycProvider) {
			secureLogger.error('[Certificates] Selected KYC provider not found in reference list');
			setProvidersError('Unable to start verification for this provider. Please try again.');
			setConnecting(false);
			return;
		}

		try {
			const verification = await kycProvider.startVerification();
			activeVerificationRef.current = verification;

			const webURL = verification.webURL.toString();
			const requestId = String(verification.id ?? '');
			const providerId = String(kycProvider.id);
			const regionCode = selectedRegion?.code ?? '';

			persistPendingVerification({
				providerId,
				regionCode,
				requestId,
				webURL,
				timestamp: Date.now(),
				attemptCount: 0
			});

			// Send to service worker immediately so it can poll in the background
			// This is done here because we have all the data available now
			if (providerId && regionCode && requestId) {
				void sendRuntimeMessage({
					type: 'CERTIFICATE_START_POLLING',
					providerId,
					regionCode,
					requestId,
					webURL
				}).catch((error) => {
					secureLogger.debug('[Certificates] Failed to start background polling', error);
				});
			}

			setSelectedProvider({
				...provider,
				webURL
			});

			setConnecting(false);
			setStep('connected');
		} catch (error) {
			secureLogger.error('[Certificates] Failed to start KYC verification:', error);
			setProvidersError('Failed to start verification. Please try again.');
			setConnecting(false);
		}
	};

	const handleConnectedContinue = () => {
		if (!selectedProvider?.webURL) {
			return;
		}

		try {
			window.open(selectedProvider.webURL, '_blank', 'noopener,noreferrer');
		} catch {
			// ignore open failures
		}

		// Start local polling for real-time UI updates when popup is open
		startVerificationPolling();
	};

	const filteredRegions = React.useMemo(() => {
		const query = searchQuery.trim().toLowerCase();
		if (!query) return regions;
		return regions.filter((region: Region) =>
			region.name.toLowerCase().includes(query) || region.code.toLowerCase().includes(query)
		);
	}, [searchQuery, regions]);

	const handleClose = () => {
		stopVerificationPolling();
		setStep('list');
		setSelectedRegion(null);
		setSelectedProvider(null);
		setSearchQuery('');
		setConnecting(false);
		setPublishingCertificates(false);
		clearPendingVerification();
		// Refresh certificates in case the user completed KYC externally
		void loadCertificates();
	};

	const pollActiveVerificationImmediately = React.useCallback(async () => {
		if (publishingCertificates) {
			return;
		}

		const verification = activeVerificationRef.current;
		if (!verification) {
			return;
		}

		try {
			const response = await verification.getCertificates();

			if ((response as { ok?: boolean }).ok) {
				const published = await applyIssuedCertificates((response as { results?: unknown }).results ?? []);

				if (published) {
					handleClose();
				}
			}
		} catch (error) {
			secureLogger.error('[Certificates] Immediate KYC poll on visibility failed', error);
		}
	}, [applyIssuedCertificates, handleClose, publishingCertificates]);

	React.useEffect(() => {
		const pending = getPendingVerification();
		if (!pending || !client || !kycClientRef.current) {
			return;
		}

		// Expire stale pending verifications after 10 minutes to prevent lockups
		const isStale = Date.now() - pending.timestamp > 10 * 60 * 1000;
		if (isStale || pending.attemptCount >= 3) {
			clearPendingVerification();
			return;
		}

		const resume = async () => {
			try {
				const account = client.account?.assertAccount?.();
				if (!account) {
					return;
				}

				const signed = await generateSignedData(account);
				const request: GetCertificatesRequest = {
					account: account.publicKeyString.get(),
					countryCodes: [pending.regionCode as ISOCountryCode] as GetCertificatesRequest['countryCodes'],
					signed,
					id: pending.requestId as GetCertificatesRequest['id']
				};

				// Increment attempts to avoid infinite retries if a verifier is down
				persistPendingVerification({
					...pending,
					attemptCount: pending.attemptCount + 1,
					timestamp: Date.now()
				});

				const resumedVerification = {
					getCertificates: () =>
						kycClientRef.current?.getCertificates(
							pending.providerId as unknown as Parameters<typeof kycClientRef.current['getCertificates']>[0],
							request
						) ?? Promise.reject(new Error('KYC client unavailable'))
				} as unknown as KYCVerificationInstance;

				activeVerificationRef.current = resumedVerification;
				const matchedRegion = regions.find((region) => region.code === pending.regionCode);
				const derivedRegion: Region = matchedRegion ?? {
					code: pending.regionCode as ISOCountryCode,
					name: pending.regionCode
				};
				setSelectedRegion(derivedRegion);
				setSelectedProvider({
					id: pending.providerId,
					name: 'Verification in progress',
					webURL: pending.webURL ?? ''
				});
				setStep('connected');
				startVerificationPolling();
				void pollActiveVerificationImmediately();
			} catch (error) {
				secureLogger.error('[Certificates] Failed to resume pending verification', error);
				clearPendingVerification();
			}
		};

		void resume();
	}, [
		clearPendingVerification,
		client,
		getPendingVerification,
		pollActiveVerificationImmediately,
		regions,
		startVerificationPolling
	]);

	React.useEffect(() => {
		const handleVisibilityResume = () => {
			if (document.visibilityState !== 'visible') {
				return;
			}

			if (!activeVerificationRef.current) {
				return;
			}

			// Restart polling and perform an immediate check when the popup regains focus
			startVerificationPolling();
			void pollActiveVerificationImmediately();
		};

		window.addEventListener('visibilitychange', handleVisibilityResume);
		window.addEventListener('focus', handleVisibilityResume);

		return () => {
			window.removeEventListener('visibilitychange', handleVisibilityResume);
			window.removeEventListener('focus', handleVisibilityResume);
		};
	}, [pollActiveVerificationImmediately]);

	// Listen for background certificate completion from service worker
	React.useEffect(() => {
		const CERTIFICATE_STATUS_KEY = 'keythings:certificates:status';

		const handleStorageChange = (changes: { [key: string]: chrome.storage.StorageChange }) => {
			const change = changes[CERTIFICATE_STATUS_KEY];
			if (!change?.newValue) {
				return;
			}

			const status = change.newValue as { status: string; count?: number; message?: string; timestamp: number };

			if (status.status === 'success') {
				secureLogger.debug('[Certificates] Background verification completed', status);
				// Refresh certificates and close the flow
				void loadCertificates();
				handleClose();
				// Clear the status
				void chrome.storage.local.remove([CERTIFICATE_STATUS_KEY]);
			} else if (status.status === 'error' || status.status === 'timeout') {
				secureLogger.warn('[Certificates] Background verification failed', status);
				setVerificationError(status.message ?? 'Verification failed');
				// Clear the status
				void chrome.storage.local.remove([CERTIFICATE_STATUS_KEY]);
			}
		};

		if (typeof chrome !== 'undefined' && chrome.storage?.local?.onChanged) {
			chrome.storage.local.onChanged.addListener(handleStorageChange);
		}

		return () => {
			if (typeof chrome !== 'undefined' && chrome.storage?.local?.onChanged) {
				chrome.storage.local.onChanged.removeListener(handleStorageChange);
			}
		};
	}, [handleClose, loadCertificates]);

	const handleNavbarBack = () => {
		if (step === 'list') {
			onBack();
			return;
		}

		if (step === 'region') {
			// Cancel the add-certificate flow and return to the list
			handleClose();
			return;
		}

		if (step === 'provider') {
			// Go back to region selection, preserve loaded regions
			setStep('region');
			setSelectedProvider(null);
			setConnecting(false);
			return;
		}

		if (step === 'connected') {
			// Go back to provider selection for the current region
			setStep('provider');
			setConnecting(false);
			return;
		}
	};





	const progress = React.useMemo(() => {
		switch (step) {
			case 'region':
				return 33;
			case 'provider':
				return 66;
			case 'connected':
				return 100;
			default:
				return undefined;
		}
	}, [step]);

	return (
		<PopupShellAction
			className="contacts-page"
			title="Certificates"
			titleIcon={<ShieldCheck size={20} />}
			onBack={handleNavbarBack}
			progress={progress}

			footer={
				step === 'list' && !loadingCertificates && !certificateError ? (
					<ActionButton
						label="Add certificate"
						icon={<Plus size={16} />}
						variant="primary"
						fullWidth
						onClick={handleStartAddCertificate}
					/>
				) : step === 'connected' ? (
					<ActionButton
						label="Continue to Provider"
						icon={<ExternalLink size={16} />}
						variant="primary"
						fullWidth
						onClick={handleConnectedContinue}
						disabled={publishingCertificates}
					/>
				) : undefined
			}
		>
			<PopupPageHeader
				title="Certificates"
				subtitle="Manage the identity certificates linked to this Keeta account."
			/>
			<div className="contacts-content">
				{step === 'list' && (
					<>
						{/* Loading State */}
						{loadingCertificates && (
							<div className="contacts-empty">
								<Loader2 size={18} className="animate-spin" />
								<span>Loading certificates </span>
							</div>
						)}

						{/* Error State */}
						{!loadingCertificates && certificateError && (
							<div className="contacts-empty">
								<AlertCircle size={18} />
								<p>{certificateError}</p>
								<Button type="button" variant="surface" onClick={() => void loadCertificates()}>
									<RefreshCw size={14} />
									<span>Retry</span>
								</Button>
							</div>
						)}

						{/* Empty State */}
						{!loadingCertificates && !certificateError && certificates.length === 0 && (
							<div className="contacts-empty">
								<p>
									Connect an identity certificate so dapps and services can trust that this Keeta account really
									belongs to you.
								</p>

							</div>
						)}

						{/* Certificate List */}
						{!loadingCertificates && !certificateError && certificates.length > 0 && (
							<div className="certificates-section">


								<div className="virtualized-card-list certificates-list-container">
									<div className="token-card-list">
										{certificates.map((cert, index) => {
											const issuerName = parseIssuerName(cert.issuerDN);
											const subjectInfo = parseSubjectInfo(cert.subjectDN);
											const validity = formatCertificateValidity(cert.notBefore, cert.notAfter);
											const isValid = cert.isValid();
											const expiringSoon = isValid && isCertificateExpiringSoon(cert.notAfter);

											return (
												<div key={`${cert.issuerDN}-${index}`} className="token-card certificates-card">
													<div className="token-card-icon certificates-card-icon">
														<ShieldCheck
															size={16}
															className={isValid ? 'status-icon--success' : 'status-icon--danger'}
														/>
													</div>
													<div className="token-card-meta certificates-card-meta">
														<span className="token-card-name">
															{subjectInfo.name || 'Identity certificate'}
														</span>
														<span className="certificates-card-issuer">Issued by {issuerName}</span>
														{subjectInfo.email && (
															<span className="certificates-card-email">{subjectInfo.email}</span>
														)}
														<span className="certificates-card-validity">{validity}</span>
													</div>
													<div className="certificates-card-status">
														{isValid ? (
															<span
																className={`status-badge ${expiringSoon ? 'status-badge--warning' : 'status-badge--success'
																}`}
															>
																{expiringSoon ? (
																	<>
																		<Clock size={12} />
																		<span>Expiring soon</span>
																	</>
																) : (
																	<>
																		<Check size={12} />
																		<span>Valid</span>
																	</>
																)}
															</span>
														) : (
															<span className="status-badge status-badge--danger">
																<AlertCircle size={12} />
																<span>Expired</span>
															</span>
														)}
													</div>
												</div>
											);
										})}
									</div>
								</div>
							</div>
						)}
					</>
				)}

				{step === 'region' && (
					<div style={{ padding: '0 12px' }}>
						{/* Loading state */}
						{loadingRegions && (
							<div
								style={{
									display: 'flex',
									flexDirection: 'column',
									alignItems: 'center',
									padding: '40px 16px',
									gap: 12
								}}
							>
								<Loader2 size={24} className="animate-spin certificates-region-loading-icon" />
								<p className="certificates-region-loading-text">Loading regions...</p>
							</div>
						)}

						{/* Error state */}
						{!loadingRegions && regionsError && (
							<div
								style={{
									display: 'flex',
									flexDirection: 'column',
									alignItems: 'center',
									padding: '40px 16px',
									gap: 12
								}}
							>
								<AlertCircle size={24} className="certificates-region-error-icon" />
								<p className="certificates-region-error-text">{regionsError}</p>
								<Button type="button" variant="surface" onClick={() => void loadRegions()}>
									<RefreshCw size={14} style={{ marginRight: 6 }} />
									Retry
								</Button>
							</div>
						)}

						{/* Region list */}
						{!loadingRegions && !regionsError && regions.length > 0 && (
							<>
								<div className="profile-search">
									<div className="profile-search-field">
										<Search size={16} className="profile-search-icon" />
										<Input
											type="text"
											placeholder="Search country..."
											value={searchQuery}
											onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(event.target.value)}
											className="profile-input profile-search-input"
										/>
									</div>
								</div>
								<Card className="certificates-region-card">
									<div className="certificates-region-scroll">
										{filteredRegions.map((region) => (
											<button
												key={region.code}
												type="button"
												onClick={() => handleRegionSelect(region)}
												className="certificates-region-button"
											>
												<div className="certificates-region-button-main">
													<CountryFlag code={region.code} size={24} />
													<span className="certificates-region-name">{region.name}</span>
												</div>
												<ChevronRight size={16} className="certificates-region-chevron" />
											</button>
										))}
									</div>
								</Card>
							</>
						)}
					</div>
				)}

				{step === 'provider' && (
					<div className="certificates-provider-step">
						{selectedRegion && (
							<div className="certificates-region-summary">
								<CountryFlag code={selectedRegion.code} size={20} />
								<span>{selectedRegion.name}</span>
							</div>
						)}

						{/* Loading state */}
						{loadingProviders && (
							<div className="contacts-empty">
								<Loader2 size={18} className="animate-spin" />
								<span>Loading providers…</span>
							</div>
						)}

						{/* Error state */}
						{!loadingProviders && providersError && (
							<div className="contacts-empty">
								<AlertCircle size={18} />
								<p>{providersError}</p>
							</div>
						)}

						{/* Provider list */}
						{!loadingProviders && !providersError && providers.length > 0 && (
							<div className="certificates-section">
								<div className="unified-section-header certificates-section-header">
									<h3>Select provider</h3>
								</div>
								<p className="certificates-section-subtitle">Choose an identity provider for this region.</p>
								<div className="virtualized-card-list certificates-list-container">
									<div className="token-card-list">
										{providers.map((provider) => {
											const isActive = connecting && selectedProvider?.id === provider.id;

											return (
												<Button
													key={provider.id}
													type="button"
													variant="surface"
													className="token-card token-card--clickable certificates-provider-card"
													onClick={() => {
														if (!connecting) {
															void handleProviderSelect(provider);
														}
													}}
												>
													<div className="token-card-icon certificates-card-icon">
														<ShieldCheck size={16} />
													</div>
													<div className="token-card-meta">
														<span className="token-card-name">{provider.name}</span>
														<span className="token-card-symbol">
															{isActive ? 'Connecting…' : 'Identity provider'}
														</span>
													</div>
													<div className="token-card-amount">
														{isActive ? (
															<Loader2 size={16} className="animate-spin" />
														) : (
															<ChevronRight size={16} />
														)}
													</div>
												</Button>
											);
										})}
									</div>
								</div>
								{providers.length === 1 && (
									<p className="certificates-section-note">Only one provider available in this region.</p>
								)}
							</div>
						)}
					</div>
				)}

				{step === 'connected' && (
					<div className="contacts-content" style={{ paddingTop: 0 }}>
						<div
							style={{
								display: 'flex',
								flexDirection: 'column',
								alignItems: 'center',
								justifyContent: 'center',
								padding: '40px 16px',
								textAlign: 'center',
								gap: 16
							}}
						>
							<p className="certificates-connected-copy">
								We&apos;ll open the provider&apos;s verification page in a new tab. Complete their process to receive your
								identity certificate.
							</p>

							{publishingCertificates && (
								<div className="certificates-connected-status">
									<Loader2 size={16} className="animate-spin" aria-hidden="true" />
									<p className="certificates-connected-copy">Saving your certificate on-chain...</p>
								</div>
							)}
							{verificationError && (
								<p className="certificates-connected-error">{verificationError}</p>
							)}
						</div>
					</div>
				)}
			</div>
		</PopupShellAction>
	);
};

export default Certificates;
