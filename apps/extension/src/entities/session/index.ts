export interface Session {
	id: string;
	walletId: string;
	createdAt: number;
	expiresAt: number;
	isUnlocked: boolean;
}

export interface SessionState {
	session: Session | null;
	isLocked: boolean;
	lastActivity: number;
}

export const SESSION_INITIAL_STATE: SessionState = {
	session: null,
	isLocked: true,
	lastActivity: Date.now()
};
