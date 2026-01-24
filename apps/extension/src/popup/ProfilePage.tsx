/**
 * ProfilePage.tsx
 * 
 * Profile viewing page with search functionality to look up any Keeta address.
 * Shows the user's own profile by default, or the profile of a searched address.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { User, Edit2, Copy, Check, Search, UserPlus, X, BadgeCheck, Lock, Loader2 } from 'lucide-react';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import './styles/pages/send-grouped-review.css';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { getProfileInfo, getProfileInfoForAddress, type ProfileInfo } from '~/lib/profile-update';
import { addContact } from '~/features/contacts/model';
import { fetchCertificatesForAccount } from '~/lib/certificate-service';
import { secureLogger } from '~/lib/secure-logger';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { useKeeta } from '~/lib/keeta-provider';

const shortAddress = (value: { toString(): string } | string): string => {
	const str = value.toString();
	return str.length > 18 ? `${str.slice(0, 10)}...${str.slice(-6)}` : str;
};

type ProfilePageProps = {
	onEdit: () => void;
	onAddContact?: (address: string) => void;
	onFooterChange?: (footer: React.ReactNode | null) => void;
	onContactAdded?: () => void;
};

export default function ProfilePage({ onEdit, onAddContact, onFooterChange, onContactAdded }: ProfilePageProps) {
	const { client, account } = useUserClient();
	const mountedRef = useMountedRef();

	// Search state
	const [searchQuery, setSearchQuery] = useState('');
	const [searchedAddress, setSearchedAddress] = useState<string | null>(null);
	const [searchError, setSearchError] = useState<string | null>(null);

	// Profile state
	const [loading, setLoading] = useState(true);
	const [profile, setProfile] = useState<ProfileInfo | null>(null);
	const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
	const [isKycVerified, setIsKycVerified] = useState(false);

	// Get network from keeta provider for certificate fetching
	const { network } = useKeeta((state) => ({ network: state.network }));
	const [copied, setCopied] = useState(false);

	// Current address being displayed
	const userAddress = account?.publicKeyString?.toString() ?? '';
	const displayAddress = searchedAddress ?? userAddress;
	const isOwnProfile = !searchedAddress || searchedAddress === userAddress;

	// Load profile for a given address
	const loadProfile = useCallback(async (address: string | null) => {
		if (!client) {
			setLoading(false);
			return;
		}

		setLoading(true);
		setSearchError(null);

		try {
			let info: ProfileInfo;

			if (!address || address === userAddress) {
				// Load own profile
				info = await getProfileInfo(client);
				if (mountedRef.current) {
					setSearchedAddress(null);
				}
			} else {
				// Load profile for searched address
				info = await getProfileInfoForAddress(client, address);
			}

			if (mountedRef.current) {
				setProfile(info);
				if (info.avatar) {
					const url = info.avatar.format === 'svg'
						? `data:image/svg+xml;utf8,${encodeURIComponent(info.avatar.data)}`
						: `data:image/webp;base64,${info.avatar.data}`;
					setAvatarUrl(url);

					// Check KYC status for the displayed address
					const addressToCheck = address ?? userAddress;
					if (addressToCheck && network) {
						try {
							const certs = await fetchCertificatesForAccount(network, addressToCheck);
							const hasValidCert = certs.some(cert => cert.isValid());
							if (mountedRef.current) {
								setIsKycVerified(hasValidCert);
							}
						} catch (certError) {
							secureLogger.warn('ProfilePage: failed to check KYC certificates', certError);
							if (mountedRef.current) {
								setIsKycVerified(false);
							}
						}
					}
				} else {
					setAvatarUrl(null);
				}
			}
		} catch (error) {
			secureLogger.warn('ProfilePage: failed to load profile', error);
			if (mountedRef.current) {
				setProfile(null);
				setAvatarUrl(null);
				setIsKycVerified(false);
			}
		} finally {
			if (mountedRef.current) {
				setLoading(false);
			}
		}
	}, [client, userAddress, mountedRef, network]);

	// Initial load
	useEffect(() => {
		void loadProfile(null);
	}, [loadProfile]);

	// Handle search
	const handleSearch = useCallback(() => {
		const query = searchQuery.trim();

		if (!query) {
			// Clear search, show own profile
			setSearchedAddress(null);
			void loadProfile(null);
			return;
		}

		// Validate Keeta address
		try {
			KeetaNet.lib.Account.fromPublicKeyString(query);
			setSearchedAddress(query);
			void loadProfile(query);
		} catch {
			setSearchError('Invalid Keeta address');
		}
	}, [searchQuery, loadProfile]);

	// Handle clearing search
	const handleClearSearch = useCallback(() => {
		setSearchQuery('');
		setSearchedAddress(null);
		setSearchError(null);
		void loadProfile(null);
	}, [loadProfile]);

	// Handle copy address
	const handleCopyAddress = async () => {
		if (displayAddress) {
			try {
				await copyTextToClipboardSecure(displayAddress);
				setCopied(true);
				setTimeout(() => setCopied(false), 2000);
			} catch (error) {
				secureLogger.warn('Failed to copy address:', error);
			}
		}
	};

	// Handle add to contacts
	const handleAddToContacts = useCallback(async () => {
		if (searchedAddress && onAddContact) {
			const displayName = profile?.displayName;
			if (displayName && displayName !== 'Anonymous' && displayName.trim().length > 0) {
				// We have a name, save immediately
				setLoading(true);
				try {
					await addContact(userAddress, {
						name: displayName,
						address: searchedAddress,
						network: 'keeta' // Defaulting to keeta for now as profiles are keeta-specific
					});

					// Change button state or notify
					if (onContactAdded) {
						onContactAdded();
					} else {
						// If no callback, maybe show checkmark on button?
						// For now, let's just reload so the "Add to Contacts" button might go away or change
					}
				} catch (error) {
					secureLogger.warn('Failed to quick add contact', error);
					// Fallback to manual add if quick add fails
					onAddContact(searchedAddress);
				} finally {
					if (mountedRef.current) {
						setLoading(false);
					}
				}
			} else {
				// No name, navigate to add contact form
				onAddContact(searchedAddress);
			}
		}
	}, [onAddContact, searchedAddress, profile, onContactAdded, mountedRef]);

	useEffect(() => {
		if (onFooterChange) {
			const footer = (
				<div className="profile-search-footer" style={{ width: '100%', paddingBottom: 16 }}>
					<div className="messenger-search-field" style={{ boxShadow: 'var(--shadow-card-sm)' }}>
						<Search size={16} className="messenger-search-icon" aria-hidden="true" />
						<input
							placeholder="Search a profile using a valid Keeta address"
							value={searchQuery}
							onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
								setSearchQuery(sanitizeAndReportInput(e.target.value, 'profile.search', { mode: 'address', maxLength: 100 }));
								setSearchError(null);
							}}
							onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
								if (e.key === 'Enter') {
									e.preventDefault();
									handleSearch();
								}
							}}
							className="messenger-search-input"
						/>
						{searchQuery ? (
							<button
								type="button"
								onClick={handleClearSearch}
								className="profile-search-clear"
								aria-label="Clear search"
							>
								<X size={14} />
							</button>
						) : null}
					</div>
					{searchError ? (
						<span className="profile-field-error" role="alert" style={{ marginTop: 8, display: 'block', textAlign: 'center' }}>{searchError}</span>
					) : null}
				</div>
			);
			onFooterChange(footer);
		}
		return () => {
			if (onFooterChange) {
				onFooterChange(null);
			}
		};
	}, [onFooterChange, searchQuery, handleSearch, handleClearSearch, searchError]);

	// Avatar Skeleton
	const AvatarSkeleton = () => (
		<div className="profile-avatar-skeleton" />
	);

	// Profile Info Skeleton
	const ProfileInfoSkeleton = () => (
		<div className="profile-info-skeleton">
			<div className="profile-line-skeleton profile-line-skeleton--lg" />
			<div className="profile-line-skeleton profile-line-skeleton--md" />
			<div className="profile-line-skeleton profile-line-skeleton--sm" />
		</div>
	);

	return (
		<div className="profile-page-container">
			<PopupPageHeader
				title="Profile"
				subtitle={isOwnProfile ? 'Manage your identity' : 'Viewing profile'}
			/>



			{/* Profile Content */}
			<div className="profile-page-scroll">
				{loading ? (
					<div className="profile-identity-card">
						<AvatarSkeleton />
						<ProfileInfoSkeleton />
					</div>
				) : (
					<div className="profile-identity-section">
						<div className="profile-avatar-view-container">
							<div className="profile-avatar-view" aria-hidden="true">
								{avatarUrl ? (
									<img src={avatarUrl} alt="" className="profile-avatar-image" />
								) : (
									<div className="profile-avatar-placeholder">
										<User size={44} />
									</div>
								)}
							</div>
						</div>

						<div className="send-review-grouped-card" style={{ marginTop: 8, textAlign: 'left' }}>
							{/* Name Row */}
							<div className="send-review-grouped-row">
								<div className="send-review-grouped-label">
									<User size={14} />
									<span>Name</span>
								</div>
								<div className="send-review-grouped-content" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
									<span className="send-review-grouped-value" style={{ fontWeight: 600 }}>
										{profile?.displayName || 'Anonymous'}
									</span>
									{isKycVerified ? (
										<BadgeCheck size={16} className="profile-kyc-icon" aria-label="KYC Verified" />
									) : null}
									{isOwnProfile && (
										<button
											type="button"
											className="profile-card-edit-button"
											onClick={onEdit}
											aria-label="Edit Profile"
											style={{ position: 'static', padding: 4, margin: 0, height: 'auto' }}
										>
											<Edit2 size={14} />
										</button>
									)}
								</div>
							</div>

							{/* Address Row */}
							<div
								className="send-review-grouped-row profile-address-row-card"
								onClick={handleCopyAddress}
								role="button"
								tabIndex={0}
								onKeyDown={(e) => {
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										handleCopyAddress();
									}
								}}
							>
								<div className="send-review-grouped-label">
									<User size={14} />
									<span>Address</span>
								</div>
								<div className="send-review-grouped-content">
									<span className="send-review-grouped-value font-mono" style={{ fontSize: 13 }}>
										{shortAddress(displayAddress)}
									</span>
									{copied ? <Check size={14} className="text-success" /> : <Copy size={14} className="text-muted" />}
								</div>
							</div>

							{/* Bio Row */}
							{profile?.bio && (
								<div className="send-review-grouped-row">
									<div className="send-review-grouped-label">
										<User size={14} />
										<span>Bio</span>
									</div>
									<div className="send-review-grouped-content">
										<span className="send-review-grouped-value" style={{ textAlign: 'right' }}>{profile.bio}</span>
									</div>
								</div>
							)}

							{/* Encryption Key Row (Only for own profile) */}
							{isOwnProfile && profile?.encryptionKey && (
								<div className="send-review-grouped-row">
									<div className="send-review-grouped-label">
										<Lock key="lock" size={14} />
										<span>Encryption</span>
									</div>
									<div className="send-review-grouped-content">
										<code className="send-review-grouped-value font-mono" style={{ fontSize: 10, wordBreak: 'break-all' }}>
											{profile.encryptionKey}
										</code>
									</div>
								</div>
							)}
						</div>



						{!isOwnProfile && (
							<button
								type="button"
								className="profile-add-contact-button"
								style={{ width: '100%', justifyContent: 'center', marginTop: 16 }}
								onClick={handleAddToContacts}
								disabled={loading}
							>
								{loading ? (
									<Loader2 size={16} className="animate-spin" />
								) : (
									<UserPlus size={16} />
								)}
								<span>Add to Contacts</span>
							</button>
						)}
					</div>
				)}
			</div>
		</div>
	);
}
