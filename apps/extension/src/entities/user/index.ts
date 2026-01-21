import { Schema } from 'effect';

export const UserIdSchema = Schema.String;
export type UserId = Schema.Schema.Type<typeof UserIdSchema>;

export const UserPublicKeySchema = Schema.String;
export type UserPublicKey = Schema.Schema.Type<typeof UserPublicKeySchema>;

export const UserSchema = Schema.Struct({
	id: UserIdSchema,
	publicKey: UserPublicKeySchema,
	username: Schema.optional(Schema.String),
	createdAt: Schema.Number
});
export type User = Schema.Schema.Type<typeof UserSchema>;

export const ContactSchema = Schema.Struct({
	userId: UserIdSchema,
	name: Schema.optional(Schema.String),
	note: Schema.optional(Schema.String),
	addedAt: Schema.Number,
	isBlocked: Schema.Boolean
});
export type Contact = Schema.Schema.Type<typeof ContactSchema>;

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
