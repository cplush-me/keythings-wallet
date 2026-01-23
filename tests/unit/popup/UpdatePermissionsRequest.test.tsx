import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import UpdatePermissionsRequest from '~/popup/UpdatePermissionsRequest'
import type { PendingUpdatePermissionsRequest } from '~/types/dapp-requests'

describe('UpdatePermissionsRequest', () => {
	const mockRequest: PendingUpdatePermissionsRequest = {
		id: 'test-req-1',
		origin: 'https://app.example.com',
		pageUrl: 'https://app.example.com/dashboard',
		createdAt: Date.now(),
		requestType: 'updatePermissions',
		account: 'keeta_signer_account',
		permissions: ['ADMIN', 'MULTISIG_SIGNER', 'STORAGE_OWNER']
	}

	const mockAccountAddress = 'keeta_user_account'
	const mockOnDecision = vi.fn()

	beforeEach(() => {
		vi.clearAllMocks()
	})

	it('renders with correct title', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Update permissions request')).toBeInTheDocument()
		expect(screen.getByText('Review permissions update')).toBeInTheDocument()
	})

	it('displays origin information correctly', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('app.example.com')).toBeInTheDocument()
		expect(screen.getByText('/dashboard')).toBeInTheDocument()
	})

	it('displays account address correctly', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		// Address is truncated to "keeta_…ount" (keeta_user_account -> keeta_…ount)
		const elements = screen.getAllByText(/keeta_…ount/)
		expect(elements.length).toBeGreaterThanOrEqual(1)
	})

	it('displays target account when provided', () => {
		const requestWithTarget = {
			...mockRequest,
			target: 'keeta_target_account'
		}

		render(
			<UpdatePermissionsRequest
				request={requestWithTarget}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Target')).toBeInTheDocument()
		// Should have 3 addresses displayed (wallet, account, target) - all truncated
		const elements = screen.getAllByText(/keeta_…ount/)
		expect(elements.length).toBe(3)
	})

	it('does not display target when not provided', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.queryByText('Target')).not.toBeInTheDocument()
	})

	it('displays permissions correctly', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('New permissions')).toBeInTheDocument()
		expect(screen.getByLabelText('Permission admin')).toBeInTheDocument()
		expect(screen.getByLabelText('Permission multisig signer')).toBeInTheDocument()
		expect(screen.getByLabelText('Permission owner')).toBeInTheDocument()
	})

	it('handles empty permissions correctly', () => {
		const requestWithEmptyPermissions = {
			...mockRequest,
			permissions: []
		}

		render(
			<UpdatePermissionsRequest
				request={requestWithEmptyPermissions}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('No permissions')).toBeInTheDocument()
	})

	it('normalises storage permissions correctly', () => {
		const requestWithStoragePermissions = {
			...mockRequest,
			permissions: ['STORAGE_ADMIN', 'STORAGE_READ', 'STORAGE_WRITE']
		}

		render(
			<UpdatePermissionsRequest
				request={requestWithStoragePermissions}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByLabelText('Permission admin')).toBeInTheDocument()
		expect(screen.getByLabelText('Permission read')).toBeInTheDocument()
		expect(screen.getByLabelText('Permission write')).toBeInTheDocument()
	})

	it('calls onDecision with reject when reject button clicked', async () => {
		const user = userEvent.setup()

		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		const rejectButton = screen.getByTestId('update-permissions-request-reject')
		await user.click(rejectButton)

		expect(mockOnDecision).toHaveBeenCalledWith('reject')
	})

	it('calls onDecision with approve when approve button clicked', async () => {
		const user = userEvent.setup()

		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		const approveButton = screen.getByTestId('update-permissions-request-approve')
		await user.click(approveButton)

		expect(mockOnDecision).toHaveBeenCalledWith('approve')
	})

	it('shows loading state on reject button when rejecting', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision="reject"
				isProcessing={true}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Rejecting…')).toBeInTheDocument()
	})

	it('shows loading state on approve button when approving', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision="approve"
				isProcessing={true}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Approving…')).toBeInTheDocument()
	})

	it('displays error message when provided', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage="Permission update failed"
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Permission update failed')).toBeInTheDocument()
	})

	it('shows queue position when multiple requests', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={3}
				queueIndex={1}
			/>
		)

		expect(screen.getByText('Request 2 of 3')).toBeInTheDocument()
	})

	it('does not show queue position when single request', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.queryByText(/Request \d+ of/)).not.toBeInTheDocument()
	})

	it('shows security warning message', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Only approve if you trust this dApp.')).toBeInTheDocument()
	})

	it('handles pageUrl without path', () => {
		const requestWithoutPath = {
			...mockRequest,
			pageUrl: null
		}

		render(
			<UpdatePermissionsRequest
				request={requestWithoutPath}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('app.example.com')).toBeInTheDocument()
	})

	it('handles invalid origin URL', () => {
		const requestWithInvalidOrigin = {
			...mockRequest,
			origin: 'not-a-valid-url'
		}

		render(
			<UpdatePermissionsRequest
				request={requestWithInvalidOrigin}
				accountAddress={mockAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('not-a-valid-url')).toBeInTheDocument()
	})

	it('truncates long account addresses', () => {
		const longAccountAddress = 'keeta_' + 'a'.repeat(100)

		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={longAccountAddress}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		// Should show truncated version (first 6 chars + … + last 4 chars)
		const elements = screen.getAllByText(/keeta_…/)
		expect(elements.length).toBeGreaterThanOrEqual(1)
	})

	it('shows "Not connected" when no account address', () => {
		render(
			<UpdatePermissionsRequest
				request={mockRequest}
				accountAddress={null}
				onDecision={mockOnDecision}
				processingDecision={null}
				isProcessing={false}
				errorMessage={null}
				queueSize={1}
				queueIndex={0}
			/>
		)

		expect(screen.getByText('Not connected')).toBeInTheDocument()
	})
})
