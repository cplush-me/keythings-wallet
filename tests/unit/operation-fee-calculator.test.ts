import { describe, it, expect, vi, beforeEach } from 'vitest';
import { calculateOperationFee, getDefaultOperationFee } from '~/lib/operation-fee-calculator';

import type * as WalletCore from '@keetanetwork/wallet-core';

// Mock dependencies
vi.mock('@keetanetwork/wallet-core', async (importOriginal) => {
	const actual = await importOriginal<typeof WalletCore>();
	return ({
		...actual,
		quoteOperationFee: vi.fn()
	});
});
vi.mock('~/lib/secure-logger', () => ({
	secureLogger: { warn: vi.fn(), error: vi.fn() }
}));
vi.mock('~/lib/circuit-breaker', () => ({
	EnhancedNetworkErrorHandler: {
		executeWithProtection: vi.fn((fn: () => unknown) => fn()) // Pass through
	}
}));
vi.mock('~/lib/token-service', () => ({
	processTokenMetadata: vi.fn().mockResolvedValue({ decimalPlaces: 8, ticker: 'KTA', isBaseToken: true }),
	TokenFieldType: 'decimalPlaces'
}));

import { quoteOperationFee } from '@keetanetwork/wallet-core';
import type { UserClient } from '@keetanetwork/keetanet-client';

describe('Operation Fee Calculator', () => {
	let mockClient: UserClient;

	beforeEach(() => {
		vi.clearAllMocks();
		mockClient = {
			baseToken: { publicKeyString: { toString: () => 'KTA_ADDR' }} as any,
			recover: vi.fn(),
			chain: vi.fn(),
			state: vi.fn().mockResolvedValue({ info: {}})
		} as any;
	});

	it('returns default fee for send/distribute which are handled differently (implementation choice)', async () => {
		// The implementation returns default "0" for send/distribute early
		const result = await calculateOperationFee(
			mockClient,
			'send'
		);
		expect(result.fee).toBe('0');
		expect(quoteOperationFee).not.toHaveBeenCalled();
	});

	it('calculates fee for valid operation', async () => {
		vi.mocked(quoteOperationFee).mockResolvedValue(500n);

		const result = await calculateOperationFee(
			mockClient,
			'mint'
		);

		expect(result.fee).toBe('500');
		expect(result.loading).toBe(false);
		expect(quoteOperationFee).toHaveBeenCalledWith(expect.objectContaining({ operation: 'mint' }));
	});

	it('handles format formatting logic', async () => {
		vi.mocked(quoteOperationFee).mockResolvedValue(100000000n); // 1.0

		const result = await calculateOperationFee(
			mockClient,
			'createToken'
		);

		expect(result.feeKta).toContain('1 KTA'); // Assuming format logic works with 8 decimals
		expect(result.summary).toBeDefined();
	});

	it('returns default fee on error', async () => {
		vi.mocked(quoteOperationFee).mockRejectedValue(new Error('Network fail'));

		const result = await calculateOperationFee(
			mockClient,
			'mint'
		);

		expect(result.fee).toBe('0'); // Default
		expect(result.error).toBeNull(); // Implementation swallows error for UI safety? Or just returns default structure.
		// Code says: returns default fee obj which has error: null
	});
	it('getDefaultOperationFee returns 0', () => {
		expect(getDefaultOperationFee('mint')).toBe('0');
	});
});
