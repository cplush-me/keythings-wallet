import { useQuery } from '@tanstack/react-query';
import { Schema, Either } from 'effect';
import { MessagesUnreadCountResponseSchema } from '~/features/messaging/model/messaging-runtime';
import { sendRuntimeMessage } from './runtime-messaging';
import { useUserClient } from './use-user-client';
import { normalizeAccountPublicKey } from './public-key-utils';

const INBOX_UNREAD_POLL_MS = 15 * 1000;

const hasRuntimeMessaging = (): boolean =>
	typeof chrome !== 'undefined' && typeof chrome.runtime?.sendMessage === 'function';

/**
 * Total unread messages across conversations, for the Inbox nav badge.
 *
 * The background maintains unreadCount per conversation as messages sync;
 * this only sums it. Message transactions are excluded from the Transactions
 * badge, so without this number new messages would be invisible in the
 * navbar entirely.
 */
export function useInboxUnreadCount(): number {
	const { account, network } = useUserClient();
	const accountAddress = normalizeAccountPublicKey(account);

	const { data } = useQuery({
		queryKey: ['keythings', 'inboxUnread', network ?? 'unknown', accountAddress ?? 'anonymous'],
		queryFn: async (): Promise<number> => {
			const response = await sendRuntimeMessage({ type: 'MESSAGES_UNREAD_COUNT' });
			const parsed = Schema.validateEither(MessagesUnreadCountResponseSchema)(response);
			if (Either.isLeft(parsed) || !parsed.right.ok) {
				return (0);
			}
			return (parsed.right.count);
		},
		enabled: Boolean(accountAddress) && hasRuntimeMessaging(),
		// Same cadence as balances: mark-read happens in the background, and
		// nothing pushes it to the popup.
		refetchInterval: INBOX_UNREAD_POLL_MS,
		refetchIntervalInBackground: false,
		staleTime: 5 * 1000
	});

	return (data ?? 0);
}
