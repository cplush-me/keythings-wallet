import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import SignMessageRequest from '~/popup/SignMessageRequest';
import type { PendingSignBlockRequest } from '~/types/dapp-requests';

vi.mock('@keythings/extension-ui', () => ({
	Button: ({ children, onClick, disabled, className }: any) => (
		<button onClick={onClick} disabled={disabled} className={className}>{children}</button>
	)
}));

const baseBlockRequest: PendingSignBlockRequest = {
	id: 'req-1',
	origin: 'https://dapp.example',
	pageUrl: 'https://dapp.example/swap',
	createdAt: Date.now(),
	requestType: 'signBlock',
	message: '{"operations":[{"type":"SEND"}]}',
	blockData: { operations: [{ type: 'SEND' }] }
};

const renderRequest = (request: PendingSignBlockRequest) =>
	render(
		<SignMessageRequest
			request={request}
			network="test"
			accountAddress="keeta_aab2piutgqkzfhsbgnbvocge3dm6lgywtmabdpddr3hy2ukpbryq2bmwj6yx64i"
			onDecision={vi.fn()}
			processingDecision={null}
			isProcessing={false}
			queueSize={1}
			queueIndex={0}
		/>
	);

describe('SignMessageRequest — truncated block payloads', () => {
	it('does not warn when the payload is shown in full', () => {
		renderRequest(baseBlockRequest);

		expect(screen.queryByRole('alert')).toBeNull();
		expect(screen.queryByText(/too large to display in full/i)).toBeNull();
	});

	it('warns that the payload is incomplete when it was truncated', () => {
		// Signing bytes the user was never shown is the failure this guards.
		// Previously an ellipsis was appended and a truncated payload looked
		// identical to a complete one.
		renderRequest({ ...baseBlockRequest, truncated: true });

		expect(screen.getByRole('alert')).toBeInTheDocument();
		expect(screen.getByText(/too large to display in full/i)).toBeInTheDocument();
		expect(screen.getByText(/signing content you cannot see/i)).toBeInTheDocument();
	});

	it('names the requesting origin inside the warning so it is attributable', () => {
		renderRequest({ ...baseBlockRequest, truncated: true });

		// Scoped to the alert: the origin also appears in the header, so a global
		// query would pass even if the warning never mentioned who was asking.
		expect(screen.getByRole('alert')).toHaveTextContent('dapp.example');
	});
});
