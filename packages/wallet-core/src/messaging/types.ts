/**
 * Messaging types for on-chain encrypted communication
 */

/**
 * The payload stored in the message external/memo field.
 * Default encoding is base64-encoded JSON; compact DM payloads may be stored as
 * `${COMPACT_DM_PREFIX}${ct}` to stay within external size limits.
 */
export const COMPACT_DM_PREFIX = 'v2d';

export interface OnChainMessagePayload {
	/** Schema version (always 2 for now) */
	v: 2;

	/** Message type: 'dm' (Direct Message), 'pub' (Public), or 'del' (Delete) */
	t: 'dm' | 'pub' | 'del';

	/** Ciphertext of the message content (Base64 encoded) */
	ct?: string;

	/** Plaintext content for public messages */
	content?: string;

	/** Timestamp of message creation */
	ts?: number;

	/** Optional: Transaction hash of the message being replied to */
	re?: string;

	/** Reference Hash (Required for 'del') */
	ref?: string;
}

/**
 * Represents a decrypted message ready for UI display
 */
export interface DecryptedMessage {
	/** Unique ID (Transaction Hash) */
	id: string;

	/** Sender's public address */
	from: string;

	/** Recipient's public address */
	to: string;

	/** Decrypted text content */
	content: string;

	/** Message timestamp */
	timestamp: number;

	/** ID of the message this is replying to */
	replyTo?: string;

	/** Whether this message was sent by the current user */
	isOwn: boolean;

	/** Delivery status (for UI) */
	status: 'sending' | 'sent' | 'delivered';
}

/**
 * Summary of a conversation thread
 */
export interface ConversationSummary {
	/** Other participant's address */
	participantAddress: string;

	/** Other participant's name (if known/contact) */
	participantName?: string;

	/** Preview of last message */
	lastMessage: string;

	/** Timestamp of last message */
	lastTimestamp: number;

	/** Number of unread messages */
	unreadCount: number;
}
