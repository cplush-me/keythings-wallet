import { useEffect, useMemo } from 'react';
import type { UserClient } from '~/lib/platform/keetanet-client';
import type { GenericAccount } from '@keetanetwork/wallet-core';
import { useKeeta } from './keeta-provider';
import { normalizeAccountPublicKey } from './public-key-utils';
import { queryClient } from './query-client';
import { queryKeys } from './query-keys';
import { shallow } from 'zustand/vanilla/shallow';

type UseUserClientOptions = {
	/** When true, require an active client/account to be present. */
	require?: boolean;
};

export interface UseUserClientResult {
	client: UserClient | null;
	account: GenericAccount | null;
	accountAddress: string | null;
	network: 'test' | 'main';
}

export function useUserClient(options: UseUserClientOptions = {}): UseUserClientResult {
	const { client, account, network } = useKeeta(
		state => ({ client: state.client, account: state.account, network: state.network }),
		shallow
	);
	const queryKey = useMemo(() => queryKeys.userSession(), []);

	const value = useMemo<UseUserClientResult>(() => {
		const accountAddress = normalizeAccountPublicKey(account ?? null);
		return({
			client: client ?? null,
			account: account ?? null,
			accountAddress,
			network
		});
	}, [account, client, network]);

	useEffect(() => {
		queryClient.setQueryData(queryKey, value);
	}, [options.require, queryClient, queryKey, value]);

	return(value);
}
