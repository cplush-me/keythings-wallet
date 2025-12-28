import { QueryClient } from '@tanstack/react-query';

export const createQueryClient = (): QueryClient =>
	new QueryClient({
		defaultOptions: {
			queries: {
				retry: false,
				refetchOnWindowFocus: false,
				refetchOnReconnect: false
			},
			mutations: {
				retry: false
			}
		}
	});

export const queryClient = createQueryClient();
