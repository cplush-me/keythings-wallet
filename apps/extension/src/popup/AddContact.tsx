import React, { useCallback, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, Plus, UserRoundPlus } from 'lucide-react';
import { Button, Input, Textarea } from '~/components/shadcn';
import { PopupShellAction } from '~/popup/components/PopupShellAction';
import { PopupPageHeader } from '~/popup/components/PopupPageHeader';
import { PayoutMethodSelector } from './components/PayoutMethodSelector';
import ActionButton from './components/ActionButton';
import * as KeetaNet from '@keetanetwork/keetanet-client';
import { z } from 'zod';
import { addContact, type ContactRecord } from '~/lib/contacts';
import { secureLogger } from '~/lib/secure-logger';
import {
	detectAndReportFormTampering,
	sanitizeAndReportInput,
	sanitizeUserInput
} from '~/lib/ui-security';


type AddContactProps = {
	onComplete: () => void;
	initialAddress?: string | null;
	onBack: () => void;
};

type ContactNetwork = 'keeta' | 'base' | 'ethereum';

const KEETA_NETWORK_ICON_URL = new URL('../../../../icons/keeta-logo.jpg', import.meta.url).href;
const BASE_NETWORK_ICON_URL = new URL('../../../../icons/base-network-logo.png', import.meta.url).href;
const ETHEREUM_NETWORK_ICON_URL = new URL('../../../../icons/ethereum-logo.png', import.meta.url).href;

const getNetworkIconUrl = (network: ContactNetwork): string | undefined => {
	if (network === 'keeta') return KEETA_NETWORK_ICON_URL;
	if (network === 'base') return BASE_NETWORK_ICON_URL;
	if (network === 'ethereum') return ETHEREUM_NETWORK_ICON_URL;
	return undefined;
};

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

const BaseEvmAddressSchema = z
	.string()
	.trim()
	.regex(/^0x[0-9a-fA-F]{40}$/, 'Enter a valid EVM address.');

const KeetaAddressSchema = z
	.string()
	.trim()
	.min(1, 'Address is required.')
	.superRefine((value, ctx) => {
		try {
			KeetaNet.lib.Account.fromPublicKeyString(value);
		} catch {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: 'Enter a valid Keeta public address.'
			});
		}
	});

const ContactFormSchema = z.object({
	name: z.string().trim().min(1, 'Name is required.'),
	network: z.enum(['keeta', 'base', 'ethereum']),
	address: z.string().trim().min(1, 'Address is required.')
});

type ContactFormInput = z.infer<typeof ContactFormSchema>;

const validateContactForm = (state: ContactFormState): ContactFormErrors => {
	const result = ContactFormSchema.safeParse(state as ContactFormInput);
	const newErrors: ContactFormErrors = {};

	if (!result.success) {
		for (const issue of result.error.issues) {
			const field = issue.path[0];
			if (field === 'name' || field === 'network' || field === 'address') {
				if (!newErrors[field]) {
					newErrors[field] = issue.message;
				}
			}
		}
		return newErrors;
	}

	const { network, address } = result.data;

	if (network === 'keeta') {
		const addrResult = KeetaAddressSchema.safeParse(address);
		if (!addrResult.success) {
			newErrors.address = addrResult.error.issues[0]?.message ?? 'Enter a valid Keeta public address.';
		}
	} else {
		const addrResult = BaseEvmAddressSchema.safeParse(address);
		if (!addrResult.success) {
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
	const [form, setForm] = useState<ContactFormState>(defaultFormState(initialAddress));
	const [errors, setErrors] = useState<ContactFormErrors>({});
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isNetworkMenuOpen, setIsNetworkMenuOpen] = useState(false);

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

		try {
			const contact: Omit<ContactRecord, 'id' | 'createdAt'> = {
				name: sanitizedForm.name.trim(),
				address: sanitizedForm.address.trim(),
				network: sanitizedForm.network
			};

			await addContact(contact);
			onComplete();
		} catch (error) {
			secureLogger.error('Failed to add contact:', error);
			setErrors({ form: 'Failed to add contact. Please try again.' });
		} finally {
			setIsSubmitting(false);
		}
	}, [form, onComplete, sanitizeForm, validateForm]);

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
			<div className="add-contact-page">
				<PopupPageHeader
					title="Add contact"
					subtitle="Save a new address to your contacts"
				/>
				<section className="add-contact-section">
					<form
						id="add-contact-form"
						className="add-contact-form"
						onSubmit={handleSubmit}
						noValidate
					>
						{errors.form ? (
							<div className="add-contact-form-error" role="alert">
								{errors.form}
							</div>
						) : null}

						{/* Network */}
						<div className="token-field-section">
							<h3 className="add-contact-label">Network</h3>
							<PayoutMethodSelector
								payoutMethod={{
									id: form.network,
									label: NETWORK_OPTIONS.find((o) => o.value === form.network)?.label ?? 'Unknown',
									iconUrl: getNetworkIconUrl(form.network),
									subtitle: NETWORK_OPTIONS.find((o) => o.value === form.network)?.subtitle
								}}
								onClick={() => setIsNetworkMenuOpen(true)}
							/>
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
				</section>
			</div>
			{isNetworkMenuOpen && (
				<div className="add-contact-network-menu-backdrop" onClick={() => setIsNetworkMenuOpen(false)}>
					<div
						className="add-contact-network-menu"
						role="dialog"
						aria-modal="true"
						onClick={(e) => e.stopPropagation()}
					>
						<div className="add-contact-network-menu-header">
							<h3 className="add-contact-network-menu-title">Select Network</h3>
							<Button
								type="button"
								variant="ghost"
								size="compact"
								className="add-contact-network-menu-close"
								onClick={() => setIsNetworkMenuOpen(false)}
							>
								<ArrowLeft size={20} />
							</Button>
						</div>
						<div className="add-contact-network-menu-content">
							<ul className="add-contact-network-list">
								{NETWORK_OPTIONS.map((option) => (
									<li key={option.value}>
										<button
											type="button"
											className="add-contact-network-item"
											onClick={() => {
												const event = {
													target: { value: option.value }
												} as unknown as React.ChangeEvent<HTMLInputElement>;
												handleInputChange('network')(event);
												setIsNetworkMenuOpen(false);
											}}
										>
											<div className="add-contact-network-item-icon">
												{getNetworkIconUrl(option.value) ? (
													<img src={getNetworkIconUrl(option.value)} alt="" />
												) : (
													<div className="w-full h-full bg-gray-200" />
												)}
											</div>
											<div className="add-contact-network-item-text">
												<span className="add-contact-network-item-title">{option.label}</span>
												{option.subtitle && (
													<span className="add-contact-network-item-subtitle">{option.subtitle}</span>
												)}
											</div>
										</button>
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
