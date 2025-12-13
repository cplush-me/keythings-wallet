/**
 * ProfilePage.tsx
 * 
 * Profile viewing page with search functionality to look up any Keeta address.
 * Shows the user's own profile by default, or the profile of a searched address.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { User, Edit2, Loader2, Copy, Check, Search, UserPlus, X, BadgeCheck } from 'lucide-react';
import { Button, Textarea } from '@keythings/extension-ui';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import { useUserClient } from '~/lib/use-user-client';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { getProfileInfo, getProfileInfoForAddress, type ProfileInfo } from '~/lib/profile-update';
import { fetchCertificatesForAccount } from '~/lib/certificate-service';
import { secureLogger } from '~/lib/secure-logger';
import { copyTextToClipboardSecure } from '~/lib/clipboard';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { useKeeta } from '~/lib/keeta-provider';

const shortAddress = (value: { toString(): string } | string): string => {
	const str = value.toString();
	return str.length > 18 ? `${str.slice(0, 10)}...${str.slice(-6)}` : str;
};

type ProfilePageProps = {
	onEdit: () => void;
	onAddContact?: (address: string) => void;
};

export default function ProfilePage({ onEdit, onAddContact }: ProfilePageProps) {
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
	const handleAddToContacts = () => {
		if (searchedAddress && onAddContact) {
			onAddContact(searchedAddress);
		}
	};

	// Avatar Skeleton
	const AvatarSkeleton = () => (
		<div className="w-28 h-28 rounded-full bg-surface-veil animate-pulse" />
	);

	// Profile Info Skeleton
	const ProfileInfoSkeleton = () => (
		<div className="text-center w-full space-y-3">
			<div className="h-7 w-40 bg-surface-veil rounded-md mx-auto animate-pulse" />
			<div className="h-5 w-32 bg-surface-veil rounded-md mx-auto animate-pulse" />
			<div className="h-4 w-56 bg-surface-veil rounded-md mx-auto animate-pulse mt-4" />
		</div>
	);

	return (
		<div className="profile-page-container flex flex-col h-full">
			<PopupPageHeader
				title="Profile"
				subtitle={isOwnProfile ? 'Manage your identity' : 'Viewing profile'}
			/>

			{/* Search Bar */}
			<div className="px-4 mb-4">
				<div className="relative">
					<Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
					<Textarea
						placeholder="Enter a valid Keeta address"
						value={searchQuery}
						onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
							setSearchQuery(sanitizeAndReportInput(e.target.value, 'profile.search', { mode: 'address', maxLength: 100 }));
							setSearchError(null);
						}}
						onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
							if (e.key === 'Enter') {
								e.preventDefault();
								handleSearch();
							}
						}}
						className="w-full pl-10 pr-10 min-h-[40px] resize-none"
						rows={1}
					/>
					{searchQuery && (
						<button
							type="button"
							onClick={handleClearSearch}
							className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-muted hover:text-foreground transition-colors"
							aria-label="Clear search"
						>
							<X size={14} />
						</button>
					)}
				</div>
				{searchError && (
					<span className="text-xs text-danger mt-1 block">{searchError}</span>
				)}
			</div>

			{/* Profile Content */}
			<div className="flex-1 overflow-y-auto px-4">
				<div className="flex flex-col items-center gap-4 pt-4">
					{/* Avatar */}
					<div className="relative">
						{loading ? (
							<AvatarSkeleton />
						) : (
							<div className="w-28 h-28 rounded-full overflow-hidden bg-surface-veil ring-4 ring-surface-glass shadow-xl">
								{avatarUrl ? (
									<img
										src={avatarUrl}
										alt="Profile"
										className="w-full h-full object-cover"
									/>
								) : (
									<div className="w-full h-full flex items-center justify-center text-muted">
										<User size={44} />
									</div>
								)}
							</div>
						)}
					</div>

					{/* Identity Info */}
					{loading ? (
						<ProfileInfoSkeleton />
					) : (
						<div className="text-center w-full space-y-3">
							<h2 className="text-xl font-bold text-foreground inline-flex items-center justify-center gap-1.5">
								{profile?.displayName || 'Anonymous'}
								{isKycVerified && (
									<BadgeCheck size={18} className="text-accent" aria-label="KYC Verified" />
								)}
							</h2>

							<div className="flex items-center justify-center gap-2">
								<span className="text-xs text-muted font-mono bg-surface-veil px-2 py-1 rounded-md">
									{shortAddress(displayAddress)}
								</span>
								<button
									className="p-1 hover:bg-surface-veil-strong rounded-md transition-colors text-muted hover:text-foreground"
									onClick={handleCopyAddress}
									title="Copy address"
								>
									{copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
								</button>
							</div>

							{profile?.bio && (
								<p className="text-muted text-sm max-w-[280px] mx-auto leading-relaxed">
									{profile.bio}
								</p>
							)}
						</div>
					)}
				</div>
			</div>

			{/* Footer - Actions */}
			<div className="px-4 py-4 mt-auto border-t border-surface-veil">
				{isOwnProfile ? (
					<ActionButton
						label="Edit Profile"
						icon={<Edit2 size={16} />}
						onClick={onEdit}
						variant="primary"
						fullWidth
						disabled={loading}
					/>
				) : (
					<ActionButton
						label="Add to Contacts"
						icon={<UserPlus size={16} />}
						onClick={handleAddToContacts}
						variant="primary"
						fullWidth
						disabled={loading}
						className="rounded-full"
					/>
				)}
			</div>
		</div>
	);
}
