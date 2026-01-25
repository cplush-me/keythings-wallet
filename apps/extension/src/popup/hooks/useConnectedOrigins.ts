import { useState, useCallback, useRef, useEffect } from 'react';
import { useMountedRef } from '~/lib/use-mounted-ref';
import { RuntimeMessagingUnavailableError, sendRuntimeMessage } from '~/lib/runtime-messaging';
import type { ConnectedDappInfo } from '~/types/connected-dapp';
import { secureLogger } from '~/lib/secure-logger';

type ConnectedOriginsResponse =
    | { type: 'keeta:connected-origins'; origins: ConnectedDappInfo[] }
    | { type: 'keeta:error'; error: { message?: string }}
    | undefined;

type DisconnectOriginResponse =
    | { type: 'keeta:origin-disconnected'; origin: string }
    | { type: 'keeta:error'; error: { message?: string }}
    | undefined;

export function useConnectedOrigins() {
	const [loading, setLoading] = useState(true);
	const [dapps, setDapps] = useState<ConnectedDappInfo[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [disconnectingOrigin, setDisconnectingOrigin] = useState<string | null>(null);
	const mountedRef = useMountedRef();
	const requestSequenceRef = useRef(0);

	const loadConnectedDapps = useCallback(async () => {
		const requestId = requestSequenceRef.current + 1;
		requestSequenceRef.current = requestId;

		const applyIfActive = (action: () => void) => {
			if (mountedRef.current && requestSequenceRef.current === requestId) {
				action();
			}
		};

		if (!mountedRef.current) {
			return;
		}

		setLoading(true);
		setError(null);

		try {
			const response = await sendRuntimeMessage<ConnectedOriginsResponse>({
				type: 'keeta:listConnectedOrigins'
			});

			if (response?.type === 'keeta:connected-origins') {
				applyIfActive(() => {
					setDapps(response.origins);
				});
			} else if (response?.type === 'keeta:error') {
				applyIfActive(() => {
					setError(response.error?.message ?? 'Unable to load connected dapps.');
					setDapps([]);
				});
			} else {
				applyIfActive(() => {
					setDapps([]);
				});
			}
		} catch (err) {
			if (err instanceof RuntimeMessagingUnavailableError) {
				applyIfActive(() => {
					setDapps([]);
					setError('Extension runtime is unavailable.');
				});
				return;
			}
			secureLogger.warn('Failed to load connected dapps', err);
			applyIfActive(() => {
				setError('Unable to load connected dapps.');
				setDapps([]);
			});
		} finally {
			applyIfActive(() => {
				setLoading(false);
			});
		}
	}, [mountedRef]);

	useEffect(() => {
		void loadConnectedDapps();
	}, [loadConnectedDapps]);

	const disconnect = useCallback(
		async (origin: string) => {
			if (!origin || disconnectingOrigin) {
				return;
			}

			if (mountedRef.current) {
				setDisconnectingOrigin(origin);
				setError(null);
			}

			try {
				const response = await sendRuntimeMessage<DisconnectOriginResponse>({
					type: 'keeta:disconnectOrigin',
					origin
				});

				if (response?.type === 'keeta:error') {
					if (mountedRef.current) {
						setError(response.error?.message ?? 'Failed to disconnect dapp.');
					}
				}

				await loadConnectedDapps();
			} catch (err) {
				if (err instanceof RuntimeMessagingUnavailableError) {
					if (mountedRef.current) {
						setError('Extension runtime is unavailable.');
					}
					return;
				}
				secureLogger.warn('Failed to disconnect origin', err);
				if (mountedRef.current) {
					setError('Failed to disconnect dapp.');
				}
			} finally {
				if (mountedRef.current) {
					setDisconnectingOrigin((current) => (current === origin ? null : current));
				}
			}
		},
		[disconnectingOrigin, loadConnectedDapps, mountedRef]
	);

	return ({
		dapps,
		loading,
		error,
		disconnectingOrigin,
		refresh: loadConnectedDapps,
		disconnect
	});
}
