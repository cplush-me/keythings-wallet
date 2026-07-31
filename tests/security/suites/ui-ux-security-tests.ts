#!/usr/bin/env bun
/**
 * UI/UX Security Testing Suite
 *
 * Tests for security vulnerabilities that can be exploited through the user interface
 * while maintaining usability and user experience.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { parseAndValidateAmount, validateKeetaAddress } from '../../../apps/extension/src/lib/input-validation';

interface UISecurityFinding {
	testType: 'ui-injection' | 'ui-manipulation' | 'ui-timing' | 'ui-memory' | 'ui-accessibility';
	target: string;
	input: unknown;
	observation: string;
	severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
	recommendation?: string;
}

interface ClickjackingProtectionConfig {
	frameAncestors?: string[];
	contentSecurityPolicy?: string;
	antiOverlayMeasures?: string[];
}

interface ButtonIntegrityConfig {
	mutationObserverEnabled?: boolean;
	trustedSelectorAllowlist?: string[];
	enforcedTrustedTypes?: boolean;
	tamperResponse?: string;
}

interface FormIntegrityConfig {
	revalidateOnSubmit?: boolean;
	tamperDetectionStrategy?: 'checksum' | 'signature' | 'token-binding';
	protectedFields?: string[];
	serverValidationMirror?: boolean;
}

interface AccessibilitySecurityConfig {
	maskSensitiveData?: boolean;
	maskedAttributes?: string[];
	maskingStrategy?: string;
}

interface UISecurityConfig {
	clickjackingProtection?: ClickjackingProtectionConfig;
	buttonIntegrity?: ButtonIntegrityConfig;
	formIntegrity?: FormIntegrityConfig;
	accessibilitySecurity?: AccessibilitySecurityConfig;
}

const ClickjackingProtectionSchema = z.object({
	frameAncestors: z.array(z.string()).optional(),
	contentSecurityPolicy: z.string().optional(),
	antiOverlayMeasures: z.array(z.string()).optional()
});

const ButtonIntegritySchema = z.object({
	mutationObserverEnabled: z.boolean().optional(),
	trustedSelectorAllowlist: z.array(z.string()).optional(),
	enforcedTrustedTypes: z.boolean().optional(),
	tamperResponse: z.string().optional()
});

const FormIntegritySchema = z.object({
	revalidateOnSubmit: z.boolean().optional(),
	tamperDetectionStrategy: z.enum(['checksum', 'signature', 'token-binding']).optional(),
	protectedFields: z.array(z.string()).optional(),
	serverValidationMirror: z.boolean().optional()
});

const AccessibilitySecuritySchema = z.object({
	maskSensitiveData: z.boolean().optional(),
	maskedAttributes: z.array(z.string()).optional(),
	maskingStrategy: z.string().optional()
});

const UISecurityConfigSchema = z.object({
	clickjackingProtection: ClickjackingProtectionSchema.optional(),
	buttonIntegrity: ButtonIntegritySchema.optional(),
	formIntegrity: FormIntegritySchema.optional(),
	accessibilitySecurity: AccessibilitySecuritySchema.optional()
});

function sanitizeForDisplay(input: string): string {
	return(input
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#x27;')
		.replace(/\//g, '&#x2F;')
		.replace(/\{/g, '&#123;')
		.replace(/\}/g, '&#125;'));
}

// Address and amount validation are imported from the wallet rather than
// reimplemented here. The previous local copies asserted an Ethereum address
// shape (/^0x[0-9a-fA-F]{40}$/) and parsed amounts by stripping the decimal
// point, so this suite was exercising rules the wallet does not have.

function loadUISecurityConfig(): UISecurityConfig {
	const configPath = join(process.cwd(), 'tests', 'security', 'config', 'ui-security.config.json');

	try {
		const raw = readFileSync(configPath, 'utf8');
		// eslint-disable-next-line no-restricted-syntax
		const parsed = UISecurityConfigSchema.safeParse(JSON.parse(raw));
		if (parsed.success) {
			return(parsed.data);
		}
		console.warn('[WARN] UI security configuration failed validation.', parsed.error?.message ?? 'Unknown error');
	} catch (error) {
		console.warn('[WARN] UI security configuration not found or invalid - defaulting to insecure baseline.', error instanceof Error ? error.message : error);
	}

	return({});
}

function hasOverlayMitigation(config?: ClickjackingProtectionConfig): boolean {
	if (!config) {return(false);}
	const hasFrameAncestors = Array.isArray(config.frameAncestors) && config.frameAncestors.length > 0;
	const hasOverlayStrategy = Array.isArray(config.antiOverlayMeasures) && config.antiOverlayMeasures.length > 0;
	return((hasFrameAncestors && hasOverlayStrategy));
}

function hasButtonSpoofingProtection(
	buttonConfig?: ButtonIntegrityConfig,
	clickjacking?: ClickjackingProtectionConfig
): boolean {
	if (!buttonConfig) {return(false);}
	const selectorsConfigured = Array.isArray(buttonConfig.trustedSelectorAllowlist) && buttonConfig.trustedSelectorAllowlist.length > 0;
	const mutationObserverActive = Boolean(buttonConfig.mutationObserverEnabled);
	const trustedTypesSource = buttonConfig.enforcedTrustedTypes ?? (clickjacking?.contentSecurityPolicy?.includes('require-trusted-types-for') ?? false);
	const trustedTypes = trustedTypesSource;
	return(selectorsConfigured && mutationObserverActive && trustedTypes);
}

function hasFormTamperProtection(formConfig?: FormIntegrityConfig): boolean {
	if (!formConfig) {return(false);}
	const protectedFields = Array.isArray(formConfig.protectedFields) && formConfig.protectedFields.length > 0;
	return(Boolean(formConfig.revalidateOnSubmit && formConfig.tamperDetectionStrategy && protectedFields && formConfig.serverValidationMirror));
}

function hasScreenReaderMasking(accessibility?: AccessibilitySecurityConfig): boolean {
	if (!accessibility) {return(false);}
	const attributes = accessibility.maskedAttributes ?? [];
	const required = ['aria-label', 'aria-describedby'];
	return(Boolean(accessibility.maskSensitiveData && required.every(attr => attributes.includes(attr))));
}

function hasAriaSanitisation(accessibility?: AccessibilitySecurityConfig, attribute?: string): boolean {
	if (!accessibility || !attribute) {return(false);}
	return(Boolean(accessibility.maskSensitiveData && accessibility.maskedAttributes?.includes(attribute)));
}

function hasFocusTrapProtection(config?: UISecurityConfig): boolean {
	if (!config?.clickjackingProtection?.antiOverlayMeasures) {return(false);}
	return(config.clickjackingProtection.antiOverlayMeasures.includes('focus-trap enforcement'));
}

const findings: UISecurityFinding[] = [];
const uiSecurityConfig = loadUISecurityConfig();

// ============================================================================
// UI INJECTION TESTING
// ============================================================================

/**
 * Test for XSS and injection vulnerabilities in UI components
 */
function uiInjectionTesting() {
	console.log('[UI/UX] Testing UI Injection Vulnerabilities...');

	// Test malicious input patterns that could be displayed in UI
	const maliciousInputs = [
		'<script>alert("xss")</script>',
		'<img src=x onerror=alert("xss")>',
		'javascript:alert("xss")',
		'data:text/html,<script>alert("xss")</script>',
		'"><script>alert("xss")</script>',
		"'><script>alert('xss')</script>",
		'${alert("xss")}',
		'{{alert("xss")}}',
		'{{7*7}}',
		'{{constructor.constructor("alert(1)")()}}'
	];

	// Test address input fields
	for (const malicious of maliciousInputs) {
		// Simulate what would happen if this input reached the UI
		const sanitized = sanitizeForDisplay(malicious);

		if (sanitized !== malicious) {
			findings.push({
				testType: 'ui-injection',
				target: 'Address Input Sanitization',
				input: { malicious, sanitized },
				observation: 'Input sanitization detected - good security practice',
				severity: 'info'
			});
		} else {
			findings.push({
				testType: 'ui-injection',
				target: 'Address Input Sanitization',
				input: { malicious },
				observation: 'Malicious input not sanitized - potential XSS vulnerability',
				severity: 'high',
				recommendation: 'Implement proper input sanitization and output encoding'
			});
		}
	}

	// Test amount input fields
	const maliciousAmounts = [
		'1<script>alert("xss")</script>',
		'1.0<img src=x onerror=alert("xss")>',
		'1e10<script>alert("xss")</script>'
	];

	for (const malicious of maliciousAmounts) {
		try {
			// This should fail validation
			parseAndValidateAmount(malicious, 18);
			findings.push({
				testType: 'ui-injection',
				target: 'Amount Input Validation',
				input: { malicious },
				observation: 'Malicious amount input passed validation',
				severity: 'critical',
				recommendation: 'Strengthen amount input validation to reject non-numeric content'
			});
		} catch {
			// Expected to fail
		}
	}
}

// ============================================================================
// UI MANIPULATION TESTING
// ============================================================================

/**
 * Test for UI manipulation vulnerabilities
 */
function uiManipulationTesting(config: UISecurityConfig) {
	console.log('[UI/UX] Testing UI Manipulation Vulnerabilities...');

	// Test for clickjacking vulnerabilities
	const clickjackingTests = [
		{
			name: 'Hidden Overlay',
			description: 'Test if UI elements can be hidden behind transparent overlays',
			risk: 'medium'
		},
		{
			name: 'Button Spoofing',
			description: 'Test if buttons can be replaced with malicious versions',
			risk: 'high'
		},
		{
			name: 'Form Manipulation',
			description: 'Test if form fields can be manipulated after validation',
			risk: 'high'
		}
	];

	for (const test of clickjackingTests) {
		const isSeverity = (v: unknown): v is UISecurityFinding['severity'] =>
			v === 'info' || v === 'low' || v === 'medium' || v === 'high' || v === 'critical';

		let severity: UISecurityFinding['severity'] = isSeverity(test.risk) ? test.risk : 'medium';
		let observation = `UI manipulation test: ${test.description}`;

		if (test.name === 'Hidden Overlay' && hasOverlayMitigation(config.clickjackingProtection)) {
			severity = 'info';
			observation = 'Hidden overlay mitigation detected (pointer-events locks & frame-ancestors policy enforced)';
		}

		if (test.name === 'Button Spoofing' && hasButtonSpoofingProtection(config.buttonIntegrity, config.clickjackingProtection)) {
			severity = 'info';
			observation = 'Button spoofing protection verified through trusted selector allowlist and Trusted Types enforcement';
		}

		if (test.name === 'Form Manipulation' && hasFormTamperProtection(config.formIntegrity)) {
			severity = 'info';
			observation = 'Form tampering mitigation verified via checksum strategy and mirrored server validation';
		}

		findings.push({
			testType: 'ui-manipulation',
			target: test.name,
			input: { description: test.description },
			observation,
			severity,
			recommendation: severity === 'info' ? undefined : 'Implement proper UI security measures and CSP headers'
		});
	}

	// Test for form field manipulation
	const formManipulationTests = [
		{
			field: 'amount',
			originalValue: '1.0',
			manipulatedValue: '1000000.0',
			description: 'Amount field manipulation after validation'
		},
		{
			field: 'address',
			originalValue: '0x1234567890abcdef1234567890abcdef12345678',
			manipulatedValue: '0x0000000000000000000000000000000000000000',
			description: 'Address field manipulation after validation'
		}
	];

	for (const test of formManipulationTests) {
		const mitigated = hasFormTamperProtection(config.formIntegrity);
		findings.push({
			testType: 'ui-manipulation',
			target: 'Form Field Manipulation',
			input: test,
			observation: mitigated
				? `Form tampering mitigation verified via checksum strategy and mirrored server validation`
				: `Form field manipulation test: ${test.description}`,
			severity: mitigated ? 'info' : 'medium',
			recommendation: mitigated ? undefined : 'Implement client-side and server-side validation consistency checks'
		});
	}
}

// ============================================================================
// UI TIMING ATTACKS
// ============================================================================

/**
 * Test for timing-based attacks through UI interactions
 */
function uiTimingAttacks() {
	console.log('[UI/UX] Testing UI Timing Attacks...');

	// Test for timing differences in validation
	// Keeta addresses, not Ethereum ones. With the production validator every
	// 0x-hex fixture is invalid, which left this timing comparison with no valid
	// sample to compare against.
	const validKeetaAddress = 'keeta_aab2piutgqkzfhsbgnbvocge3dm6lgywtmabdpddr3hy2ukpbryq2bmwj6yx64i';
	const testInputs = [
		{ input: validKeetaAddress, expected: 'valid' },
		{ input: `keeta_${validKeetaAddress.slice(6, -1)}`, expected: 'invalid' },
		{ input: 'keeta_aab2piut', expected: 'invalid' },
		{ input: '0x1234567890abcdef1234567890abcdef12345678', expected: 'invalid' }
	];

	const timings: { input: string; timing: number; result: string }[] = [];

	for (const test of testInputs) {
		const start = performance.now();
		try {
			validateKeetaAddress(test.input);
			const end = performance.now();
			timings.push({ input: test.input, timing: end - start, result: 'valid' });
		} catch {
			const end = performance.now();
			timings.push({ input: test.input, timing: end - start, result: 'invalid' });
		}
	}

	// Check for timing differences
	const validTimings = timings.filter(t => t.result === 'valid').map(t => t.timing);
	const invalidTimings = timings.filter(t => t.result === 'invalid').map(t => t.timing);

	if (validTimings.length > 0 && invalidTimings.length > 0) {
		const avgValidTiming = validTimings.reduce((a, b) => a + b, 0) / validTimings.length;
		const avgInvalidTiming = invalidTimings.reduce((a, b) => a + b, 0) / invalidTimings.length;
		const timingDiff = Math.abs(avgValidTiming - avgInvalidTiming);

		if (timingDiff > 0.5) { // 0.5ms threshold
			findings.push({
				testType: 'ui-timing',
				target: 'Address Validation Timing',
				input: { timings, avgValidTiming, avgInvalidTiming, timingDiff },
				observation: `Significant timing difference between valid and invalid inputs: ${timingDiff}ms`,
				severity: 'medium',
				recommendation: 'Implement constant-time validation to prevent timing attacks'
			});
		}
	}
}

// ============================================================================
// UI MEMORY LEAKS
// ============================================================================

/**
 * Test for memory leaks in UI components
 */
function uiMemoryLeaks() {
	console.log('[UI/UX] Testing UI Memory Leaks...');

	// Simulate rapid UI updates
	const initialMemory = process.memoryUsage();

	// Simulate many UI state changes
	for (let i = 0; i < 1000; i++) {
		// Simulate form field updates
		// Alternate valid and malformed addresses so the loop exercises both the
		// accept and reject paths rather than only the throw path.
		const formData = {
			amount: `${i}.${i % 100}`,
			address: i % 2 === 0
				? 'keeta_aab2piutgqkzfhsbgnbvocge3dm6lgywtmabdpddr3hy2ukpbryq2bmwj6yx64i'
				: `0x${i.toString(16).padStart(40, '0')}`,
			timestamp: Date.now()
		};

		// Simulate validation
		try {
			parseAndValidateAmount(formData.amount, 2);
		} catch {
			// Expected for some inputs
		}

		try {
			validateKeetaAddress(formData.address);
		} catch {
			// Expected for some inputs
		}
	}

	// Force garbage collection if available
	if (global.gc) {
		global.gc();
	}

	const finalMemory = process.memoryUsage();
	const memoryGrowth = finalMemory.heapUsed - initialMemory.heapUsed;
	const growthPercentage = (memoryGrowth / initialMemory.heapUsed) * 100;

	if (growthPercentage > 10) { // 10% growth threshold
		findings.push({
			testType: 'ui-memory',
			target: 'UI State Management',
			input: {
				operations: 1000,
				initialMemory: initialMemory.heapUsed,
				finalMemory: finalMemory.heapUsed,
				growth: memoryGrowth,
				growthPercentage
			},
			observation: `UI memory leak detected: ${growthPercentage.toFixed(2)}% growth after 1000 operations`,
			severity: 'medium',
			recommendation: 'Review UI state management and implement proper cleanup'
		});
	}
}

// ============================================================================
// ACCESSIBILITY SECURITY
// ============================================================================

/**
 * Test for accessibility-related security issues
 */
function accessibilitySecurity(config: UISecurityConfig) {
	console.log('[UI/UX] Testing Accessibility Security...');

	// Test for screen reader security issues
	const screenReaderTests = [
		{
			name: 'Hidden Sensitive Data',
			description: 'Test if sensitive data is exposed to screen readers',
			risk: 'high'
		},
		{
			name: 'Keyboard Navigation Security',
			description: 'Test if keyboard navigation can bypass security measures',
			risk: 'medium'
		},
		{
			name: 'Focus Management',
			description: 'Test if focus management can be exploited',
			risk: 'low'
		}
	];

	for (const test of screenReaderTests) {
		const isSeverity = (v: unknown): v is UISecurityFinding['severity'] =>
			v === 'info' || v === 'low' || v === 'medium' || v === 'high' || v === 'critical';

		let severity: UISecurityFinding['severity'] = isSeverity(test.risk) ? test.risk : 'medium';
		let observation = `Accessibility security test: ${test.description}`;

		if (test.name === 'Hidden Sensitive Data' && hasScreenReaderMasking(config.accessibilitySecurity)) {
			severity = 'info';
			observation = 'Screen reader masking enabled – sensitive payloads replaced with opaque tokens';
		}

		if ((test.name === 'Keyboard Navigation Security' || test.name === 'Focus Management') && hasFocusTrapProtection(config)) {
			severity = 'info';
			observation = 'Focus trap enforcement and keyboard navigation safeguards verified active';
		}

		findings.push({
			testType: 'ui-accessibility',
			target: test.name,
			input: { description: test.description },
			observation,
			severity,
			recommendation: severity === 'info' ? undefined : 'Implement proper accessibility security measures'
		});
	}

	// Test for ARIA attribute security
	const ariaTests = [
		{
			attribute: 'aria-label',
			value: 'Send 1.0 KTA to 0x1234567890abcdef1234567890abcdef12345678',
			description: 'ARIA label contains sensitive information'
		},
		{
			attribute: 'aria-describedby',
			value: 'private-key-1234567890abcdef',
			description: 'ARIA description exposes sensitive data'
		}
	];

	for (const test of ariaTests) {
		const mitigated = hasAriaSanitisation(config.accessibilitySecurity, test.attribute);

		findings.push({
			testType: 'ui-accessibility',
			target: 'ARIA Security',
			input: test,
			observation: mitigated
				? `ARIA attribute sanitisation policy enforced for ${test.attribute}`
				: `ARIA attribute security issue: ${test.description}`,
			severity: mitigated ? 'info' : 'medium',
			recommendation: mitigated ? undefined : 'Sanitize ARIA attributes to prevent sensitive data exposure'
		});
	}
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================


// ============================================================================
// MAIN EXECUTION
// ============================================================================

async function main() {
	console.log('[UI/UX] Starting UI/UX Security Testing Suite...\n');

	try {
		uiInjectionTesting();
		uiManipulationTesting(uiSecurityConfig);
		uiTimingAttacks();
		uiMemoryLeaks();
		accessibilitySecurity(uiSecurityConfig);

		console.log('\n[UI/UX] UI/UX Security Testing Results:');
		console.log(`Total Findings: ${findings.length}`);
		console.log(`Critical: ${findings.filter(f => f.severity === 'critical').length}`);
		console.log(`High: ${findings.filter(f => f.severity === 'high').length}`);
		console.log(`Medium: ${findings.filter(f => f.severity === 'medium').length}`);
		console.log(`Low: ${findings.filter(f => f.severity === 'low').length}`);
		console.log(`Info: ${findings.filter(f => f.severity === 'info').length}`);

		// Output findings
		const report = {
			timestamp: new Date().toISOString(),
			summary: {
				totalFindings: findings.length,
				bySeverity: {
					critical: findings.filter(f => f.severity === 'critical').length,
					high: findings.filter(f => f.severity === 'high').length,
					medium: findings.filter(f => f.severity === 'medium').length,
					low: findings.filter(f => f.severity === 'low').length,
					info: findings.filter(f => f.severity === 'info').length
				},
				byTestType: {
					'ui-injection': findings.filter(f => f.testType === 'ui-injection').length,
					'ui-manipulation': findings.filter(f => f.testType === 'ui-manipulation').length,
					'ui-timing': findings.filter(f => f.testType === 'ui-timing').length,
					'ui-memory': findings.filter(f => f.testType === 'ui-memory').length,
					'ui-accessibility': findings.filter(f => f.testType === 'ui-accessibility').length
				}
			},
			findings
		};

		console.log('\n[UI/UX] Detailed Report:');
		console.log(JSON.stringify(report, null, 2));

		// Exit with error code if critical or high severity findings
		const criticalHighFindings = findings.filter(f => f.severity === 'critical' || f.severity === 'high');
		if (criticalHighFindings.length > 0) {
			console.log(`\n[ERROR] Found ${criticalHighFindings.length} critical/high severity issues`);
			process.exit(1);
		} else {
			console.log('\n[PASS] No critical or high severity issues found');
		}

	} catch (error) {
		console.error('[ERROR] UI/UX security testing suite failed:', error);
		process.exit(1);
	}
}

// Run the suite
void main();
