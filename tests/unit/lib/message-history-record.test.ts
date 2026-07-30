import { describe, it, expect } from 'vitest';
import { isMessageHistoryRecord, MESSAGE_TRANSFER_ATOMS } from '~/features/history/model';

/**
 * The messenger publishes each message as a one-atom base token transfer with
 * the payload in the memo. The background uses this detector to keep those
 * out of the Transactions badge — messages raise the Inbox count instead, so
 * a false positive here silently swallows a real transaction notification and
 * a false negative double-counts every chat message.
 */
describe('isMessageHistoryRecord', () => {
	const messageRecord = {
		operationType: 'SEND',
		amount: `0x${MESSAGE_TRANSFER_ATOMS.toString(16)}`,
		external: 'v7m_payload'
	};

	it('recognises an outgoing message transfer', () => {
		expect(isMessageHistoryRecord(messageRecord)).toBe(true);
	});

	it('recognises an incoming message transfer with the memo field', () => {
		expect(isMessageHistoryRecord({ operationType: 'RECEIVE', amount: '1', memo: 'hello' })).toBe(true);
	});

	it('keeps a real one-atom transfer without a memo in Transactions', () => {
		expect(isMessageHistoryRecord({ operationType: 'SEND', amount: '1' })).toBe(false);
		expect(isMessageHistoryRecord({ operationType: 'SEND', amount: '1', memo: '   ' })).toBe(false);
	});

	it('keeps a memo transfer of a real amount in Transactions', () => {
		expect(isMessageHistoryRecord({ operationType: 'SEND', amount: '5000000000', external: 'invoice #42' })).toBe(false);
	});

	it('ignores non-transfer operations even with a memo', () => {
		expect(isMessageHistoryRecord({ operationType: 'CREATE_IDENTIFIER', amount: '1', memo: 'x' })).toBe(false);
	});

	it('treats an unparseable amount as not a message', () => {
		expect(isMessageHistoryRecord({ operationType: 'SEND', amount: 'not-a-number', memo: 'x' })).toBe(false);
	});
});
