import { describe, it, expect, vi, beforeEach } from 'vitest';

type SeedFromPassphrase = (mnemonic: string, options: { asString: true }) => Promise<string>;

const isRecord = (value: unknown): value is { [key: string]: unknown } =>
	typeof value === 'object' && value !== null;

const seedFromPassphrase = vi.hoisted(() => vi.fn<SeedFromPassphrase>());

vi.mock('@keetanetwork/keetanet-client', async (importOriginal) => {
	const actual = await importOriginal();
	if (!isRecord(actual)) {
		throw(new Error('Expected @keetanetwork/keetanet-client module to be an object'));
	}

	const actualDefault = Reflect.get(actual, 'default');
	if (!isRecord(actualDefault)) {
		throw(new Error('Expected @keetanetwork/keetanet-client default export to be an object'));
	}

	const actualLib = Reflect.get(actualDefault, 'lib');
	if (!isRecord(actualLib)) {
		throw(new Error('Expected @keetanetwork/keetanet-client default.lib to be an object'));
	}

	const actualAccount = Reflect.get(actualLib, 'Account');
	if (!actualAccount || (typeof actualAccount !== 'object' && typeof actualAccount !== 'function')) {
		throw(new Error('Expected @keetanetwork/keetanet-client default.lib.Account to be an object or function'));
	}

	const patchedAccount = (() => {
		if (isRecord(actualAccount)) {
			return({
				...actualAccount,
				seedFromPassphrase
			});
		}
		Reflect.set(actualAccount, 'seedFromPassphrase', seedFromPassphrase);
		return(actualAccount);
	})();

	const patchedDefault = {
		...actualDefault,
		lib: {
			...actualLib,
			Account: patchedAccount
		}
	};

	return({
		...actual,
		default: patchedDefault
	});
});

describe('parseSecretInput', () => {
	beforeEach(() => {
		seedFromPassphrase.mockReset();
	});

	it('throws EMPTY for empty input', async () => {
		const { parseSecretInput } = await import('~/lib/secret-parsing');
		await expect(parseSecretInput('   ')).rejects.toThrow('EMPTY');
	});

	it('parses hex seed input and normalizes to uppercase hex', async () => {
		const { parseSecretInput } = await import('~/lib/secret-parsing');

		const result = await parseSecretInput('0x0a 0b');
		expect(Array.from(result.bytes)).toEqual([10, 11]);
		expect(result.seedHex).toBe('0A0B');
		expect(result.mnemonic).toBeUndefined();
	});

	it('parses a valid mnemonic and uses Keeta seedFromPassphrase', async () => {
		seedFromPassphrase.mockResolvedValue('0a'.repeat(32));
		const { parseSecretInput } = await import('~/lib/secret-parsing');

		const input = '  Abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about  ';
		const result = await parseSecretInput(input);

		expect(seedFromPassphrase).toHaveBeenCalledTimes(1);
		expect(result.mnemonic).toBe('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about');
		expect(result.seedHex).toBe('0A'.repeat(32));
		expect(result.bytes).toHaveLength(32);
	});

	it('throws INVALID_MNEMONIC for invalid mnemonic inputs', async () => {
		const { parseSecretInput } = await import('~/lib/secret-parsing');

		const invalid = 'word word word word word word word word word word word word';
		await expect(parseSecretInput(invalid)).rejects.toThrow('INVALID_MNEMONIC');
	});

	it('throws INVALID_MNEMONIC when Keeta seedFromPassphrase rejects', async () => {
		seedFromPassphrase.mockRejectedValue(new Error('Rejected'));
		const { parseSecretInput } = await import('~/lib/secret-parsing');

		const input = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
		await expect(parseSecretInput(input)).rejects.toThrow('INVALID_MNEMONIC');
	});
});
