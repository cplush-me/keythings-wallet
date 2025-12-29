import * as KeetaNetNamespace from '@keetanetwork/keetanet-client';
import type * as KeetaNetClientTypes from '@keetanetwork/keetanet-client';

export * from '@keetanetwork/keetanet-client';

export const KeetaNet = KeetaNetNamespace;

const getUserClientExport = (): unknown => {
	return (Reflect.get(KeetaNetNamespace, 'UserClient'));
};

const UserClientProxy = new Proxy(
	{},
	{
		get(_target, prop) {
			const resolved = getUserClientExport();
			if (!resolved || (typeof resolved !== 'function' && typeof resolved !== 'object')) {
				throw (new Error('UserClient export is not available on the KeetaNet client module.'));
			}

			const value: unknown = Reflect.get(resolved, prop);
			if (typeof value === 'function') {
				const isCallable = (v: unknown): v is (...args: unknown[]) => unknown =>
					typeof v === 'function';
				if (isCallable(value)) {
					return (value.bind(resolved));
				}
			}
			return (value);
		}
	}
);

const isUserClient = (v: unknown): v is typeof KeetaNetClientTypes.UserClient => true;

if (!isUserClient(UserClientProxy)) {
	throw (new Error('UserClient proxy implementation failed type check.'));
}

export const UserClient = UserClientProxy;

export type UserClient = KeetaNetClientTypes.UserClient;
