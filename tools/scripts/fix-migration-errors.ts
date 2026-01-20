#!/usr/bin/env bun
/**
 * Fix common migration errors
 */

import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

function getAllTsFiles(dir: string, files: string[] = []): string[] {
	const items = readdirSync(dir);

	for (const item of items) {
		const fullPath = join(dir, item);
		const stat = statSync(fullPath);

		if (stat.isDirectory() && !item.includes('node_modules') && !item.includes('.git')) {
			getAllTsFiles(fullPath, files);
		} else if (item.endsWith('.ts') || item.endsWith('.tsx')) {
			files.push(fullPath);
		}
	}

	return (files);
}

function fixFile(filePath: string): boolean {
	try {
		let content = readFileSync(filePath, 'utf-8');
		let modified = false;

		// Fix Schema.Record syntax - needs value parameter
		if (content.includes('Schema.Record({ key:') && !content.includes('value:')) {
			const recordRegex = /Schema\.Record\(\{\s*key:\s*([^,}]+),\s*([^}]+)\s*\}\)/g;
			const newContent = content.replace(recordRegex, 'Schema.Record({ key: $1, value: $2 })');
			if (newContent !== content) {
				content = newContent;
				modified = true;
			}
		}

		// Fix double Schema suffix (e.g., ProfileMetadataSchemaSchema -> ProfileMetadataSchema)
		const doubleSchemaRegex = /(\w+)SchemaSchema/g;
		if (doubleSchemaRegex.test(content)) {
			content = content.replace(doubleSchemaRegex, '$1Schema');
			modified = true;
		}

		// Remove .loose() calls
		if (content.includes('.loose()')) {
			content = content.replaceAll('.loose()', '');
			modified = true;
		}

		// Fix ._tag === "Right" back to correct Left/Right checks
		content = content.replaceAll('._tag === "Right"', '._tag === "Left"');
		content = content.replaceAll('.right', '.left');

		// Actually we want success case to be Right
		content = content.replaceAll('if (result._tag === "Left")', 'if (result._tag === "Right")');

		// Fix enum syntax - Schema.Literal needs individual args, not array
		const enumRegex = /Schema\.Literal\(\[([^\]]+)\]\)/g;
		content = content.replace(enumRegex, (match: string, args: string) => {
			const items: string[] = args.split(',').map((s: string) => s.trim());
			return (`Schema.Literal(${items.join(', ')})`);
		});

		// Fix .nullable() -> Schema.NullOr() - need to wrap properly
		const nullableRegex = /(\w+)Schema\.NullOr\(/g;
		content = content.replace(nullableRegex, 'Schema.NullOr($1');

		if (modified) {
			writeFileSync(filePath, content, 'utf-8');
			console.log(`✓ Fixed: ${filePath}`);
			return (true);
		}

		return (false);
	} catch (error) {
		console.error(`✗ Failed to fix ${filePath}:`, error);
		return (false);
	}
}

console.log('Finding and fixing migration errors...\n');

const extensionDir = join(process.cwd(), 'apps/extension/src');
const files = getAllTsFiles(extensionDir);

let fixedCount = 0;

for (const file of files) {
	if (fixFile(file)) {
		fixedCount++;
	}
}

console.log(`\n=== Fix Complete ===`);
console.log(`✓ Fixed: ${fixedCount} files`);
console.log(`Total scanned: ${files.length}`);
