import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
	getResolvers,
	addResolver,
	updateResolver,
	removeResolver
} from '~/lib/resolvers';

// Mock chrome.storage API
const mockStorage = {
	get: vi.fn<(keys: string | string[]) => Promise<{ [key: string]: unknown }>>(),
	set: vi.fn<(items: { [key: string]: unknown }) => Promise<void>>(),	remove: vi.fn<(keys: string | string[]) => Promise<void>>()
};

beforeEach(() => {
	vi.clearAllMocks();

	// Setup chrome.storage mock
	const mockChrome = {
		storage: {
			local: mockStorage
		}
	};

	const castToChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
	if (castToChrome(mockChrome)) {
		vi.stubGlobal('chrome', mockChrome);
	}
});

describe('Resolvers', () => {
	describe('getResolvers', () => {
		it('should return empty array when no resolvers stored', async () => {
			mockStorage.get.mockResolvedValue({});

			const resolvers = await getResolvers();

			expect(resolvers).toEqual([]);
			expect(mockStorage.get).toHaveBeenCalledWith('keeta.resolvers.v1');
		});

		it('should return stored resolvers', async () => {
			const storedResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': storedResolvers
			});

			const resolvers = await getResolvers();

			expect(resolvers).toEqual(storedResolvers);
		});

		it('should filter out invalid resolver records', async () => {
			const storedData = [
				{
					id: 'resolver-1',
					name: 'Valid',
					address: 'valid.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				},
				{
					// Missing required fields
					id: 'resolver-2',
					name: 'Invalid'
				},
				{
					// Empty name
					id: 'resolver-3',
					name: '',
					address: 'invalid.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': storedData
			});

			const resolvers = await getResolvers();

			expect(resolvers).toHaveLength(1);
			expect(resolvers[0].id).toBe('resolver-1');
		});

		it('should normalize tradeable tokens array', async () => {
			const storedResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					tradeableTokens: ['  KTA  ', 'USDC', '', '  ETH  '],
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': storedResolvers
			});

			const resolvers = await getResolvers();

			expect(resolvers).toHaveLength(1);
			expect(resolvers[0].tradeableTokens).toEqual(['KTA', 'USDC', 'ETH']);
		});

		it('should normalize note field', async () => {
			const storedResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					note: '  Test note  ',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': storedResolvers
			});

			const resolvers = await getResolvers();

			expect(resolvers[0].note).toBe('Test note');
		});

		it('should remove empty note field', async () => {
			const storedResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					note: '   ',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': storedResolvers
			});

			const resolvers = await getResolvers();

			expect(resolvers[0].note).toBeUndefined();
		});

		it('should handle storage errors gracefully', async () => {
			mockStorage.get.mockRejectedValue(new Error('Storage error'));

			const resolvers = await getResolvers();

			expect(resolvers).toEqual([]);
		});

		it('should return empty array when chrome.storage is unavailable', async () => {
			vi.stubGlobal('chrome', undefined);

			const resolvers = await getResolvers();

			expect(resolvers).toEqual([]);
		});
	});

	describe('addResolver', () => {
		it('should add a new resolver', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: 'Alpaca',
				address: 'alpaca.keeta'
			});

			expect(resolver.id).toBeDefined();
			expect(resolver.name).toBe('Alpaca');
			expect(resolver.address).toBe('alpaca.keeta');
			expect(resolver.createdAt).toBeDefined();
			expect(resolver.updatedAt).toBeDefined();
			expect(mockStorage.set).toHaveBeenCalled();
		});

		it('should add resolver with tradeable tokens', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: 'Alpaca',
				address: 'alpaca.keeta',
				tradeableTokens: ['KTA', 'USDC']
			});

			expect(resolver.tradeableTokens).toEqual(['KTA', 'USDC']);
		});

		it('should add resolver with note', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: 'Alpaca',
				address: 'alpaca.keeta',
				note: 'Test note'
			});

			expect(resolver.note).toBe('Test note');
		});

		it('should normalize tradeable tokens on add', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: 'Alpaca',
				address: 'alpaca.keeta',
				tradeableTokens: ['  KTA  ', '', '  USDC  ']
			});

			expect(resolver.tradeableTokens).toEqual(['KTA', 'USDC']);
		});

		it('should trim name and address', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: '  Alpaca  ',
				address: '  alpaca.keeta  '
			});

			expect(resolver.name).toBe('Alpaca');
			expect(resolver.address).toBe('alpaca.keeta');
		});

		it('should remove empty note on add', async () => {
			mockStorage.get.mockResolvedValue({});
			mockStorage.set.mockResolvedValue(undefined);

			const resolver = await addResolver({
				name: 'Alpaca',
				address: 'alpaca.keeta',
				note: '   '
			});

			expect(resolver.note).toBeUndefined();
		});

		it('should append to existing resolvers', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Existing',
					address: 'existing.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			await addResolver({
				name: 'New',
				address: 'new.keeta'
			});

			const savedData = mockStorage.set.mock.calls[0][0];
			const resolvers = savedData['keeta.resolvers.v1'];
			if (Array.isArray(resolvers)) {
				expect(resolvers).toHaveLength(2);
			}
		});
	});

	describe('updateResolver', () => {
		it('should update resolver name', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Old Name',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				name: 'New Name'
			});

			expect(updated).not.toBeNull();
			if (updated) {
				expect(updated.name).toBe('New Name');
				expect(updated.updatedAt).toBeDefined();
			}
		});

		it('should update resolver address', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'old.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				address: 'new.keeta'
			});

			if (updated) {
				expect(updated.address).toBe('new.keeta');
			}
		});

		it('should update tradeable tokens', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					tradeableTokens: ['KTA'],
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				tradeableTokens: ['KTA', 'USDC', 'ETH']
			});

			if (updated) {
				expect(updated.tradeableTokens).toEqual(['KTA', 'USDC', 'ETH']);
			}
		});

		it('should update note', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				note: 'Updated note'
			});

			if (updated) {
				expect(updated.note).toBe('Updated note');
			}
		});

		it('should remove note when set to empty string', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					note: 'Old note',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				note: '   '
			});

			if (updated) {
				expect(updated.note).toBeUndefined();
			}
		});

		it('should return null for non-existent resolver', async () => {
			mockStorage.get.mockResolvedValue({});

			const updated = await updateResolver('non-existent', {
				name: 'New Name'
			});

			expect(updated).toBeNull();
		});

		it('should normalize tradeable tokens on update', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				tradeableTokens: ['  KTA  ', '', '  USDC  ']
			});

			if (updated) {
				expect(updated.tradeableTokens).toEqual(['KTA', 'USDC']);
			}
		});

		it('should preserve unchanged fields', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					note: 'Original note',
					tradeableTokens: ['KTA'],
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const updated = await updateResolver('resolver-1', {
				name: 'New Name'
			});

			if (updated) {
				expect(updated.address).toBe('alpaca.keeta');
				expect(updated.note).toBe('Original note');
				expect(updated.tradeableTokens).toEqual(['KTA']);
			}
		});
	});

	describe('removeResolver', () => {
		it('should remove existing resolver', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				},
				{
					id: 'resolver-2',
					name: 'Murphy',
					address: 'murphy.keeta',
					createdAt: '2024-01-02T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});
			mockStorage.set.mockResolvedValue(undefined);

			const result = await removeResolver('resolver-1');

			expect(result).toBe(true);

			const firstCall = mockStorage.set.mock.calls[0];
			if (firstCall) {
				const firstArg: unknown = firstCall[0];
				const hasResolvers = (v: unknown): v is { 'keeta.resolvers.v1': unknown[] } => {
					if (typeof v !== 'object' || v === null) { return (false); }
					const list: unknown = Reflect.get(v, 'keeta.resolvers.v1');
					return (Array.isArray(list));
				};

				if (hasResolvers(firstArg)) {
					const resolvers = firstArg['keeta.resolvers.v1'];
					expect(resolvers).toHaveLength(1);
					const isId = (v: unknown): v is { id: string } => typeof v === 'object' && v !== null && 'id' in v;
					const first = resolvers[0];
					if (isId(first)) {
						expect(first.id).toBe('resolver-2');
					}
				}
			}
		});

		it('should return false when resolver not found', async () => {
			const existingResolvers = [
				{
					id: 'resolver-1',
					name: 'Alpaca',
					address: 'alpaca.keeta',
					createdAt: '2024-01-01T00:00:00.000Z'
				}
			];

			mockStorage.get.mockResolvedValue({
				'keeta.resolvers.v1': existingResolvers
			});

			const result = await removeResolver('non-existent');

			expect(result).toBe(false);
			expect(mockStorage.set).not.toHaveBeenCalled();
		});

		it('should handle empty resolver list', async () => {
			mockStorage.get.mockResolvedValue({});

			const result = await removeResolver('resolver-1');

			expect(result).toBe(false);
		});
	});
});
