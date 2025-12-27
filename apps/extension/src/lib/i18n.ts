import { useEffect, useMemo, useState } from 'react';
import { getWalletSettings, type WalletLanguage } from './settings';

const EN_MESSAGES = {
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
	'messaging.dateSeparator.today': 'Today',
	'messaging.dateSeparator.yesterday': 'Yesterday',
	'messaging.copy.success': 'Copied to clipboard',
	'history.filter.title': 'History filters',
	'history.filter.hideMessageTransactions': 'Hide message transactions',
	'history.filter.hidden.title': 'Messages hidden',
	'history.filter.hidden.subtitle': 'Sent/received 0.000000001 KTA memos are hidden.',
	'history.filter.hidden.countLabel': 'message transfers',
	'history.filter.hidden.badge': 'Filtered',
	'history.filter.hidden.action': 'Open inbox'
} as const;

type I18nMessages = typeof EN_MESSAGES;
export type I18nKey = keyof I18nMessages;

const MESSAGES: { [key in WalletLanguage]: I18nMessages } = {
	en: EN_MESSAGES,
	es: EN_MESSAGES,
	fr: EN_MESSAGES,
	de: EN_MESSAGES
};

const resolveMessages = (language: WalletLanguage): I18nMessages =>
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
