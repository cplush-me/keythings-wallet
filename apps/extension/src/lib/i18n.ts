import { useEffect, useMemo, useState } from 'react';
import { getWalletSettings, type WalletLanguage } from './settings';

const EN_MESSAGES = {
	'messaging.context.delete': 'Delete message',
	'messaging.context.copy': 'Copy text',
	'messaging.context.react': 'React',
	'messaging.context.hide': 'Hide message',
	'messaging.context.unhide': 'Unhide message',
	'messaging.context.quote': 'Quote reply',
	'messaging.context.pin': 'Pin message',
	'messaging.context.unpin': 'Unpin message',
	'messaging.context.clearReaction': 'Clear reaction',
	'messaging.dialog.delete.title': 'Delete message?',
	'messaging.dialog.delete.body': 'This sends a deletion request for this message.',
	'messaging.dialog.delete.confirm': 'Delete',
	'messaging.dialog.delete.cancel': 'Cancel',
	'messaging.dialog.delete.baseTokenMissing': 'Base token is unavailable. Please reconnect your wallet and try again.',
	'messaging.dialog.delete.error': 'Failed to delete message.',
	'messaging.copy.error': 'Failed to copy text.',
	'messaging.hidden.placeholder': 'Message hidden',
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
	'messaging.reaction.label': 'Message reaction'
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
