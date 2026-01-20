#!/usr/bin/env bun
/**
 * Automated Zod to Effect Schema Migration Script
 *
 * This script systematically converts Zod schemas to Effect Schema
 * across the codebase.
 */

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const filesToMigrate = [
	// Lib files
	'apps/extension/src/lib/blocked-accounts.ts',
	'apps/extension/src/lib/blocked-account-names.ts',
	'apps/extension/src/lib/approved-accounts.ts',
	'apps/extension/src/lib/approved-account-names.ts',
	'apps/extension/src/lib/certificate-service.ts',
	'apps/extension/src/lib/contacts.ts',
	'apps/extension/src/lib/list-created-tokens.ts',
	'apps/extension/src/lib/messaging-cache-crypto.ts',
	'apps/extension/src/lib/network-fee-cache.ts',
	'apps/extension/src/lib/profile-cache.ts',
	'apps/extension/src/lib/profile-validation.ts',
	'apps/extension/src/lib/resolvers.ts',
	'apps/extension/src/lib/secure-store.ts',
	'apps/extension/src/lib/seed-validation.ts',
	'apps/extension/src/lib/storage-cache.ts',
	'apps/extension/src/lib/token-metadata.ts',
	'apps/extension/src/lib/token-permissions.ts',
	'apps/extension/src/lib/token-service.ts',
	'apps/extension/src/lib/use-network-fee-summary.ts',
	'apps/extension/src/lib/use-resolver-tokens.ts',
	'apps/extension/src/lib/use-storage-accounts.ts',
	'apps/extension/src/lib/use-swap-tradeable-tokens.ts',
	'apps/extension/src/lib/use-token-balance.ts',
	'apps/extension/src/lib/validation/distribution.ts',
	'apps/extension/src/lib/wallet-provider.ts'
];

const zodToEffectMappings = {
	// Import replacements
	"import { z } from 'zod';": "import { Schema } from 'effect';",
	"import { z } from '~/lib/zod-config';": "import { Schema } from 'effect';",
	"from 'zod'": "from 'effect'",
	"from '~/lib/zod-config'": "from 'effect'",

	// Schema constructors
	'z.string()': 'Schema.String',
	'z.number()': 'Schema.Number',
	'z.boolean()': 'Schema.Boolean',
	'z.bigint()': 'Schema.BigInt',
	'z.null()': 'Schema.Null',
	'z.undefined()': 'Schema.Undefined',
	'z.unknown()': 'Schema.Unknown',
	'z.any()': 'Schema.Any',
	'z.void()': 'Schema.Void',
	'z.never()': 'Schema.Never',

	// Object/Struct
	'z.object({': 'Schema.Struct({',

	// Array
	'z.array(': 'Schema.Array(',

	// Union
	'z.union([': 'Schema.Union(',

	// Literal
	'z.literal(': 'Schema.Literal(',

	// Enum
	'z.enum([': 'Schema.Literal(',

	// Type inference
	'z.infer<typeof': 'Schema.Schema.Type<typeof'
};

function migrateFile(filePath: string): boolean {
	try {
		const fullPath = join(process.cwd(), filePath);
		let content = readFileSync(fullPath, 'utf-8');

		// Skip if already migrated
		if (content.includes('import { Schema } from "effect"') ||
            content.includes("import { Schema } from 'effect'")) {
			console.log(`✓ Already migrated: ${filePath}`);
			return (true);
		}

		// Skip if no Zod usage
		if (!content.includes('from \'zod\'') && !content.includes('from "zod"') &&
            !content.includes('from \'~/lib/zod-config\'')) {
			console.log(`○ No Zod usage: ${filePath}`);
			return (true);
		}

		console.log(`→ Migrating: ${filePath}`);

		// Apply simple replacements
		for (const [zodPattern, effectReplacement] of Object.entries(zodToEffectMappings)) {
			content = content.replaceAll(zodPattern, effectReplacement);
		}

		// Replace .min() .max() patterns
		content = content.replace(/\.min\((\d+)\)/g, '.pipe(Schema.minLength($1))');
		content = content.replace(/\.max\((\d+)\)/g, '.pipe(Schema.maxLength($1))');

		// Replace .int()
		content = content.replace(/\.int\(\)/g, '.pipe(Schema.int())');

		// Replace .nullable()
		content = content.replace(/\.nullable\(\)/g, 'Schema.NullOr(');

		// Replace .optional()
		content = content.replace(/\.optional\(\)/g, 'Schema.optional(');

		// Replace .strict()
		content = content.replaceAll('.strict()', '');

		// Replace .safeParse with Schema.decodeUnknownEither
		content = content.replace(/(\w+)\.safeParse\(([^)]+)\)/g, 'Schema.decodeUnknownEither($1)($2)');

		writeFileSync(fullPath, content, 'utf-8');
		console.log(`✓ Migrated: ${filePath}`);
		return (true);
	} catch (error) {
		console.error(`✗ Failed to migrate ${filePath}:`, error);
		return (false);
	}
}

console.log('Starting Zod to Effect Schema migration...\n');

let successCount = 0;
let failCount = 0;

for (const file of filesToMigrate) {
	if (migrateFile(file)) {
		successCount++;
	} else {
		failCount++;
	}
}

console.log(`\n=== Migration Complete ===`);
console.log(`✓ Success: ${successCount}`);
console.log(`✗ Failed: ${failCount}`);
console.log(`Total: ${filesToMigrate.length}`);
