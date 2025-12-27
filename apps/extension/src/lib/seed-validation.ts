import { z } from 'zod';

const SeedByteSchema = z.number().int().min(0).max(255);
const SeedArraySchema = z.array(SeedByteSchema).length(32);

const GetSeedResponseSchema = z.union([
	z.object({
		type: z.literal('GET_SEED_RESPONSE').optional(),
		success: z.literal(true),
		seed: SeedArraySchema
	}).strip(),
	z.object({
		type: z.literal('GET_SEED_RESPONSE').optional(),
		success: z.literal(false),
		error: z.string().optional()
	}).strip()
]);

export const parseSeedResponse = (value: unknown): Uint8Array | null => {
	const parsed = GetSeedResponseSchema.safeParse(value);
	if (!parsed.success) {
		return (null);
	}
	if (parsed.data.success) {
		return (new Uint8Array(parsed.data.seed));
	}
	return (null);
};
