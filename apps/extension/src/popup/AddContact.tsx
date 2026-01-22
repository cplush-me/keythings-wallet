import React, { useCallback, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, Plus } from 'lucide-react';
import { Button, Input, Textarea } from '@keythings/extension-ui';
import { PopupShellAction } from '~/popup/components/PopupShellAction';
import { PopupPageHeader } from '~/popup/components/PopupPageHeader';
import ActionButton from './components/ActionButton';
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
					<div className="add-contact-form-error" role="alert">
						{errors.form}
					</div>
				) : null}

				{/* Network */}
				<div className="add-contact-label">
					<label id="contact-network-label">Network</label>
					<button
						type="button"
						className="add-contact-network-control"
						onClick={() => setIsNetworkMenuOpen(true)}
						disabled={isSubmitting}
						aria-haspopup="dialog"
						aria-expanded={isNetworkMenuOpen}
						aria-controls="add-contact-network-menu"
						aria-labelledby="contact-network-label"
					>
						<div className="add-contact-network-icon" aria-hidden="true">
							{getNetworkIconUrl(form.network) ? (
								<img
									src={getNetworkIconUrl(form.network)}
									alt=""
									className="add-contact-network-icon-image"
								/>
							) : null}
						</div>
						<span className="add-contact-network-select-text">
							<span className="add-contact-network-select-label">{selectedNetworkOption?.label ?? 'Unknown'}</span>
							{selectedNetworkOption?.subtitle ? (
								<span className="add-contact-network-select-subtitle">{selectedNetworkOption.subtitle}</span>
							) : null}
						</span>
						<ChevronDown size={16} className="add-contact-network-select-chevron" aria-hidden="true" />
					</button>
				</div>

				{errors.network ? (
					<span className="add-contact-field-error" role="alert">
						{errors.network}
					</span>
				) : null}

				{/* Name */}
				<div className="add-contact-label">
					<label htmlFor="contact-name">Name</label>
					<Input
						id="contact-name"
						type="text"
						className="add-contact-input"
						placeholder="Keeta Labs"
						value={form.name}
						onChange={handleInputChange('name')}
						disabled={isSubmitting}
					/>
					{errors.name ? (
						<span className="add-contact-field-error" role="alert">
							{errors.name}
						</span>
					) : null}
				</div>

				{/* Address */}
				<div className="add-contact-label">
					<label htmlFor="contact-address">
						{form.network === 'keeta'
							? 'Keeta address'
							: form.network === 'base'
								? 'Base address'
								: 'Ethereum address'}
					</label>
					<Textarea
						id="contact-address"
						className="add-contact-textarea"
						placeholder={
							form.network === 'keeta'
								? 'Paste a Keeta public key'
								: form.network === 'base'
									? 'Paste a Base address (0x...)'
									: 'Paste an Ethereum address (0x...)'
						}
						rows={3}
						value={form.address}
						onChange={handleInputChange('address')}
						disabled={isSubmitting}
					/>
					{errors.address ? (
						<span className="add-contact-field-error" role="alert">
							{errors.address}
						</span>
					) : null}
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
