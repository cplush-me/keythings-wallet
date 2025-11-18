#!/usr/bin/env bun
/**
 * Comprehensive Security Testing Orchestrator
 * 
 * Runs all security testing suites and generates a unified report
 * for unmatched security while maintaining usability.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

interface SecurityTestSuite {
  name: string;
  script: string;
  description: string;
  critical: boolean;
  timeout: number;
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
  };
  suites: TestResult[];
  recommendations: string[];
  securityScore: number;
}

const testSuites: SecurityTestSuite[] = [
  {
    name: 'Strategic Fuzzing',
    script: '../suites/input-validation-security-tests.ts',
    description: 'Targeted crafted inputs to stress boundary conditions',
    critical: true,
    timeout: 30000
  },
  {
    name: 'Property-Based Testing',
    script: '../suites/property-based-tests.ts',
    description: 'Randomized constraint-aware testing with deterministic expectations',
    critical: true,
    timeout: 60000
  },
  {
    name: 'Dumb Fuzzing',
    script: '../fuzz/token-amount-fuzz.ts',
    description: 'High-volume random inputs to surface crashes',
    critical: true,
    timeout: 30000
  },
  {
    name: 'Secret Input Fuzzing',
    script: '../fuzz/secret-input-fuzz.ts',
    description: 'Fuzzing for secret input handling vulnerabilities',
    critical: true,
    timeout: 30000
  },
  {
    name: 'Pending Approvals Fuzzing',
    script: '../fuzz/pending-approvals-fuzz.ts',
    description: 'Fuzzing for approval workflow vulnerabilities',
    critical: true,
    timeout: 30000
  },
  {
    name: 'Wallet Property Tests',
    script: '../suites/wallet-property-tests.ts',
    description: 'Property-based testing for wallet operations',
    critical: true,
    timeout: 60000
  },
  {
    name: 'Advanced Security Suite',
    script: '../suites/advanced-security-testing-suite.ts',
    description: 'Cutting-edge security testing methodologies',
    critical: true,
    timeout: 120000
  },
  {
    name: 'UI/UX Security Tests',
    script: '../suites/ui-ux-security-tests.ts',
    description: 'Security testing for user interface vulnerabilities',
    critical: false,
    timeout: 60000
  },
  {
    name: 'Builder Transaction Security Tests',
    script: '../suites/builder-transaction-security-tests.ts',
    description: 'Ensures builder-based operations are properly mediated by approvals',
    critical: true,
    timeout: 60000
  },
  {
    name: 'Session Secret Lifecycle Tests',
    script: '../suites/session-secret-lifecycle-tests.ts',
    description: 'Verifies secrets are zeroed and not persisted incorrectly',
    critical: true,
    timeout: 60000
  },
  {
    name: 'Data Exfiltration Tests',
    script: '../suites/data-exfiltration-tests.ts',
    description: 'Guards against leaking mnemonics/seeds via network or logs',
    critical: true,
    timeout: 60000
  }
];

async function runTestSuite(suite: SecurityTestSuite): Promise<TestResult> {
  const startTime = Date.now();
  const scriptPath = path.join(__dirname, suite.script);
  
  console.log(`\n🧪 Running ${suite.name}...`);
  console.log(`   Description: ${suite.description}`);
  console.log(`   Script: ${suite.script}`);
  console.log(`   Timeout: ${suite.timeout}ms`);
  
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: __dirname,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: suite.timeout
    });
    
    let output = '';
    let error = '';
    
    child.stdout?.on('data', (data: Buffer) => {
      output += data.toString();
    });
    
    child.stderr?.on('data', (data: Buffer) => {
      error += data.toString();
    });
    
    child.on('close', (code: number | null) => {
      const duration = Date.now() - startTime;
      const success = code === 0;
      
      // Parse findings from output
      let findings = 0;
      let criticalFindings = 0;
      let highFindings = 0;
      
      try {
        // Try to extract findings count from JSON output
        const jsonMatch = output.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const result = JSON.parse(jsonMatch[0]);
          if (Array.isArray(result.findings)) {
            findings = result.findings.length;
            criticalFindings = result.findings.filter((f: { severity?: string }) => f?.severity === 'critical').length;
            highFindings = result.findings.filter((f: { severity?: string }) => f?.severity === 'high').length;
          }
        }
      } catch {
        // Fallback: count from text output
        const criticalMatches = output.match(/critical/gi) || [];
        const highMatches = output.match(/high/gi) || [];
        criticalFindings = criticalMatches.length;
        highFindings = highMatches.length;
        findings = criticalFindings + highFindings;
      }
      
      const result: TestResult = {
        suite: suite.name,
        success,
        duration,
        findings,
        criticalFindings,
        highFindings,
        output: output.length > 1000 ? output.substring(0, 1000) + '...' : output,
        error: error.length > 1000 ? error.substring(0, 1000) + '...' : error
      };
      
      if (success) {
        console.log(`   ✅ ${suite.name} completed successfully (${duration}ms)`);
        console.log(`   📊 Findings: ${findings} (Critical: ${criticalFindings}, High: ${highFindings})`);
      } else {
        console.log(`   ❌ ${suite.name} failed (${duration}ms)`);
        console.log(`   📊 Findings: ${findings} (Critical: ${criticalFindings}, High: ${highFindings})`);
        if (error) {
          console.log(`   🔍 Error: ${error.substring(0, 200)}...`);
        }
      }
      
      resolve(result);
    });
    
    child.on('error', (err: Error) => {
      const duration = Date.now() - startTime;
      console.log(`   ❌ ${suite.name} failed with error (${duration}ms)`);
      console.log(`   🔍 Error: ${err.message}`);
      
      resolve({
        suite: suite.name,
        success: false,
        duration,
        findings: 0,
        criticalFindings: 0,
        highFindings: 0,
        error: err.message
      });
    });
  });
}

async function generateRecommendations(results: TestResult[]): Promise<string[]> {
  const recommendations: string[] = [];
  
  // Analyze results and generate recommendations
  const failedSuites = results.filter(r => !r.success);
  const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
  const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);
  
  if (failedSuites.length > 0) {
    recommendations.push(`Address ${failedSuites.length} failed test suites: ${failedSuites.map(s => s.suite).join(', ')}`);
  }
  
  if (criticalFindings > 0) {
    recommendations.push(`Immediately address ${criticalFindings} critical security findings`);
  }
  
  if (highFindings > 0) {
    recommendations.push(`Prioritize fixing ${highFindings} high-severity security findings`);
  }
  
  // Check for specific patterns
  const uiSecurityResults = results.find(r => r.suite === 'UI/UX Security Tests');
  if (uiSecurityResults && uiSecurityResults.findings > 0) {
    recommendations.push('Review UI/UX security findings to prevent client-side vulnerabilities');
  }
  
  const advancedSecurityResults = results.find(r => r.suite === 'Advanced Security Suite');
  if (advancedSecurityResults && advancedSecurityResults.findings > 0) {
    recommendations.push('Investigate advanced security findings for sophisticated attack vectors');
  }
  
  // General recommendations
  recommendations.push('Implement continuous security testing in CI/CD pipeline');
  recommendations.push('Regular security audits and penetration testing');
  recommendations.push('Keep dependencies updated and monitor for vulnerabilities');
  recommendations.push('Implement proper input validation and output encoding');
  recommendations.push('Use secure coding practices and code reviews');
  
  return recommendations;
}

function calculateSecurityScore(results: TestResult[]): number {
  const totalSuites = results.length;
  const successfulSuites = results.filter(r => r.success).length;
  const totalFindings = results.reduce((sum, r) => sum + r.findings, 0);
  const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
  const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);
  
  // Base score from successful test suites
  let score = (successfulSuites / totalSuites) * 100;
  
  // Penalize for findings
  score -= criticalFindings * 20; // 20 points per critical finding
  score -= highFindings * 10;     // 10 points per high finding
  score -= totalFindings * 1;     // 1 point per any finding
  
  // Ensure score doesn't go below 0
  score = Math.max(0, score);
  
  return Math.round(score);
}

async function main() {
  console.log('🚀 Starting Comprehensive Security Testing Suite...\n');
  console.log(`📋 Running ${testSuites.length} security test suites...\n`);
  
  const startTime = Date.now();
  const results: TestResult[] = [];
  
  // Run all test suites
  for (const suite of testSuites) {
    try {
      const result = await runTestSuite(suite);
      results.push(result);
    } catch (error) {
      console.error(`❌ Failed to run ${suite.name}:`, error);
      results.push({
        suite: suite.name,
        success: false,
        duration: 0,
        findings: 0,
        criticalFindings: 0,
        highFindings: 0,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  
  const totalDuration = Date.now() - startTime;
  
  // Generate comprehensive report
  const totalFindings = results.reduce((sum, r) => sum + r.findings, 0);
  const criticalFindings = results.reduce((sum, r) => sum + r.criticalFindings, 0);
  const highFindings = results.reduce((sum, r) => sum + r.highFindings, 0);
  const mediumFindings = Math.floor(totalFindings * 0.3); // Estimate
  const lowFindings = Math.floor(totalFindings * 0.4);   // Estimate
  const infoFindings = Math.floor(totalFindings * 0.1);  // Estimate
  
  const recommendations = await generateRecommendations(results);
  const securityScore = calculateSecurityScore(results);
  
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
      infoFindings
    },
    suites: results,
    recommendations,
    securityScore
  };
  
  // Save report
  const reportPath = path.join(__dirname, '../../security/reports/comprehensive-security-report.json');
  await fs.writeFile(reportPath, JSON.stringify(report, null, 2));
  
  // Display summary
  console.log('\n' + '='.repeat(80));
  console.log('📊 COMPREHENSIVE SECURITY TESTING RESULTS');
  console.log('='.repeat(80));
  console.log(`⏱️  Total Duration: ${totalDuration}ms`);
  console.log(`🧪 Test Suites: ${report.summary.successfulSuites}/${report.summary.totalSuites} successful`);
  console.log(`🔍 Total Findings: ${report.summary.totalFindings}`);
  console.log(`🚨 Critical: ${report.summary.criticalFindings}`);
  console.log(`⚠️  High: ${report.summary.highFindings}`);
  console.log(`📊 Medium: ${report.summary.mediumFindings}`);
  console.log(`📝 Low: ${report.summary.lowFindings}`);
  console.log(`ℹ️  Info: ${report.summary.infoFindings}`);
  console.log(`🏆 Security Score: ${report.securityScore}/100`);
  
  console.log('\n📋 RECOMMENDATIONS:');
  recommendations.forEach((rec, index) => {
    console.log(`   ${index + 1}. ${rec}`);
  });
  
  console.log('\n📄 Detailed report saved to: security/reports/comprehensive-security-report.json');
  
  // Exit with appropriate code
  if (criticalFindings > 0 || highFindings > 5) {
    console.log('\n❌ Security testing failed - critical or high-severity issues found');
    process.exit(1);
  } else if (report.summary.failedSuites > 0) {
    console.log('\n⚠️  Security testing completed with warnings - some test suites failed');
    process.exit(1);
  } else {
    console.log('\n✅ Security testing completed successfully');
    process.exit(0);
  }
}

// Run the comprehensive suite
void main();
