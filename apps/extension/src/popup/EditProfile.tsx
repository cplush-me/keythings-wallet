/**
 * EditProfile.tsx
 * 
 * Profile editing page where users can set their display name, bio, and avatar.
 * Follows the Add Contact pattern for form layout and styling.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, Loader2, Trash2, User } from 'lucide-react';
import { Schema, Either, ParseResult } from 'effect';
import { Input, Textarea } from '@keythings/extension-ui';
import { PopupShellAction } from './components/PopupShellAction';
import { PopupPageHeader } from './components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import './styles/pages/send-grouped-form.css';
import { useQueryClient } from '@tanstack/react-query';
import { useUserClient } from '~/lib/use-user-client';
import { invalidateProfileQueries } from '~/lib/use-profile-query';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { secureLogger } from '~/lib/secure-logger';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { getProfileInfo, updateProfile, calculateAvatarBudget, type ProfileInfo } from '~/lib/profile-update';
import { convertImageSmart, getIconUrlFromResult } from '~/lib/image-to-svg';
import { sendRuntimeMessage } from '~/lib/runtime-messaging';
import { parseSeedResponse } from '~/lib/seed-validation';
import { ed25519SeedToX25519Public } from '~/features/messaging/model/messaging-crypto';
import { bytesToBase64 } from '@keetanetwork/wallet-core';

type EditProfileProps = {
	onBack: () => void;
	onSuccess?: () => void;
};

type ProfileStep = 'form' | 'processing' | 'success';

type AvatarPayload = {
	format: 'svg' | 'webp';
	data: string;
};

const ProfileFormSchema = Schema.Struct({
	displayName: Schema.String.pipe(Schema.minLength(1, { message: () => 'Display name is required.' }), Schema.maxLength(50, { message: () => 'Display name must be 50 characters or less.' })),
	bio: Schema.optional(Schema.String.pipe(Schema.maxLength(280, { message: () => 'Bio must be 280 characters or less.' })))
});

import { PROCESSING_ANIMATION_URL as PROCESSING_AVATAR_URL } from './lib/assets';

export const EditProfile: React.FC<EditProfileProps> = ({ onBack, onSuccess }) => {
	const { client, account } = useUserClient();
	const queryClient = useQueryClient();
	const mountedRef = useMountedRef();

	// Form state
	const [displayName, setDisplayName] = useState('');
	const [bio, setBio] = useState('');
	const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
	const [avatarPayload, setAvatarPayload] = useState<AvatarPayload | null>(null);
	const [avatarError, setAvatarError] = useState<string | null>(null);
	const [encryptionKey, setEncryptionKey] = useState<string | null>(null);

	// Initial values to detect changes
	const [initialProfile, setInitialProfile] = useState<ProfileInfo | null>(null);

	// UI state
	const [step, setStep] = useState<ProfileStep>('form');
	const [loading, setLoading] = useState(true);
	const [saving, setSaving] = useState(false);
	const [errors, setErrors] = useState<{ displayName?: string; bio?: string; form?: string }>({});
	const [processingVideoError, setProcessingVideoError] = useState(false);

	// File input ref
	const fileInputRef = React.useRef<HTMLInputElement>(null);

	// Load current profile
	useEffect(() => {
		let mounted = true;

		const loadProfile = async () => {
			if (!client) {
				setLoading(false);
				return;
			}

			try {
				setLoading(true);
				const profile = await getProfileInfo(client);

				if (mounted) {
					setDisplayName(profile.displayName);
					setBio(profile.bio);
					setInitialProfile(profile);

					// Set existing encryption key if available
					if (profile.encryptionKey) {
						setEncryptionKey(profile.encryptionKey);
					}

					// Set avatar preview if exists
					if (profile.avatar) {
						const previewUrl = profile.avatar.format === 'svg'
							? `data:image/svg+xml;utf8,${encodeURIComponent(profile.avatar.data)}`
							: `data:image/webp;base64,${profile.avatar.data}`;
						setAvatarPreview(previewUrl);
						setAvatarPayload(profile.avatar);
					}
				}
			} catch (error) {
				secureLogger.warn('EditProfile: failed to load profile', error);
			} finally {
				if (mounted) {
					setLoading(false);
				}
			}
		};

		void loadProfile();
		return () => { mounted = false; };
	}, [client]);

	// Generate encryption key if not present
	useEffect(() => {
		if (encryptionKey || loading) {
			return;
		}

		const generateKey = async () => {
			try {
				const seedResponse = await sendRuntimeMessage({ type: 'GET_SEED' });
				const seedBytes = parseSeedResponse(seedResponse);
				if (seedBytes) {
					const x25519Pub = ed25519SeedToX25519Public(seedBytes);
					setEncryptionKey(bytesToBase64(x25519Pub));
				}
			} catch (error) {
				secureLogger.warn('EditProfile: failed to generate encryption key', error);
			}
		};

		void generateKey();
	}, [encryptionKey, loading]);

	// Check if form has changes
	const hasChanges = useMemo(() => {
		if (!initialProfile) return false;

		const nameChanged = displayName.trim() !== (initialProfile.displayName || '');
		const bioChanged = bio.trim() !== (initialProfile.bio || '');
		const avatarChanged = avatarPayload !== initialProfile.avatar;

		return nameChanged || bioChanged || avatarChanged;
	}, [displayName, bio, avatarPayload, initialProfile]);

	const canSave = useMemo(() => {
		return !!displayName.trim() && hasChanges && !!client && !!account;
	}, [displayName, hasChanges, client, account]);

	// Handle name change
	const handleNameChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'edit-profile.displayName', {
			maxLength: 50,
			preserveNewLines: false
		});
		setDisplayName(sanitized);
		setErrors(prev => {
			if (!prev.displayName) return prev;
			const next = { ...prev };
			delete next.displayName;
			return next;
		});
	}, []);

	// Handle bio change
	const handleBioChange = useCallback((value: string) => {
		const sanitized = sanitizeAndReportInput(value, 'edit-profile.bio', {
			maxLength: 280,
			preserveNewLines: true
		});
		setBio(sanitized);
		setErrors(prev => {
			if (!prev.bio) return prev;
			const next = { ...prev };
			delete next.bio;
			return next;
		});
	}, []);

	// Handle avatar upload
	const handleAvatarUpload = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
		const file = event.target.files?.[0];
		if (!file) return;

		// Validate file type
		if (!file.type.startsWith('image/')) {
			setAvatarError('Please select a valid image file.');
			return;
		}

		// Validate file size (5MB limit)
		if (file.size > 5 * 1024 * 1024) {
			setAvatarError('Image size must be less than 5MB.');
			return;
		}

		try {
			const dataUrl = await new Promise<string>((resolve, reject) => {
				const reader = new FileReader();
				reader.onload = (e) => {
					const result = e.target?.result;
					if (!result || typeof result !== 'string') {
						reject(new Error('Invalid image data.'));
						return;
					}
					resolve(result);
				};
				reader.onerror = () => reject(new Error('Failed to read image file.'));
				reader.readAsDataURL(file);
			});

			// Calculate budget based on current display name
			const budget = calculateAvatarBudget(displayName);

			const conversionAttempts = [
				{ maxDimension: 128, webpQuality: 0.75 },
				{ maxDimension: 96, webpQuality: 0.65 },
				{ maxDimension: 72, webpQuality: 0.55 },
				{ maxDimension: 48, webpQuality: 0.45 }
			];

			let chosenPayload: AvatarPayload | null = null;
			let chosenResult: Awaited<ReturnType<typeof convertImageSmart>> | null = null;

			// Progressive compression loop
			for (const options of conversionAttempts) {
				try {
					const result = await convertImageSmart(dataUrl, {
						...options,
						maxSize: budget
					});

					if (result.size <= budget) {
						chosenResult = result;
						chosenPayload = result.format === 'svg'
							? { format: 'svg', data: result.data }
							: { format: 'webp', data: result.data };
						break;
					}
				} catch (conversionError) {
					secureLogger.warn('EditProfile: icon conversion attempt failed', conversionError);
				}
			}

			if (!mountedRef.current) return;

			if (!chosenPayload || !chosenResult) {
				setAvatarError('Image is too complex to fit in profile. Please try a simpler image.');
				setAvatarPayload(null);
				setAvatarPreview(null);
				return;
			}

			setAvatarPreview(getIconUrlFromResult(chosenResult));
			setAvatarPayload(chosenPayload);
			setAvatarError(null);
		} catch (error) {
			secureLogger.error('EditProfile: avatar upload failed', error);
			if (mountedRef.current) {
				setAvatarError('Failed to process image.');
			}
		}
	}, [displayName, mountedRef]);

	// Handle avatar button click
	const handleAvatarButtonClick = useCallback(() => {
		if (avatarPreview) {
			// Delete avatar
			setAvatarPreview(null);
			setAvatarPayload(null);
			setAvatarError(null);
			if (fileInputRef.current) {
				fileInputRef.current.value = '';
			}
		} else {
			// Upload new avatar
			fileInputRef.current?.click();
		}
	}, [avatarPreview]);

	// Handle form submit
	const handleSave = useCallback(async () => {
		if (!client) {
			setErrors({ form: 'Unlock your wallet to update profile.' });
			return;
		}

		// Validate form
		const validation = Schema.validateEither(ProfileFormSchema)({ displayName, bio });
		if (Either.isLeft(validation)) {
			const fieldErrors: { displayName?: string; bio?: string } = {};
			const issues = ParseResult.ArrayFormatter.formatIssueSync(validation.left.issue);
			for (const issue of issues) {
				const field = issue.path[0];
				if (field === 'displayName' || field === 'bio') {
					fieldErrors[field] = issue.message;
				}
			}
			setErrors(fieldErrors);
			return;
		}

		try {
			setSaving(true);
			setErrors({});
			setStep('processing');

			await updateProfile({
				client,
				displayName: validation.right.displayName,
				bio: validation.right.bio,
				avatar: avatarPayload ?? undefined,
				encryptionKey: encryptionKey ?? undefined
			});

			// The profile page reads through a query cached with a five minute
			// staleTime. Without this it keeps showing the pre-save value, so a
			// successful update looks like it did nothing.
			await invalidateProfileQueries(queryClient);

			if (mountedRef.current) {
				setStep('success');

				// Auto-close after success
				setTimeout(() => {
					if (mountedRef.current && onSuccess) {
						onSuccess();
					}
				}, 2000);
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to update profile.';
			secureLogger.error('EditProfile: save failed', error);

			if (mountedRef.current) {
				setErrors({ form: message });
				setStep('form');
			}
		} finally {
			if (mountedRef.current) {
				setSaving(false);
			}
		}
	}, [client, displayName, bio, avatarPayload, mountedRef, onSuccess]);

	// Render form step
	const renderForm = () => (
		<>
			<PopupPageHeader
				title="Edit Profile"
				subtitle="Set your display name and avatar"
			/>

			<form
				className="profile-form"
				onSubmit={(e) => {
					e.preventDefault();
					void handleSave();
				}}
			>
				{/* Avatar Section */}
				<div className="profile-avatar-section">
					<div
						className="profile-avatar-container"
						onClick={handleAvatarButtonClick}
						role="button"
						tabIndex={0}
						onKeyDown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								handleAvatarButtonClick();
							}
						}}
						aria-label={avatarPreview ? 'Change avatar' : 'Upload avatar'}
					>
						{avatarPreview ? (
							<img
								src={avatarPreview}
								alt="Profile avatar"
								className="profile-avatar-image"
							/>
						) : (
							<div className="profile-avatar-placeholder">
								<User size={40} />
							</div>
						)}
						<div className="profile-avatar-badge">
							{avatarPreview ? <Trash2 size={14} /> : <Camera size={14} />}
						</div>
					</div>
					<input
						ref={fileInputRef}
						type="file"
						accept="image/*"
						onChange={handleAvatarUpload}
						className="sr-only"
						aria-hidden="true"
					/>
					{avatarError && <span className="profile-field-error">{avatarError}</span>}
				</div>

				{/* Form Error */}
				{errors.form && (
					<div className="profile-form-error" role="alert">
						{errors.form}
					</div>
				)}

				{/* Standardized Grouped Card */}
				<div className="send-form-grouped-card">
					{/* Display Name Row */}
					<div className="send-form-grouped-row">
						<div className="send-form-label">Display Name</div>
						<input
							type="text"
							id="profileDisplayName"
							className="send-form-grouped-input"
							value={displayName}
							onChange={(e) => handleNameChange(e.target.value)}
							placeholder="Enter your name"
							maxLength={50}
							disabled={saving}
						/>
						{errors.displayName && <span className="profile-field-error">{errors.displayName}</span>}
					</div>

					{/* Bio Row */}
					<div className="send-form-grouped-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
						<div className="send-form-label" style={{ width: '100%', display: 'flex', justifyContent: 'space-between' }}>
							<span>Bio</span>
							<span className="text-muted font-normal" style={{ fontSize: 10 }}>max 280 chars</span>
						</div>
						<textarea
							id="profileBio"
							className="send-form-grouped-input"
							style={{ minHeight: 80, padding: '4px 0', width: '100%' }}
							value={bio}
							onChange={(e) => handleBioChange(e.target.value)}
							placeholder="Tell the world about yourself..."
							maxLength={280}
							disabled={saving}
						/>
						{errors.bio && <span className="profile-field-error">{errors.bio}</span>}
					</div>

					{/* Encryption Key Row (Read-Only) */}
					<div className="send-form-grouped-row">
						<div className="send-form-label">Encryption Key</div>
						<div style={{ width: '100%' }}>
							<input
								type="text"
								className="send-form-grouped-input font-mono text-muted"
								style={{ fontSize: 11 }}
								value={encryptionKey ?? 'Generating...'}
								readOnly
								disabled
							/>
							<span className="send-form-access-hint">
								Required for encrypted messaging.
							</span>
						</div>
					</div>
				</div>
			</form>
		</>
	);

	// Render processing step
	const renderProcessing = () => (
		<div className="send-processing" role="status" aria-live="polite">
			<div className="send-processing-content">
				<div className="send-processing-visual">
					{processingVideoError ? (
						<div className="send-processing-fallback" role="img" aria-label="Processing">
							<User size={48} />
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
				<h2 className="send-processing-title">Updating Profile</h2>
				<p className="send-processing-description">
					Please wait while your profile is being updated...
				</p>
			</div>
		</div>
	);

	// Render success step
	const renderSuccess = () => (
		<div className="send-result" role="status" aria-live="polite">
			<div className="send-result-content">
				<div className="send-result-icon">
					<CheckCircle2 size={48} />
				</div>
				<h2 className="send-result-title">Profile Updated</h2>
				<p className="send-result-description">
					Your profile has been saved on-chain.
				</p>
				<p className="send-result-hint">
					Closing shortly...
				</p>
			</div>
		</div>
	);

	// Footer content based on step
	const footerContent = useMemo(() => {
		if (step === 'form') {
			return (
				<ActionButton
					type="submit"
					label={saving ? 'Saving...' : 'Save Profile'}
					icon={saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
					variant="primary"
					fullWidth
					onClick={handleSave}
					disabled={!canSave || saving || loading}
				/>
			);
		}

		return null;
	}, [step, saving, canSave, loading, handleSave]);

	return (
		<PopupShellAction
			onBack={step === 'form' ? onBack : undefined}
			footer={footerContent}
			className="profile-page"
		>
			{loading ? (
				<div className="profile-loading-state">
					<Loader2 size={24} className="animate-spin text-muted" />
					<span className="text-muted">Loading profile...</span>
				</div>
			) : step === 'form' ? (
				renderForm()
			) : step === 'processing' ? (
				renderProcessing()
			) : (
				renderSuccess()
			)}
		</PopupShellAction>
	);
};

export default EditProfile;
