/* eslint-disable @typescript-eslint/no-deprecated */
import { Schema } from 'effect';

export const ProfileIdSchema = Schema.String;
export type ProfileId = Schema.Schema.Type<typeof ProfileIdSchema>;

export const ProfileNameSchema = Schema.String.pipe(Schema.minLength(1), Schema.maxLength(50));
export type ProfileName = Schema.Schema.Type<typeof ProfileNameSchema>;

export const ProfileMetadataSchema = Schema.Struct({
	displayName: Schema.optional(ProfileNameSchema),
	bio: Schema.optional(Schema.String.pipe(Schema.maxLength(280))),
	avatarUri: Schema.optional(Schema.String),
	bannerUri: Schema.optional(Schema.String),
	links: Schema.optional(Schema.Array(Schema.Struct({
		label: Schema.String,
		url: Schema.String
	})))
});
export type ProfileMetadata = Schema.Schema.Type<typeof ProfileMetadataSchema>;

export const ProfileSchema = Schema.Struct({
	id: ProfileIdSchema,
	ownerId: Schema.String,
	username: Schema.optional(Schema.String),
	metadata: Schema.optional(ProfileMetadataSchema),
	createdAt: Schema.Number,
	updatedAt: Schema.Number
});
export type Profile = Schema.Schema.Type<typeof ProfileSchema>;

export interface ProfileState {
	profiles: { [key: ProfileId]: Profile };
	resolvedProfiles: { [key: string]: Profile | null };
	isLoading: boolean;
}

export const PROFILE_INITIAL_STATE: ProfileState = {
	profiles: {},
	resolvedProfiles: {},
	isLoading: false
};
/* eslint-enable @typescript-eslint/no-deprecated */
