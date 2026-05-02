import React, { useState, useEffect, useRef } from 'react';
import { Schema, Either } from 'effect';
import {
	User,
	Settings as SettingsIcon,
	LogOut,
	ShieldCheck,
	Coins,
	HardDrive,
	Pencil,
	Lock,
	RotateCcw,
	Loader2,
	ChevronRight,
	BadgeCheck,
	Check
} from 'lucide-react';
import { useKeeta } from '~/lib/keeta-provider';
import { useUserClient } from '~/lib/use-user-client';
import { createPortal } from 'react-dom';
import { getWalletSettings, DEFAULT_WALLET_SETTINGS, type WalletTheme } from '~/lib/settings';
import { getProfileInfo, type ProfileInfo } from '~/lib/profile-update';
import { normalizeProfileInfo } from '~/lib/profile-validation';
import { fetchCertificatesForAccount } from '~/lib/certificate-service';
import { secureLogger } from '~/lib/secure-logger';

const PROFILE_CACHE_VERSION = 1;
const PROFILE_CACHE_TTL_MS = 1000 * 60 * 5;

const ProfileInfoSchema = Schema.Struct({
	displayName: Schema.String,
	bio: Schema.String,
	avatar: Schema.optional(Schema.Struct({
		format: Schema.Union(Schema.Literal('svg'), Schema.Literal('webp')),
		data: Schema.String
	})),
	rawMetadata: Schema.optional(Schema.String)
});

const CachedProfileSchema = Schema.Struct({
	v: Schema.Literal(PROFILE_CACHE_VERSION),
	cachedAt: Schema.Number.pipe(Schema.filter((n) => Number.isInteger(n) && n >= 0, { message: () => 'Invalid cache timestamp' })),
	info: ProfileInfoSchema
});

type ProfileProps = {
	onSelectContacts?: () => void;
	onSelectCertificates?: () => void;
	onSelectManageTokens?: () => void;
	onSelectManageStorage?: () => void;
	onSelectEditProfile?: () => void;
	onSelectSettings?: () => void;
	onSelectLock?: () => void;
	onSelectLogout?: () => void;
	onRecoverFromVotingConflict?: () => void;
	recoveryLoading?: boolean;
	recoveryCompleted?: boolean;
};

export default function Profile({
	onSelectContacts,
	onSelectCertificates,
	onSelectManageTokens,
	onSelectManageStorage,
	onSelectEditProfile,
	onSelectSettings,
	onSelectLock,
	onSelectLogout,
	onRecoverFromVotingConflict,
	recoveryLoading = false,
	recoveryCompleted = false
}: ProfileProps) {
	const { account, network, activeWallet } = useKeeta();
	const { client } = useUserClient();
	const [isOpen, setIsOpen] = useState(false);
	const [theme, setTheme] = useState<WalletTheme>(DEFAULT_WALLET_SETTINGS.theme);
	const menuRef = useRef<HTMLDivElement>(null);

	// Profile cache helpers
	const getProfileCache = (address: string): ProfileInfo | null => {
		try {
			const cacheKey = `keeta_profile_cache_${address}`;
			const cached = localStorage.getItem(cacheKey);
			if (!cached) {
				return (null);
			}

			const parsedJson = JSON.parse(cached);
			const parsed = Schema.validateEither(CachedProfileSchema)(parsedJson);
			if (Either.isLeft(parsed)) {
				localStorage.removeItem(cacheKey);
				return (null);
			}

			if (Date.now() - parsed.right.cachedAt > PROFILE_CACHE_TTL_MS) {
				localStorage.removeItem(cacheKey);
				return (null);
			}

			return (normalizeProfileInfo(parsed.right.info));
		} catch {
			return null;
		}
	};

	const setProfileCache = (address: string, info: ProfileInfo) => {
		try {
			const cacheKey = `keeta_profile_cache_${address}`;
			localStorage.setItem(
				cacheKey,
				JSON.stringify({
					v: PROFILE_CACHE_VERSION,
					cachedAt: Date.now(),
					info
				})
			);
		} catch (error) {
			secureLogger.warn('Failed to cache profile info', error);
		}
	};

	// Profile metadata state - initialize from cache if available to prevent flicker
	const [profileInfo, setProfileInfo] = useState<ProfileInfo | null>(() => {
		if (account?.publicKeyString) {
			return getProfileCache(account.publicKeyString.toString());
		}
		return null;
	});

	const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
	const [isKycVerified, setIsKycVerified] = useState(false);

	// Update avatar URL when profile info changes
	useEffect(() => {
		if (profileInfo?.avatar) {
			const url = profileInfo.avatar.format === 'svg'
				? `data:image/svg+xml;utf8,${encodeURIComponent(profileInfo.avatar.data)}`
				: `data:image/webp;base64,${profileInfo.avatar.data}`;
			setAvatarUrl(url);
		} else {
			setAvatarUrl(null);
		}
	}, [profileInfo]);

	// Load theme and profile data when opening
	useEffect(() => {
		if (isOpen) {
			// 1. Load Theme
			getWalletSettings().then(settings => {
				setTheme(settings.theme);
			});

			// 2. Load Profile Info & Certificates
			const loadMetadata = async () => {
				if (!client || !account) return;

				const address = account.publicKeyString.toString();

				// Try to update from cache immediately if we haven't already (e.g. account switch)
				if (!profileInfo) {
					const cached = getProfileCache(address);
					if (cached) {
						setProfileInfo(cached);
					}
				}

				try {
					// Fetch Profile Info
					const info = await getProfileInfo(client);

					// Only update if changed (simple check) to avoid unnecessary re-renders
					// or simply update always to be fresh
					setProfileInfo(info);
					setProfileCache(address, info);

					// Fetch Certificates (KYC)
					if (network) {
						try {
							const certs = await fetchCertificatesForAccount(network, address);
							const hasValidCert = certs.some(cert => cert.isValid());
							setIsKycVerified(hasValidCert);
						} catch (certError) {
							secureLogger.warn('Profile: failed to check KYC certificates', certError);
							setIsKycVerified(false);
						}
					}
				} catch (error) {
					secureLogger.warn('Profile: failed to load metadata', error);
				}
			};

			void loadMetadata();
		} else {
			// When closed, we still want to ensure the displayed name (in navbar) is correct/cached
			// The navbar instance of Profile renders with isOpen=false usually. 
			// Wait, the "Trigger" is what shows the name. 
			// The Profile component is mounted in Dashboard.

			if (account) {
				const address = account.publicKeyString.toString();
				// If we don't have profile info yet, try cache
				if (!profileInfo) {
					const cached = getProfileCache(address);
					if (cached) {
						setProfileInfo(cached);
					}
				}

				// We should also potentially refresh in background if this is the main navbar instance
				// But let's avoid too many requests. 
				// The isOpen effect handles the "Open Menu" fetch.
				// We might want a separate effect for "On Mount/Account Change" fetch.
			}
		}
	}, [isOpen, client, account, network]);

	// Effect to handle account switching specifically
	useEffect(() => {
		if (account) {
			const address = account.publicKeyString.toString();
			const cached = getProfileCache(address);
			setProfileInfo(cached); // Set to cache (or null) immediately on switch

			// If we have a client, we could silently refresh? 
			// For now, relies on opening the menu to refresh, OR we can trigger a silent refresh here.
			if (client) {
				getProfileInfo(client).then(info => {
					setProfileInfo(info);
					setProfileCache(address, info);
				}).catch((error: unknown) => secureLogger.warn('Failed to fetch profile info', error));
			}
		} else {
			setProfileInfo(null);
		}
	}, [account?.publicKeyString?.toString(), client]);

	// Close when clicking outside
	useEffect(() => {
		const handleClickOutside = (event: MouseEvent) => {
			if (isOpen && menuRef.current && !menuRef.current.contains(event.target as Node)) {
				setIsOpen(false);
			}
		};

		document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, [isOpen]);

	const handleSelect = (callback?: () => void, closeAfterSelection = true) => {
		if (closeAfterSelection) {
			setIsOpen(false);
		}
		if (callback) {
			// Small delay to allow menu animation if needed, or immediate
			callback();
		}
	};

	const accountName = activeWallet?.name || 'Account 1';
	const displayName = profileInfo?.displayName || accountName;

	const publicKeyStr = account?.publicKeyString?.toString();
	const displayAddress = publicKeyStr
		? `${publicKeyStr.slice(0, 6)}...${publicKeyStr.slice(-4)}`
		: '';

	// Simple identicon generator based on address
	const getIdenticonColor = (str: string) => {
		let hash = 0;
		for (let i = 0; i < str.length; i++) {
			hash = str.charCodeAt(i) + ((hash << 5) - hash);
		}
		const c = (hash & 0x00ffffff).toString(16).toUpperCase();
		return '#' + '00000'.substring(0, 6 - c.length) + c;
	};

	const identiconColor = publicKeyStr
		? getIdenticonColor(publicKeyStr)
		: undefined;

	const renderMenu = () => (
		<div className="keeta-theme" data-theme={theme}>
			<div className="profile-backdrop" onClick={() => setIsOpen(false)} />
			<div className="profile-menu" ref={menuRef}>
				<div className="profile-header">
					<div
						className="profile-avatar"
						style={!avatarUrl && identiconColor ? { backgroundColor: identiconColor } : undefined}
					>
						{avatarUrl ? (
							<img src={avatarUrl} alt={displayName} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
						) : (
							displayName.charAt(0).toUpperCase()
						)}
					</div>
					<div className="profile-info">
						<div className="profile-name" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
							<span>{displayName}</span>
							{isKycVerified && (
								<BadgeCheck size={16} className="profile-verified-badge" aria-label="Verified" />
							)}
						</div>
						<div className="profile-address">{displayAddress}</div>
					</div>
					<button
						className="profile-edit-btn"
						onClick={() => handleSelect(onSelectEditProfile)}
						aria-label="Edit Profile"
					>
						<Pencil size={16} />
					</button>
				</div>

				<div className="profile-groups">
					{/* Group 2: Assets & Data */}
					<div className="profile-group">
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectLock)}
						>
							<Lock size={18} />
							<span>Lock Wallet</span>
						</button>
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectManageTokens)}
						>
							<Coins size={18} />
							<span>Manage Tokens</span>
						</button>
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectManageStorage)}
						>
							<HardDrive size={18} />
							<span>Storage</span>
						</button>
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectContacts)}
						>
							<User size={18} />
							<span>Contacts</span>
						</button>
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectCertificates)}
						>
							<ShieldCheck size={18} />
							<span>Certificates</span>
						</button>
						{/* Recovery Action - Only show if callback provided */}
						{onRecoverFromVotingConflict && (
							<button
								className="profile-item"
								onClick={() => handleSelect(onRecoverFromVotingConflict, false)}
								disabled={recoveryLoading}
							>
								{recoveryCompleted ? (
									<Check size={18} className="text-success" />
								) : recoveryLoading ? (
									<Loader2 size={18} className="animate-spin-reverse" />
								) : (
									<RotateCcw size={18} />
								)}
								<span>
									{recoveryCompleted
										? 'Recovery Complete'
										: recoveryLoading
											? 'Recovering...'
											: 'Recover Consensus'}
								</span>
							</button>
						)}
					</div>

					{/* Group 4: Settings & Logout */}
					<div className="profile-group">
						<button
							className="profile-item"
							onClick={() => handleSelect(onSelectSettings)}
						>
							<SettingsIcon size={18} />
							<span>Wallet Settings</span>
						</button>
						<button
							className="profile-item profile-item--danger"
							onClick={() => handleSelect(onSelectLogout)}
						>
							<LogOut size={18} />
							<span>Log out</span>
						</button>
					</div>
				</div>

				<div className="profile-footer">
					<span>KeyThings Wallet v0.6.0</span>
				</div>
			</div>
		</div>
	);

	return (
		<>
			{/* Trigger Button (always visible in navbar) */}
			<button
				className="profile-trigger"
				onClick={() => setIsOpen(true)}
				aria-label="Open Profile Menu"
			>
				<div
					className="profile-trigger-avatar"
					style={!avatarUrl && identiconColor ? { backgroundColor: identiconColor } : undefined}
				>
					{/* Note: We use global cached state if available, or just fallback to simple logic for trigger to keep it lightweight */}
					{avatarUrl ? (
						<img src={avatarUrl} alt={displayName} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
					) : (
						displayName.charAt(0).toUpperCase()
					)}
				</div>
				<div className="profile-trigger-info">
					<div className="profile-trigger-name">{displayName}</div>
				</div>
			</button>

			{/* Render Menu in Portal to break out of navbar overflow/positioning */}
			{isOpen && createPortal(renderMenu(), document.body)}
		</>
	);
}
