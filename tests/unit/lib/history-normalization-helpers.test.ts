import { describe, expect, it, vi } from 'vitest';

vi.mock('~/lib/public-key-utils', () => ({
	normalizeAccountPublicKey: (candidate: unknown): string | null => {
		if (typeof candidate === 'object' && candidate !== null && 'sentinel' in candidate) {
			return('normalized-public-key');
		}
		if (typeof candidate === 'object' && candidate !== null && 'objectObject' in candidate) {
			return('[object Object]');
		}
		return(null);
	}
}));

import { resolveAddressLike, serializeForLog, toBigIntMaybe } from '~/features/history/model/history-normalization';

describe('serializeForLog', () => {
	it('handles depth limiting and primitives', () => {
		expect(serializeForLog('x', 4)).toBe('[MaxDepth]');
		expect(serializeForLog(null)).toBeNull();
		expect(serializeForLog(undefined)).toBeUndefined();
		expect(serializeForLog(123)).toBe(123);
		expect(serializeForLog(true)).toBe(true);
		expect(serializeForLog(12n)).toBe('12');
	});

	it('serializes arrays, functions, and objects safely', () => {
		function namedFunction() {
			return('ok');
		}

		const obj: { [key: string]: unknown } = {
			a: 'b',
			num: 1,
			big: 2n,
			fn: namedFunction
		};

		Object.defineProperty(obj, 'throws', {
			enumerable: true,
			get() {
				throw(new Error('nope'));
			}
		});

		obj.toString = () => 'custom-string';

		expect(serializeForLog([1, 2n, obj])).toEqual([
			1,
			'2',
			{
				a: 'b',
				num: 1,
				big: '2',
				fn: '[Function namedFunction]',
				throws: '[Unserializable]',
				toString: '[Function anonymous]',
				__toString: 'custom-string'
			}
		]);
	});
});

describe('toBigIntMaybe', () => {
	it('converts valid values to bigint', () => {
		expect(toBigIntMaybe(5n)).toBe(5n);
		expect(toBigIntMaybe(42)).toBe(42n);
		expect(toBigIntMaybe(' 7 ')).toBe(7n);
	});

	it('rejects invalid values', () => {
		expect(toBigIntMaybe('')).toBeNull();
		expect(toBigIntMaybe('nope')).toBeNull();
		expect(toBigIntMaybe(1.5)).toBeNull();
		expect(toBigIntMaybe(Number.NaN)).toBeNull();
	});
});

describe('resolveAddressLike', () => {
	it('handles depth limiting and simple candidates', () => {
		expect(resolveAddressLike('x', 6)).toBeNull();
		expect(resolveAddressLike('  hello  ')).toBe('hello');
		expect(resolveAddressLike(123n)).toBe('123');
		expect(resolveAddressLike(12.5)).toBe('12.5');
	});

	it('resolves nested sources and getter patterns', () => {
		const candidate = {
			publicKeyString: 'pk',
			keeta_address: 'ka',
			keetaAddress: 'kb',
			address: 'addr',
			Account: 'acc',
			account: 'acc2',
			token: 't',
			identifier: 'id',
			target: 'tg'
		};

		expect(resolveAddressLike(candidate)).toBe('pk');

		const getterCandidate = {
			get() {
				return('via-get');
			}
		};
		expect(resolveAddressLike(getterCandidate)).toBe('via-get');
	});

	it('resolves function candidates and falls back to normalizeAccountPublicKey', () => {
		const fnCandidate = () => ('from-fn');
		expect(resolveAddressLike(fnCandidate)).toBe('from-fn');

		const throwingFn = () => {
			throw(new Error('boom'));
		};
		expect(resolveAddressLike(throwingFn)).toBeNull();

		expect(resolveAddressLike({ sentinel: true })).toBe('normalized-public-key');
		expect(resolveAddressLike({ objectObject: true })).toBeNull();
	});
});
