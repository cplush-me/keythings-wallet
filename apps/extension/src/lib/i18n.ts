import { useEffect, useMemo, useState } from 'react';
import { getWalletSettings, type WalletLanguage } from './settings';

// Define the message keys explicitly
type I18nMessagesBase = {
	readonly 'messaging.context.delete': string;
	readonly 'messaging.context.copy': string;
	readonly 'messaging.context.react': string;
	readonly 'messaging.context.hide': string;
	readonly 'messaging.context.unhide': string;
	readonly 'messaging.context.quote': string;
	readonly 'messaging.context.pin': string;
	readonly 'messaging.context.unpin': string;
	readonly 'messaging.context.clearReaction': string;
	readonly 'messaging.dialog.delete.title': string;
	readonly 'messaging.dialog.delete.body': string;
	readonly 'messaging.dialog.delete.confirm': string;
	readonly 'messaging.dialog.delete.cancel': string;
	readonly 'messaging.dialog.delete.error': string;
	readonly 'messaging.copy.error': string;
	readonly 'messaging.hidden.placeholder': string;
	readonly 'messaging.integrity.failed': string;
	readonly 'messaging.replying.label': string;
	readonly 'messaging.replying.hidden': string;
	readonly 'messaging.replying.unavailable': string;
	readonly 'messaging.replying.clear': string;
	readonly 'messaging.pinned.label': string;
	readonly 'messaging.pinned.unpin': string;
	readonly 'messaging.emoji.thumbsUp': string;
	readonly 'messaging.emoji.heart': string;
	readonly 'messaging.emoji.laugh': string;
	readonly 'messaging.emoji.party': string;
	readonly 'messaging.reaction.label': string;
	readonly 'messaging.empty.title': string;
	readonly 'messaging.empty.description': string;
	readonly 'messaging.preview.encrypted': string;
	readonly 'messaging.preview.empty': string;
	readonly 'messaging.status.sending': string;
	readonly 'messaging.status.sent': string;
	readonly 'messaging.status.delivered': string;
	readonly 'messaging.status.failed': string;
	readonly 'messaging.retry': string;
	readonly 'messaging.encrypted': string;
	readonly 'messaging.plaintext': string;
	readonly 'messaging.encryption.missingKey': string;
	readonly 'messaging.encryption.invalidKey': string;
	readonly 'messaging.composer.walletLocked': string;
	readonly 'messaging.composer.invalidRecipient': string;
	readonly 'messaging.composer.tooLong': string;
	readonly 'messaging.autosend.label': string;
	readonly 'messaging.autosend.tooltip': string;
	readonly 'messaging.confirm.title': string;
	readonly 'messaging.confirm.body': string;
	readonly 'messaging.confirm.send': string;
	readonly 'messaging.confirm.cancel': string;
	readonly 'messaging.confirm.passwordLabel': string;
	readonly 'messaging.confirm.passwordRequired': string;
	readonly 'messaging.confirm.passwordInvalid': string;
	readonly 'messaging.content.unreadable': string;
	readonly 'messaging.setup.title': string;
	readonly 'messaging.setup.body': string;
	readonly 'messaging.setup.action': string;
	readonly 'messaging.setup.how.title': string;
	readonly 'messaging.setup.how.transfer': string;
	readonly 'messaging.setup.how.giftwrap': string;
	readonly 'messaging.setup.how.e2e': string;
	readonly 'messaging.dateSeparator.today': string;
	readonly 'messaging.dateSeparator.yesterday': string;
	readonly 'messaging.copy.success': string;
};

export type I18nKey = keyof I18nMessagesBase;

const EN_MESSAGES: I18nMessagesBase = {
	'messaging.context.delete': 'Delete for me',
	'messaging.context.copy': 'Copy text',
	'messaging.context.react': 'React',
	'messaging.context.hide': 'Hide message',
	'messaging.context.unhide': 'Unhide message',
	'messaging.context.quote': 'Quote reply',
	'messaging.context.pin': 'Pin message',
	'messaging.context.unpin': 'Unpin message',
	'messaging.context.clearReaction': 'Clear reaction',
	'messaging.dialog.delete.title': 'Delete for me?',
	'messaging.dialog.delete.body': 'This hides the message for you. The original stays on-chain.',
	'messaging.dialog.delete.confirm': 'Delete for me',
	'messaging.dialog.delete.cancel': 'Cancel',
	'messaging.dialog.delete.error': 'Failed to hide message.',
	'messaging.copy.error': 'Failed to copy text.',
	'messaging.hidden.placeholder': 'Message hidden',
	'messaging.integrity.failed': 'Integrity check failed',
	'messaging.replying.label': 'Replying to',
	'messaging.replying.hidden': 'Hidden message',
	'messaging.replying.unavailable': 'Original message unavailable',
	'messaging.replying.clear': 'Clear reply',
	'messaging.pinned.label': 'Pinned message',
	'messaging.pinned.unpin': 'Unpin',
	'messaging.emoji.thumbsUp': 'Thumbs up',
	'messaging.emoji.heart': 'Heart',
	'messaging.emoji.laugh': 'Laugh',
	'messaging.emoji.party': 'Celebrate',
	'messaging.reaction.label': 'Message reaction',
	'messaging.empty.title': 'Start a conversation',
	'messaging.empty.description': 'Send a message to begin chatting',
	'messaging.preview.encrypted': 'Encrypted message',
	'messaging.preview.empty': 'No messages yet',
	'messaging.status.sending': 'Sending...',
	'messaging.status.sent': 'Sent',
	'messaging.status.delivered': 'Delivered',
	'messaging.status.failed': 'Failed to send',
	'messaging.retry': 'Retry',
	'messaging.encrypted': 'Encrypted',
	'messaging.plaintext': 'Plaintext',
	'messaging.encryption.missingKey': 'Recipient does not support encrypted messaging',
	'messaging.encryption.invalidKey': 'Recipient encryption key is invalid',
	'messaging.composer.walletLocked': 'Wallet is locked. Unlock it to send messages.',
	'messaging.composer.invalidRecipient': 'This recipient address is not valid.',
	'messaging.composer.tooLong': 'Message is too long to send.',
	'messaging.autosend.label': 'Auto-send',
	'messaging.autosend.tooltip': 'Chat is auto-send: messages publish immediately. Turn this off to confirm each message before it is sent.',
	'messaging.confirm.title': 'Send this message?',
	'messaging.confirm.body': 'Each message is an on-chain transaction and pays a network fee.',
	'messaging.confirm.send': 'Send',
	'messaging.confirm.cancel': 'Cancel',
	'messaging.confirm.passwordLabel': 'Wallet password',
	'messaging.confirm.passwordRequired': 'Password is required.',
	'messaging.confirm.passwordInvalid': 'Unable to unlock wallet. Try again.',
	'messaging.content.unreadable': 'No longer readable on this device',
	'messaging.setup.title': 'Set up encrypted messaging',
	'messaging.setup.body': 'Publish an encryption key on your profile so others can message you. Until then, nobody can reach you here.',
	'messaging.setup.action': 'Set up my profile',
	'messaging.setup.how.title': 'How it works',
	'messaging.setup.how.transfer': 'Each message is a real transfer of 1 atom — 0.000000001 KTA — to the other party.',
	'messaging.setup.how.giftwrap': 'Your words ride along gift-wrapped: sealed to the recipient’s key before they leave your device.',
	'messaging.setup.how.e2e': 'Only their key opens it. Not us, not the network — fully end-to-end encrypted.',
	'messaging.dateSeparator.today': 'Today',
	'messaging.dateSeparator.yesterday': 'Yesterday',
	'messaging.copy.success': 'Copied to clipboard'
};

const MESSAGES: { [key in WalletLanguage]: I18nMessagesBase } = {
	en: EN_MESSAGES,
	es: EN_MESSAGES,
	fr: EN_MESSAGES,
	de: EN_MESSAGES
};

const resolveMessages = (language: WalletLanguage): I18nMessagesBase =>
	MESSAGES[language] ?? EN_MESSAGES;

export const useI18n = (): {
	t: (key: I18nKey) => string;
	language: WalletLanguage;
} => {
	const [language, setLanguage] = useState<WalletLanguage>('en');

	useEffect(() => {
		let active = true;
		getWalletSettings()
			.then((settings) => {
				if (active) {
					setLanguage(settings.language);
				}
			})
			.catch(() => {
				if (active) {
					setLanguage('en');
				}
			});
		return (() => {
			active = false;
		});
	}, []);

	const t = useMemo(() => {
		const messages = resolveMessages(language);
		return ((key: I18nKey) => messages[key] ?? EN_MESSAGES[key] ?? key);
	}, [language]);

	return ({ t, language });
};
