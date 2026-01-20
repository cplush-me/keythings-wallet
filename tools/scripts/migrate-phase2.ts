#!/usr/bin/env bun
/**
 * Phase 2: Migrate Popup Components, Entities, and Features
 */

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';

const filesToMigrate = [
	// Popup components
	'apps/extension/src/popup/AddContact.tsx',
	'apps/extension/src/popup/AddResolver.tsx',
	'apps/extension/src/popup/BuyOnRamp.tsx',
	'apps/extension/src/popup/Certificates.tsx',
	'apps/extension/src/popup/Conversation.tsx',
	'apps/extension/src/popup/CreateStorage.tsx',
	'apps/extension/src/popup/CreateToken.tsx',
	'apps/extension/src/popup/Dashboard.tsx',
	'apps/extension/src/popup/Developer.tsx',
	'apps/extension/src/popup/EditProfile.tsx',
	'apps/extension/src/popup/LoginJourney.tsx',
	'apps/extension/src/popup/Profile.tsx',
	'apps/extension/src/popup/ReceiveFlow.tsx',
	'apps/extension/src/popup/SetInfoRequest.tsx',
	'apps/extension/src/popup/Storage.tsx',
	'apps/extension/src/popup/StorageUpdateMetadata.tsx',
	'apps/extension/src/popup/StorageWithdraw.tsx',
	'apps/extension/src/popup/usePendingRequests.ts',

	// Entities
	'apps/extension/src/entities/wallet/index.ts',
	'apps/extension/src/entities/token/index.ts',
	'apps/extension/src/entities/user/index.ts',
	'apps/extension/src/entities/storage/index.ts',
	'apps/extension/src/entities/profile/index.ts',

	// Features
	'apps/extension/src/features/tokens/model/index.ts',
	'apps/extension/src/features/storage/model/storage-types.ts',

	// Remaining lib files
	'apps/extension/src/lib/message-validation-effect.ts',
	'apps/extension/src/offscreen/main.ts',
	'apps/extension/src/manifest-data.ts',
	'apps/extension/src/shared/lib/utils.ts'
];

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

		// Replace imports
		content = content.replaceAll("import { z } from 'zod';", "import { Schema } from 'effect';");
		content = content.replaceAll('import { z } from "zod";', 'import { Schema } from "effect";');
		content = content.replaceAll("import { z } from '~/lib/zod-config';", "import { Schema } from 'effect';");
		content = content.replaceAll('import { z } from "~/lib/zod-config";', 'import { Schema } from "effect";');
		content = content.replaceAll("import type { z } from 'zod';", "import type { Schema } from 'effect';");
		content = content.replaceAll("import type { z } from '~/lib/zod-config';", "import type { Schema } from 'effect';");

		// Replace schema constructors
		content = content.replaceAll('z.string()', 'Schema.String');
		content = content.replaceAll('z.number()', 'Schema.Number');
		content = content.replaceAll('z.boolean()', 'Schema.Boolean');
		content = content.replaceAll('z.bigint()', 'Schema.BigInt');
		content = content.replaceAll('z.object({', 'Schema.Struct({');
		content = content.replaceAll('z.array(', 'Schema.Array(');
		content = content.replaceAll('z.union([', 'Schema.Union(');
		content = content.replaceAll('z.literal(', 'Schema.Literal(');
		content = content.replaceAll('z.enum([', 'Schema.Literal(');
		content = content.replaceAll('z.unknown()', 'Schema.Unknown');
		content = content.replaceAll('z.void()', 'Schema.Void');
		content = content.replaceAll('z.null()', 'Schema.Null');
		content = content.replaceAll('z.undefined()', 'Schema.Undefined');
		content = content.replaceAll('z.any()', 'Schema.Any');
		content = content.replaceAll('z.never()', 'Schema.Never');
		content = content.replaceAll('z.record(', 'Schema.Record({ key: ');

		// Replace modifiers
		content = content.replace(/\.min\((\d+)\)/g, '.pipe(Schema.minLength($1))');
		content = content.replace(/\.max\((\d+)\)/g, '.pipe(Schema.maxLength($1))');
		content = content.replace(/\.int\(\)/g, '.pipe(Schema.int())');
		content = content.replaceAll('.nullable()', 'Schema.NullOr(');
		content = content.replaceAll('.optional()', 'Schema.optional(');
		content = content.replaceAll('.strict()', '');

		// Replace type inference
		content = content.replaceAll('z.infer<typeof', 'Schema.Schema.Type<typeof');
		content = content.replaceAll('z.TypeOf<typeof', 'Schema.Schema.Type<typeof');

		// Replace safeParse
		content = content.replace(/(\w+)\.safeParse\(([^)]+)\)/g, 'Schema.decodeUnknownEither($1)($2)');
		content = content.replace(/\.success/g, '._tag === "Right"');
		content = content.replace(/\.data/g, '.right');
		content = content.replace(/\.error/g, '.left');

		writeFileSync(fullPath, content, 'utf-8');
		console.log(`✓ Migrated: ${filePath}`);
		return (true);
	} catch (error) {
		console.error(`✗ Failed to migrate ${filePath}:`, error);
		return (false);
	}
}

console.log('Starting Phase 2 migration...\n');

let successCount = 0;
let failCount = 0;

for (const file of filesToMigrate) {
	if (migrateFile(file)) {
		successCount++;
	} else {
		failCount++;
	}
}

console.log(`\n=== Phase 2 Complete ===`);
console.log(`✓ Success: ${successCount}`);
console.log(`✗ Failed: ${failCount}`);
console.log(`Total: ${filesToMigrate.length}`);
