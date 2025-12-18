import React, { useState } from 'react';
import { PopupPageHeader } from './components/PopupPageHeader';
import { Button, Input } from '@keythings/extension-ui';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import { sanitizeAndReportInput } from '~/lib/ui-security';
import { validateKeetaAddress } from '~/lib/input-validation';

// Local Base32 Decoder (RFC 4648)
const ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';
const DECODE_MAP: Record<string, number> = {};
for (let i = 0; i < ALPHABET.length; i++) DECODE_MAP[ALPHABET[i]] = i;

function decodeBase32ToHex(input: string): string {
	let bits = 0;
	let value = 0;
	let output = '';

	for (let i = 0; i < input.length; i++) {
		const char = input[i].toLowerCase();
		if (DECODE_MAP[char] === undefined) throw new Error('Invalid Base32 character');
		value = (value << 5) | DECODE_MAP[char];
		bits += 5;

		while (bits >= 8) {
			const byte = (value >>> (bits - 8)) & 0xFF;
			output += byte.toString(16).padStart(2, '0');
			bits -= 8;
		}
	}
	return output;
}

interface ComposeMessageProps {
	onBack: () => void;
	onStartConversation: (address: string) => void;
}

export const ComposeMessage: React.FC<ComposeMessageProps> = ({ onBack, onStartConversation }) => {
	const [recipient, setRecipient] = useState('');
	const [error, setError] = useState('');

	const handleSubmit = (e: React.FormEvent) => {
		e.preventDefault();
		const addr = recipient.trim();

		if (!addr) {
			setError('Please enter an address');
			return;
		}

		// Sanitize before proceeding
		sanitizeAndReportInput(addr, 'compose_recipient');
		onStartConversation(addr);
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
							placeholder="Paste 64-character public key"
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
						Enter the 64-character hex public key of the recipient.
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
