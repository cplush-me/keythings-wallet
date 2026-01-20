#!/usr/bin/env bun
/**
 * Comprehensive fix for all remaining migration errors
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
		const original = content;

		// Fix missing dot before Schema.optional
		content = content.replaceAll(')Schema.optional(', ').pipe(Schema.optional(');
		content = content.replaceAll(')Schema.NullOr(', ').pipe(Schema.NullOr(');

		// Fix .url() -> .pipe(Schema.url())
		content = content.replaceAll('.url()', '.pipe(Schema.pattern(/^https?:\\/\\/.+/))');

		// Fix .email() -> pipe with email pattern
		content = content.replaceAll('.email()', '.pipe(Schema.pattern(/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/))');

		// Fix .uuid() -> pipe with uuid pattern
		content = content.replaceAll('.uuid()', '.pipe(Schema.pattern(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i))');

		// Fix .default() -> optionalWith
		const defaultRegex = /\.default\(([^)]+)\)/g;
		content = content.replace(defaultRegex, '.pipe(Schema.optionalWith({ default: () => $1 }))');

		// Fix .refine() -> .pipe(Schema.filter())
		const refineRegex = /\.refine\(([^,]+),\s*\{[^}]*message:\s*([^}]+)\}\)/g;
		content = content.replace(refineRegex, '.pipe(Schema.filter((val) => $1(val) || $2))');

		// Fix .transform() - Effect Schema uses .pipe(Schema.transform())
		const transformRegex = /\.transform\(([^)]+)\)/g;
		content = content.replace(transformRegex, '.pipe(Schema.transform(Schema.Unknown, { decode: $1, encode: (val) => val }))');

		// Fix .catch() - not supported, remove
		content = content.replaceAll('.catch(', '// .catch(');

		// Fix .preprocess() - not directly supported
		content = content.replaceAll('.preprocess(', '// .preprocess(');

		// Fix .passthrough() - not needed in Effect Schema
		content = content.replaceAll('.passthrough()', '');

		// Fix .strip() - not needed in Effect Schema
		content = content.replaceAll('.strip()', '');

		// Fix .nonstrict() - not needed
		content = content.replaceAll('.nonstrict()', '');

		// Fix .describe() -> .annotations()
		const describeRegex = /\.describe\(([^)]+)\)/g;
		content = content.replace(describeRegex, '.annotations({ description: $1 })');

		// Fix .brand() -> .annotations()
		const brandRegex = /\.brand\(([^)]+)\)/g;
		content = content.replace(brandRegex, '.annotations({ identifier: $1 })');

		if (content !== original) {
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

console.log('Applying comprehensive fixes...\n');

const extensionDir = join(process.cwd(), 'apps/extension/src');
const files = getAllTsFiles(extensionDir);

let fixedCount = 0;

for (const file of files) {
	if (fixFile(file)) {
		fixedCount++;
	}
}

console.log(`\n=== Comprehensive Fix Complete ===`);
console.log(`✓ Fixed: ${fixedCount} files`);
console.log(`Total scanned: ${files.length}`);
