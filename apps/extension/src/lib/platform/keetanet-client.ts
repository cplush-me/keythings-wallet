import * as KeetaNetNamespace from '@keetanetwork/keetanet-client';
import type * as KeetaNetClientTypes from '@keetanetwork/keetanet-client';

export * from '@keetanetwork/keetanet-client';

export const KeetaNet = KeetaNetNamespace;

const getUserClientExport = (): unknown => {
	return (Reflect.get(KeetaNetNamespace, 'UserClient'));
};

// The type parameter on Proxy carries the surface type through, so no
// assertion is needed. The lazy Reflect.get in the handler works around a
// module-initialisation cycle in the SDK's browser build.
const UserClientProxy = new Proxy<typeof KeetaNetClientTypes.UserClient>(
	// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Proxy needs a target; every property is served by the handler
	{} as typeof KeetaNetClientTypes.UserClient,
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

export const UserClient = UserClientProxy;

export type UserClient = KeetaNetClientTypes.UserClient;
