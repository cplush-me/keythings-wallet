import React, { useCallback, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, Plus } from 'lucide-react';
import { Button } from '@keythings/extension-ui';
import { PopupShellAction } from '~/popup/components/PopupShellAction';
import { PopupPageHeader } from '~/popup/components/PopupPageHeader';
import ActionButton from './components/ActionButton';
import './styles/pages/send-grouped-form.css';
import * as KeetaNet from '~/lib/platform/keetanet-client';
import { Schema, Either, ParseResult } from 'effect';
import { addContact, type ContactRecord } from '~/features/contacts/model';
import { secureLogger } from '~/lib/secure-logger';
import {
	detectAndReportFormTampering,
	sanitizeAndReportInput,
	sanitizeUserInput
} from '~/lib/ui-security';
import { useKeeta } from '~/lib/keeta-provider';
import { showToast } from '~/lib/ui-store';


type AddContactProps = {
	onComplete: (address?: string, name?: string) => void;
	initialAddress?: string | null;
	onBack: () => void;
};

type ContactNetwork = 'keeta' | 'base' | 'ethereum';

import { NETWORK_ICONS, getNetworkIconUrl } from './lib/assets';

const NETWORK_OPTIONS: readonly { value: ContactNetwork; label: string; subtitle?: string }[] = [
	{ value: 'keeta', label: 'Keeta', subtitle: 'Native Network' },
	{ value: 'base', label: 'Base', subtitle: 'EVM Layer 2' },
	{ value: 'ethereum', label: 'Ethereum', subtitle: 'Mainnet' }
];

type ContactFormState = {
	name: string;
	network: ContactNetwork;
	address: string;
};

type ContactFormErrors = Partial<Record<keyof ContactFormState | 'form', string>>;

const defaultFormState = (initialAddress?: string | null): ContactFormState => ({
	name: '',
	network: 'keeta',
	address: initialAddress?.trim() ?? ''
});

const BaseEvmAddressSchema = Schema.String.pipe(
	Schema.filter((value) => /^0x[0-9a-fA-F]{40}$/.test(value.trim()), { message: () => 'Enter a valid EVM address.' })
);

const KeetaAddressSchema = Schema.String.pipe(
	Schema.filter((value) => {
		const trimmed = value.trim();
		if (trimmed.length === 0) return false;
		try {
			KeetaNet.lib.Account.fromPublicKeyString(trimmed);
			return true;
		} catch {
			return false;
		}
	}, { message: () => 'Enter a valid Keeta public address.' })
);

const ContactFormSchema = Schema.Struct({
	name: Schema.String.pipe(Schema.minLength(1, { message: () => 'Name is required.' })),
	network: Schema.Union(
		Schema.Literal('keeta'),
		Schema.Literal('base'),
		Schema.Literal('ethereum')
	),
	address: Schema.String.pipe(Schema.minLength(1, { message: () => 'Address is required.' }))
});

type ContactFormInput = Schema.Schema.Type<typeof ContactFormSchema>;

const validateContactForm = (state: ContactFormState): ContactFormErrors => {
	const result = Schema.validateEither(ContactFormSchema)(state);
	const newErrors: ContactFormErrors = {};

	if (Either.isLeft(result)) {
		const issues = ParseResult.ArrayFormatter.formatIssueSync(result.left.issue);
		for (const issue of issues) {
			const path = issue.path;
			if (path.length > 0) {
				const field = path[0] as string;
				if (field === 'name' || field === 'network' || field === 'address') {
					if (!newErrors[field]) {
						newErrors[field] = issue.message;
					}
				}
			}
		}
		return newErrors;
	}

	const { network, address } = result.right;

	if (network === 'keeta') {
		const addrResult = Schema.validateEither(KeetaAddressSchema)(address);
		if (Either.isLeft(addrResult)) {
			const issues = ParseResult.ArrayFormatter.formatIssueSync(addrResult.left.issue);
			const firstIssue = issues[0];
			newErrors.address = firstIssue?.message ?? 'Enter a valid Keeta public address.';
		}
	} else {
		const addrResult = Schema.validateEither(BaseEvmAddressSchema)(address);
		if (Either.isLeft(addrResult)) {
			newErrors.address =
				network === 'base' ? 'Enter a valid Base address.' : 'Enter a valid Ethereum address.';
		}
	}

	return newErrors;
};

/**
 * AddContact content component - displays contact form.
 * Uses PopupPageHeader for the title and PopupShellAction for the shell.
 */

const AddContact: React.FC<AddContactProps> = ({ onComplete, initialAddress, onBack }) => {
	const { account } = useKeeta();
	const accountAddress = account?.publicKeyString?.toString() ?? '';
	const [form, setForm] = useState<ContactFormState>(defaultFormState(initialAddress));
	const [errors, setErrors] = useState<ContactFormErrors>({});
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isNetworkMenuOpen, setIsNetworkMenuOpen] = useState(false);
	const selectedNetworkOption = NETWORK_OPTIONS.find((option) => option.value === form.network);

	const handleNetworkSelect = useCallback((network: ContactNetwork) => {
		setForm((prev) => ({ ...prev, network }));
		setIsNetworkMenuOpen(false);
		setErrors((prev) => ({ ...prev, network: undefined, address: undefined }));
	}, []);

	const handleInputChange = useCallback((field: keyof ContactFormState) => {
		return (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
			const sanitized = sanitizeAndReportInput(event.target.value, `add-contact.${field}`, {
				preserveNewLines: false,
				mode: field === 'address' ? 'address' : 'default'
			});

			if (sanitized !== event.target.value) {
				event.target.value = sanitized;
			}

			setForm((prev) => ({ ...prev, [field]: sanitized }));

			if (errors[field]) {
				setErrors((prev) => ({ ...prev, [field]: undefined }));
			}
		};
	}, [errors]);

	const sanitizeForm = useCallback(
		(state: ContactFormState): ContactFormState => ({
			name: sanitizeUserInput(state.name, { mode: 'default' }),
			network: state.network,
			address: sanitizeUserInput(state.address, { mode: 'address' })
		}),
		[]
	);

	const validateForm = useCallback((state: ContactFormState): ContactFormErrors => {
		return validateContactForm(state);
	}, []);

	const handleSubmit = useCallback(async (e: React.FormEvent) => {
		e.preventDefault();

		const sanitizedForm = sanitizeForm(form);
		const tampered = detectAndReportFormTampering(form, sanitizedForm, 'add-contact.form');

		if (tampered) {
			setForm(sanitizedForm);
		}

		const validationErrors = validateForm(sanitizedForm);
		if (Object.keys(validationErrors).length > 0) {
			setErrors(validationErrors);
			return;
		}

		setIsSubmitting(true);
		setErrors({});

		if (!accountAddress) {
			setErrors({ form: 'No account selected. Please select an account first.' });
			setIsSubmitting(false);
			return;
		}

		try {
			const contact: Omit<ContactRecord, 'id' | 'createdAt'> = {
				name: sanitizedForm.name.trim(),
				address: sanitizedForm.address.trim(),
				network: sanitizedForm.network
			};

			await addContact(accountAddress, contact);
			showToast('Contact added successfully!', 'success');
			onComplete(contact.address, contact.name);
		} catch (error) {
			secureLogger.error('Failed to add contact:', error);
			showToast('Failed to add contact. Please try again.', 'error');
			setErrors({ form: 'Failed to add contact. Please try again.' });
		} finally {
			setIsSubmitting(false);
		}
	}, [accountAddress, form, onComplete, sanitizeForm, validateForm]);

	const footerContent = (
		<ActionButton
			type="submit"
			form="add-contact-form"
			label={isSubmitting ? 'Adding contact...' : 'Add contact'}
			icon={isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
			variant="primary"
			fullWidth
			disabled={isSubmitting}
		/>
	);

	return (
		<PopupShellAction
			onBack={onBack}
			footer={footerContent}
		>
			<PopupPageHeader
				title="Add contact"
				subtitle="Save a new address to your contacts"
			/>
			<form
				id="add-contact-form"
				className="page-form add-contact-form"
				onSubmit={handleSubmit}
				noValidate
			>
				{errors.form ? (
					<div className="send-form-error" role="alert">
						{errors.form}
					</div>
				) : null}

				<div className="send-form-grouped-card">
					{/* Network Selection Row */}
					<div className="send-form-grouped-row">
						<div className="send-form-label">Network</div>
						<div className="send-form-grouped-input-row">
							<button
								type="button"
								className="send-token-selector send-form-grouped-selector"
								style={{ width: '100%', justifyContent: 'space-between', padding: '0' }}
								onClick={() => setIsNetworkMenuOpen(true)}
								disabled={isSubmitting}
							>
								<div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
									<div className="send-token-icon" style={{ width: 24, height: 24 }}>
										<img
											src={getNetworkIconUrl(form.network) ?? NETWORK_ICONS.keeta}
											alt=""
											style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover' }}
										/>
									</div>
									<div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', lineHeight: 1.2 }}>
										<span className="send-token-symbol" style={{ fontSize: 13 }}>
											{selectedNetworkOption?.label ?? 'Unknown'}
										</span>
										{selectedNetworkOption?.subtitle && (
											<span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 400 }}>
												{selectedNetworkOption.subtitle}
											</span>
										)}
									</div>
								</div>
								<ChevronDown size={14} className="text-muted" />
							</button>
						</div>
						{errors.network && <span className="send-field-error">{errors.network}</span>}
					</div>

					{/* Name Input Row */}
					<div className="send-form-grouped-row">
						<div className="send-form-label">Name</div>
						<input
							id="contact-name"
							type="text"
							className="send-form-grouped-input"
							placeholder="Keeta Labs"
							value={form.name}
							onChange={handleInputChange('name')}
							disabled={isSubmitting}
						/>
						{errors.name && <span className="send-field-error">{errors.name}</span>}
					</div>

					{/* Address Input Row */}
					<div className="send-form-grouped-row" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
						<div className="send-form-label">
							{form.network === 'keeta'
								? 'Keeta address'
								: form.network === 'base'
									? 'Base address'
									: 'Ethereum address'}
						</div>
						<textarea
							id="contact-address"
							className="send-form-grouped-input"
							style={{ minHeight: 60, padding: '4px 0', width: '100%', resize: 'none', fontFamily: 'var(--font-mono)', fontSize: 12 }}
							placeholder={
								form.network === 'keeta'
									? 'Paste a Keeta public key'
									: form.network === 'base'
										? 'Paste a Base address (0x...)'
										: 'Paste an Ethereum address (0x...)'
							}
							value={form.address}
							onChange={handleInputChange('address')}
							disabled={isSubmitting}
						/>
						{errors.address && <span className="send-field-error">{errors.address}</span>}
					</div>
				</div>
			</form>
			{isNetworkMenuOpen && (
				<div className="send-contacts-menu-backdrop" onClick={() => setIsNetworkMenuOpen(false)}>
					<div
						id="add-contact-network-menu"
						className="send-contacts-menu"
						role="dialog"
						aria-modal="true"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="send-contacts-menu-header">
							<h3 className="send-contacts-menu-title">Select Network</h3>
							<Button
								type="button"
								className="send-contacts-menu-close"
								onClick={() => setIsNetworkMenuOpen(false)}
								aria-label="Close network menu"
								variant="ghost"
							>
								<ArrowLeft size={16} />
							</Button>
						</div>
						<div className="send-contacts-menu-content">
							<ul className="send-contacts-menu-list">
								{NETWORK_OPTIONS.map((option) => (
									<li key={option.value}>
										<Button
											type="button"
											className={`send-contacts-menu-item ${form.network === option.value ? 'send-contacts-menu-item--selected' : ''}`}
											onClick={() => handleNetworkSelect(option.value)}
											variant="surface"
										>
											<div className="send-contacts-menu-avatar" aria-hidden="true">
												<img
													src={getNetworkIconUrl(option.value) ?? NETWORK_ICONS.keeta}
													alt=""
													className="send-contacts-menu-avatar-image"
												/>
											</div>
											<div className="send-contacts-menu-info">
												<span className="send-contacts-menu-name">{option.label}</span>
												{option.subtitle ? (
													<span className="send-contacts-menu-address">{option.subtitle}</span>
												) : null}
											</div>
										</Button>
									</li>
								))}
							</ul>
						</div>
					</div>
				</div>
			)}
		</PopupShellAction>
	);
};

export default AddContact;
