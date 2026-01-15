export const AUTH_INITIAL_STATE: {
	isAuthenticated: boolean;
	isUnlocked: boolean;
	walletId: string | null;
	lastUnlockTime: number | null;
} = {
	isAuthenticated: false,
	isUnlocked: false,
	walletId: null,
	lastUnlockTime: null
};
