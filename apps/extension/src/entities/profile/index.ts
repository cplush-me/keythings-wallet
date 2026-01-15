/* eslint-disable @typescript-eslint/no-deprecated */
import { z } from 'zod';

export const ProfileIdSchema = z.string();
export type ProfileId = z.infer<typeof ProfileIdSchema>;

export const ProfileNameSchema = z.string().min(1).max(50);
export type ProfileName = z.infer<typeof ProfileNameSchema>;

export const ProfileMetadataSchema = z.object({
	displayName: ProfileNameSchema.optional(),
	bio: z.string().max(280).optional(),
	avatarUri: z.string().url().optional(),
	bannerUri: z.string().url().optional(),
	links: z.array(z.object({
		label: z.string(),
		url: z.string().url()
	})).optional()
});
export type ProfileMetadata = z.infer<typeof ProfileMetadataSchema>;

export const ProfileSchema = z.object({
	id: ProfileIdSchema,
	ownerId: z.string(),
	username: z.string().optional(),
	metadata: ProfileMetadataSchema.optional(),
	createdAt: z.number(),
	updatedAt: z.number()
});
export type Profile = z.infer<typeof ProfileSchema>;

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
