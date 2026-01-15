
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { AUTH_INITIAL_STATE } from './auth-state';

interface AuthState {
	isAuthenticated: boolean;
	isUnlocked: boolean;
	walletId: string | null;
	lastUnlockTime: number | null;
	lock: () => void;
	unlock: (walletId: string) => void;
	setAuthenticated: (value: boolean) => void;
	reset: () => void;
}

export const useAuthStore = create<AuthState>()(
	persist(
		(set) => ({
			...AUTH_INITIAL_STATE,

			lock: () =>
				set({
					isUnlocked: false,
					lastUnlockTime: null
				}),

			unlock: (walletId: string) =>
				set({
					isUnlocked: true,
					walletId,
					lastUnlockTime: Date.now()
				}),

			setAuthenticated: (value: boolean) =>
				set({
					isAuthenticated: value
				}),

			reset: () => set(AUTH_INITIAL_STATE)
		}),
		{
			name: 'auth-storage',
			storage: createJSONStorage(() => localStorage),
			partialize: (state) => ({
				isAuthenticated: state.isAuthenticated,
				walletId: state.walletId
			})
		}
	)
);

