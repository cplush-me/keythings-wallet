#!/usr/bin/env bun
/**
 * Memory-Safe Security Testing Runner
 *
 * Runs security tests with reduced memory usage and optimized for low-memory environments
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z, type ZodType } from 'zod';
import { webcrypto } from 'crypto';
import { sha3_256 } from '@noble/hashes/sha3.js';

// Ensure crypto is available globally
if (!globalThis.crypto) {
	Reflect.set(globalThis, 'crypto', webcrypto);
}

// Add sha3-256 support to crypto.subtle
if (globalThis.crypto?.subtle) {
	const subtle = globalThis.crypto.subtle;
	const originalDigest = subtle.digest.bind(subtle);

	const isAlgorithmWithName = (v: unknown): v is { name: string } =>
		typeof v === 'object' && v !== null && 'name' in v;

	const customDigest = async function(algorithm: string | Algorithm, data: BufferSource): Promise<ArrayBuffer> {
		const algorithmName = typeof algorithm === 'string' ? algorithm : (isAlgorithmWithName(algorithm) ? algorithm.name : '');
		if (typeof algorithmName === 'string' && algorithmName.toLowerCase() === 'sha3-256') {
			// Use @noble/hashes for sha3-256
			const dataArray = data instanceof Uint8Array ? data : new Uint8Array(data instanceof ArrayBuffer ? data : data.buffer);
			const hash = sha3_256.create().update(dataArray).digest();
			return (hash.buffer);
		}
		// Fall back to original digest for other algorithms
		return (await (originalDigest(algorithm, data)));
	};

	Object.defineProperty(subtle, 'digest', {
		value: customDigest,
		configurable: true,
		writable: true
	});
}

interface TestResult {
	suite: string;
	success: boolean;
	duration: number;
	findings: number;
	criticalFindings: number;
	highFindings: number;
	output?: string;
	error?: string;
	memoryUsage?: {
		before: number;
		after: number;
		peak: number;
	};
}

interface ComprehensiveReport {
	timestamp: string;
	summary: {
		totalSuites: number;
		successfulSuites: number;
		failedSuites: number;
		totalFindings: number;
		criticalFindings: number;
		highFindings: number;
		mediumFindings: number;
		lowFindings: number;
		infoFindings: number;
		peakMemoryUsage: number;
	};
	suites: TestResult[];
	recommendations: string[];
	securityScore: number;
}

interface MemorySafeModule {
	default?: () => unknown;
}

const MemorySafeModuleSchema: ZodType<MemorySafeModule> = z.object({
	default: z.custom<() => unknown>((value) => typeof value === 'function').optional()
}).loose();

function getMemoryUsage(): number {
	const usage = process.memoryUsage();
	return (Math.round(usage.heapUsed / 1024 / 1024)); // MB
}

function forceGarbageCollection(): void {
	if (global.gc) {
		global.gc();
	}
}

async function runTestDirectly(scriptPath: string, suiteName: string): Promise<TestResult> {
	const startTime = Date.now();
	const memoryBefore = getMemoryUsage();
	let peakMemory = memoryBefore;

	console.log(`\n🧪 Running ${suiteName}...`);
	console.log(`   📊 Memory before: ${memoryBefore}MB`);

	try {
		// Force garbage collection before starting
		forceGarbageCollection();

		// Import and run the test module
		const moduleExports: unknown = await import(scriptPath);
		const parsedModule = MemorySafeModuleSchema.safeParse(moduleExports);
		if (!parsedModule.success) {
			throw (new Error(`Invalid memory-safe test module exports for ${suiteName}: ${parsedModule.error.message}`));
		}

		// Capture console output
		const originalLog = console.log;
		const originalError = console.error;
		let output = '';
		let error = '';

		console.log = (...args) => {
			output += args.join(' ') + '\n';
			originalLog(...args);
		};

		console.error = (...args) => {
			error += args.join(' ') + '\n';
			originalError(...args);
		};

		// Monitor memory during execution
		const memoryMonitor = setInterval(() => {
			const currentMemory = getMemoryUsage();
			if (currentMemory > peakMemory) {
				peakMemory = currentMemory;
			}
		}, 100);

		// Run the test
		await parsedModule.data.default?.();

		// Clean up monitoring
		clearInterval(memoryMonitor);

		// Restore console
		console.log = originalLog;
		console.error = originalError;

		// Force garbage collection after test
		forceGarbageCollection();

		const memoryAfter = getMemoryUsage();
		const duration = Date.now() - startTime;

		// Parse findings from output (simplified)
		const findings = (output.match(/📊 Findings: (\d+)/g) ?? []).reduce((sum, match) => {
			const count = parseInt(match.match(/\d+/)?.[0] ?? '0');
			return (sum + count);
		}, 0);

		const criticalFindings = (output.match(/Critical: (\d+)/g) ?? []).reduce((sum, match) => {
			const count = parseInt(match.match(/\d+/)?.[0] ?? '0');
			return (sum + count);
		}, 0);

		const highFindings = (output.match(/High: (\d+)/g) ?? []).reduce((sum, match) => {
			const count = parseInt(match.match(/\d+/)?.[0] ?? '0');
			return (sum + count);
		}, 0);

		console.log(`   ✅ ${suiteName} completed successfully (${duration}ms)`);
		console.log(`   📊 Memory: ${memoryBefore}MB → ${memoryAfter}MB (peak: ${peakMemory}MB)`);
		console.log(`   📊 Findings: ${findings} (Critical: ${criticalFindings}, High: ${highFindings})`);

		return ({
			suite: suiteName,
			success: true,
			duration,
			findings,
			criticalFindings,
			highFindings,
			output: output.length > 1000 ? output.substring(0, 1000) + '...' : output,
			error: error.length > 1000 ? error.substring(0, 1000) + '...' : error,
			memoryUsage: {
				before: memoryBefore,
				after: memoryAfter,
				peak: peakMemory
			}
		});

	} catch (error: unknown) {
		const duration = Date.now() - startTime;
		const memoryAfter = getMemoryUsage();
		const errorMessage = error instanceof Error ? error.message : String(error);

		console.log(`   ❌ ${suiteName} failed (${duration}ms)`);
		console.log(`   📊 Memory: ${memoryBefore}MB → ${memoryAfter}MB (peak: ${peakMemory}MB)`);
		console.log(`   🔍 Error: ${errorMessage.substring(0, 200)}...`);

		return ({
			suite: suiteName,
			success: false,
			duration,
			findings: 0,
			criticalFindings: 0,
			highFindings: 0,
			error: errorMessage,
			memoryUsage: {
				before: memoryBefore,
				after: memoryAfter,
				peak: peakMemory
			}
		});
	}
}

async function generateRecommendations(results: TestResult[]): Promise<string[]> {
	const recommendations: string[] = [];

	const failedSuites = results.filter(r => !r.success);
	const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
	const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);
	const peakMemory = Math.max(...results.map(r => r.memoryUsage?.peak ?? 0));

	if (failedSuites.length > 0) {
		recommendations.push(`Address ${failedSuites.length} failed test suites: ${failedSuites.map(s => s.suite).join(', ')}`);
	}

	if (criticalFindings > 0) {
		recommendations.push(`Immediately address ${criticalFindings} critical security findings`);
	}

	if (highFindings > 0) {
		recommendations.push(`Prioritize fixing ${highFindings} high-severity security findings`);
	}

	if (peakMemory > 100) {
		recommendations.push(`High memory usage detected (${peakMemory}MB peak) - consider running tests individually`);
	}

	recommendations.push('Implement continuous security testing in CI/CD pipeline');
	recommendations.push('Regular security audits and penetration testing');
	recommendations.push('Keep dependencies updated and monitor for vulnerabilities');
	recommendations.push('Implement proper input validation and output encoding');
	recommendations.push('Use secure coding practices and code reviews');

	return (recommendations);
}

function calculateSecurityScore(results: TestResult[]): number {
	const totalSuites = results.length;
	const successfulSuites = results.filter(r => r.success).length;
	const totalFindings = results.reduce((sum, r) => sum + r.findings, 0);
	const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
	const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);

	let score = (successfulSuites / totalSuites) * 100;
	score -= criticalFindings * 20;
	score -= highFindings * 10;
	score -= totalFindings * 1;

	return (Math.max(0, Math.round(score)));
}

async function main() {
	console.log('🚀 Starting Memory-Safe Security Testing Suite...\n');

	const startTime = Date.now();
	const initialMemory = getMemoryUsage();
	const results: TestResult[] = [];

	console.log(`📊 Initial memory usage: ${initialMemory}MB`);

	// Define test suites in order of memory usage (lightest first) with correct paths after consolidation
	const testSuites = [
		{ name: 'Strategic Fuzzing', script: '../suites/input-validation-security-tests.ts', memoryLevel: 'low' },
		{ name: 'Dumb Fuzzing', script: '../fuzz/token-amount-fuzz.ts', memoryLevel: 'low' },
		{ name: 'Secret Input Fuzzing', script: '../fuzz/secret-input-fuzz.ts', memoryLevel: 'low' },
		{ name: 'Pending Approvals Fuzzing', script: '../fuzz/pending-approvals-fuzz.ts', memoryLevel: 'low' },
		{ name: 'Property-Based Testing', script: '../suites/property-based-tests.ts', memoryLevel: 'medium' },
		{ name: 'Wallet Property Tests', script: '../suites/wallet-property-tests.ts', memoryLevel: 'medium' },
		{ name: 'UI/UX Security Tests', script: '../suites/ui-ux-security-tests.ts', memoryLevel: 'medium' },
		{ name: 'Cryptographic Security Tests', script: '../suites/cryptographic-security-tests.ts', memoryLevel: 'high' },
		{ name: 'Advanced Security Suite', script: '../suites/advanced-security-testing-suite.ts', memoryLevel: 'high' },
		{ name: 'Builder Transaction Security Tests', script: '../suites/builder-transaction-security-tests.ts', memoryLevel: 'medium' },
		{ name: 'Session Secret Lifecycle Tests', script: '../suites/session-secret-lifecycle-tests.ts', memoryLevel: 'low' },
		{ name: 'Data Exfiltration Tests', script: '../suites/data-exfiltration-tests.ts', memoryLevel: 'low' }
	];

	console.log(`📋 Running ${testSuites.length} security test suites (memory-optimized)...\n`);

	// Run test suites with memory management
	for (const suite of testSuites) {
		try {
			const scriptPath = path.join(__dirname, suite.script);
			const result = await runTestDirectly(scriptPath, suite.name);
			results.push(result);

			// Force garbage collection between tests
			forceGarbageCollection();

			// Small delay to allow memory cleanup
			await new Promise(resolve => setTimeout(resolve, 100));

		} catch (error: unknown) {
			console.error(`❌ Failed to run ${suite.name}:`, error);
			results.push({
				suite: suite.name,
				success: false,
				duration: 0,
				findings: 0,
				criticalFindings: 0,
				highFindings: 0,
				error: error instanceof Error ? error.message : String(error),
				memoryUsage: {
					before: getMemoryUsage(),
					after: getMemoryUsage(),
					peak: getMemoryUsage()
				}
			});
		}
	}

	const totalDuration = Date.now() - startTime;
	const finalMemory = getMemoryUsage();
	const peakMemory = Math.max(...results.map(r => r.memoryUsage?.peak ?? 0));

	// Generate comprehensive report
	const totalFindings = results.reduce((sum, r) => sum + r.findings, 0);
	const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
	const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);
	const mediumFindings = results.reduce((sum, r) => sum + r.findings - r.criticalFindings - r.highFindings, 0);
	const lowFindings = 0; // Simplified for memory-safe version
	const infoFindings = 0; // Simplified for memory-safe version

	const report: ComprehensiveReport = {
		timestamp: new Date().toISOString(),
		summary: {
			totalSuites: results.length,
			successfulSuites: results.filter(r => r.success).length,
			failedSuites: results.filter(r => !r.success).length,
			totalFindings,
			criticalFindings,
			highFindings,
			mediumFindings,
			lowFindings,
			infoFindings,
			peakMemoryUsage: peakMemory
		},
		suites: results,
		recommendations: await generateRecommendations(results),
		securityScore: calculateSecurityScore(results)
	};

	// Display results
	console.log('\n' + '='.repeat(80));
	console.log('📊 MEMORY-SAFE SECURITY TESTING RESULTS');
	console.log('='.repeat(80));
	console.log(`⏱️  Total Duration: ${totalDuration}ms`);
	console.log(`🧪 Test Suites: ${report.summary.successfulSuites}/${report.summary.totalSuites} successful`);
	console.log(`🔍 Total Findings: ${totalFindings}`);
	console.log(`🚨 Critical: ${criticalFindings}`);
	console.log(`⚠️  High: ${highFindings}`);
	console.log(`📊 Medium: ${mediumFindings}`);
	console.log(`📝 Low: ${lowFindings}`);
	console.log(`ℹ️  Info: ${infoFindings}`);
	console.log(`🏆 Security Score: ${report.securityScore}/100`);
	console.log(`💾 Memory Usage: ${initialMemory}MB → ${finalMemory}MB (peak: ${peakMemory}MB)`);

	console.log('\n📋 RECOMMENDATIONS:');
	report.recommendations.forEach((rec, i) => {
		console.log(`   ${i + 1}. ${rec}`);
	});

	// Save detailed report
	const reportPath = path.join(__dirname, '../../temp/security-reports/memory-safe-security-report.json');
	await fs.mkdir(path.dirname(reportPath), { recursive: true });
	await fs.writeFile(reportPath, JSON.stringify(report, null, 2));

	console.log(`\n📄 Detailed report saved to: temp/security-reports/memory-safe-security-report.json`);

	if (report.summary.criticalFindings > 0 || report.summary.highFindings > 0) {
		console.log('\n⚠️  Security testing completed with warnings - critical/high severity issues found');
		process.exit(1);
	} else {
		console.log('\n✅ Security testing completed successfully - no critical/high severity issues found');
		process.exit(0);
	}
}

const logMemorySafeRunnerError = (error: unknown) => {
	console.error(error);
};

// Run with garbage collection enabled
if (process.argv.includes('--expose-gc')) {
	main().catch(logMemorySafeRunnerError);
} else {
	console.log('💡 Tip: Run with --expose-gc flag for better memory management:');
	console.log('   bun --expose-gc tests/security/run-security-tests-memory-safe.ts');
	main().catch(logMemorySafeRunnerError);
}
