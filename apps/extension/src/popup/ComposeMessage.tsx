import React, { useState } from 'react';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Button, Input } from '@keythings/extension-ui';
import { AlertCircle } from 'lucide-react';
import { Either, Schema } from 'effect';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { KeetaAddressSchema } from '~/lib/input-validation';
import { normalizeAccountPublicKey } from '~/lib/public-key-utils';

interface ComposeMessageProps {
	onBack: () => void;
	onStartConversation: (address: string) => void;
}

export const ComposeMessage: React.FC<ComposeMessageProps> = ({ onBack, onStartConversation }) => {
	const [recipient, setRecipient] = useState('');
	const [error, setError] = useState('');

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		const raw = recipient.trim();

		if (!raw) {
			setError('Please enter an address');
			return;
		}

		const sanitized = sanitizeAndReportInput(raw, 'compose_recipient', {
			mode: 'address',
			maxLength: 160
		});
		const normalized =
			normalizeAccountPublicKey(sanitized)?.trim().toLowerCase() ??
			sanitized.trim().toLowerCase();
		const parsed = Schema.validateEither(KeetaAddressSchema)(normalized);
		if (Either.isLeft(parsed)) {
			setError(String(parsed.left));
			return;
		}
		onStartConversation(parsed.right);
	};

	return (
		<div className="flex flex-col h-full bg-surface">
			<PopupPageHeader title="New Message">
				<Button variant="ghost" className="text-muted" onClick={onBack}>
					Cancel
				</Button>
			</PopupPageHeader>

			<form onSubmit={handleSubmit} className="p-4 flex flex-col gap-6">
				<div className="space-y-2">
					<label className="text-sm font-medium text-muted">Recipient Address</label>
					<div className="relative">
						<Input
							value={recipient}
							onChange={(e) => {
								setRecipient(e.target.value);
								setError('');
							}}
							placeholder="Paste keeta_ address"
							className="pr-10 font-mono text-sm"
							autoFocus
						/>
						{/* Optional: Add scan/paste icon inside input rights */}
					</div>
					{error && (
						<div className="flex items-center gap-2 text-xs text-danger mt-1">
							<AlertCircle size={14} />
							<span>{error}</span>
						</div>
					)}
					<p className="text-xs text-muted leading-relaxed">
						Enter the keeta_ address of the recipient.
					</p>
				</div>

				<Button
					type="submit"
					variant="primary"
					disabled={!recipient.trim()}
					className="w-full"
					size="lg"
				>
					Start Conversation
				</Button>
			</form>
		</div>
	);
};
