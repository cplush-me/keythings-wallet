import { z } from 'zod';

export const UserIdSchema = z.string();
export type UserId = z.infer<typeof UserIdSchema>;

export const UserPublicKeySchema = z.string();
export type UserPublicKey = z.infer<typeof UserPublicKeySchema>;

export const UserSchema = z.object({
	id: UserIdSchema,
	publicKey: UserPublicKeySchema,
	username: z.string().optional(),
	createdAt: z.number()
});
export type User = z.infer<typeof UserSchema>;

export const ContactSchema = z.object({
	userId: UserIdSchema,
	name: z.string().optional(),
	note: z.string().optional(),
	addedAt: z.number(),
	isBlocked: z.boolean().default(false)
});
export type Contact = z.infer<typeof ContactSchema>;

export interface UserState {
	users: { [key: UserId]: User };
	contacts: Contact[];
	blockedUsers: UserId[];
	currentUser: User | null;
}

export const USER_INITIAL_STATE: UserState = {
	users: {},
	contacts: [],
	blockedUsers: [],
	currentUser: null
};
