import * as KeetaNetNamespace from '@keetanetwork/keetanet-client';
import type * as KeetaNetClientTypes from '@keetanetwork/keetanet-client';

export * from '@keetanetwork/keetanet-client';

export const KeetaNet = KeetaNetNamespace;

type UnknownRecord = {
	[key: string]: unknown;
};

type UnknownKeyRecord = {
	[key: string]: unknown;
	[key: symbol]: unknown;
};

const getUserClientExport = (): unknown => {
	const record = KeetaNetNamespace as unknown as UnknownRecord;
	return(record['UserClient']);
};

export const UserClient = new Proxy(
	{},
	{
		get(_target, prop) {
			const resolved = getUserClientExport();
			if (!resolved || (typeof resolved !== 'function' && typeof resolved !== 'object')) {
				throw(new Error('UserClient export is not available on the KeetaNet client module.'));
			}
			const value = (resolved as unknown as UnknownKeyRecord)[prop];
			if (typeof value === 'function') {
				return((value as (...args: unknown[]) => unknown).bind(resolved));
			}
			return(value);
		}
	}
) as unknown as typeof KeetaNetClientTypes.UserClient;

export type UserClient = KeetaNetClientTypes.UserClient;
