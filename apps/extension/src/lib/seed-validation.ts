import { Schema, Either } from 'effect';

const SeedByteSchema = Schema.Number.pipe(Schema.int(), Schema.greaterThanOrEqualTo(0), Schema.lessThanOrEqualTo(255));
const SeedArraySchema = Schema.Array(SeedByteSchema);

const ValidatedSeedArraySchema = SeedArraySchema.pipe(
	Schema.filter((arr: readonly number[]) => {
		if (arr.length < 32) {
			return ('Seed array must have at least 32 elements');
		}
		if (arr.length > 32) {
			return ('Seed array must have at most 32 elements');
		}
		return (undefined);
	})
);

const GetSeedResponseSchema = Schema.Union(
	Schema.Struct({
		type: Schema.optional(Schema.Literal('GET_SEED_RESPONSE')),
		success: Schema.Literal(true),
		seed: ValidatedSeedArraySchema
	}),
	Schema.Struct({
		type: Schema.optional(Schema.Literal('GET_SEED_RESPONSE')),
		success: Schema.Literal(false),
		error: Schema.optional(Schema.String)
	})
);

export const parseSeedResponse = (value: unknown): Uint8Array | null => {
	const parsed = Schema.validateEither(GetSeedResponseSchema)(value);
	if (Either.isLeft(parsed)) {
		return (null);
	}
	if (parsed.right.success) {
		const seed = parsed.right.seed;
		return (seed ? new Uint8Array(seed) : null);
	}
	return (null);
};
