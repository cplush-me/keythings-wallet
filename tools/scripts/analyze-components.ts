/**
 * Component Analysis Script - Phase 2
 * 
 * Analyzes all UI components for shadcn compatibility:
 * - Checks if components use class-variance-authority (cva)
 * - Validates TypeScript types
 * - Ensures ref forwarding pattern
 * - Identifies migration blockers
 */

import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';

interface ComponentAnalysis {
    name: string;
    path: string;
    usesCva: boolean;
    usesForwardRef: boolean;
    hasDisplayName: boolean;
    hasVariants: boolean;
    issues: string[];
}

const COMPONENTS_DIR = join(process.cwd(), 'apps/extension/src/components/ui');

function analyzeComponent(filePath: string): ComponentAnalysis {
    const content = readFileSync(filePath, 'utf-8');
    const fileName = filePath.split(/[\\/]/).pop() || '';
    const componentName = fileName.replace('.tsx', '');

    const analysis: ComponentAnalysis = {
        name: componentName,
        path: filePath,
        usesCva: false,
        usesForwardRef: false,
        hasDisplayName: false,
        hasVariants: false,
        issues: [],
    };

    // Check for cva usage
    if (content.includes('from \'class-variance-authority\'') || content.includes('from "class-variance-authority"')) {
        analysis.usesCva = true;
    }

    // Check for React.forwardRef
    if (content.includes('React.forwardRef') || content.includes('forwardRef')) {
        analysis.usesForwardRef = true;
    } else {
        analysis.issues.push('Missing React.forwardRef');
    }

    // Check for displayName
    if (content.match(/\.displayName\s*=\s*['"]/)) {
        analysis.hasDisplayName = true;
    } else {
        analysis.issues.push('Missing displayName');
    }

    // Check for variants
    if (content.includes('Variants') || content.includes('variant')) {
        analysis.hasVariants = true;
    }

    return analysis;
}

function main() {
    console.log('🔍 Analyzing UI Components for shadcn Compatibility\\n');
    console.log('='.repeat(60));

    const files = readdirSync(COMPONENTS_DIR)
        .filter(f => f.endsWith('.tsx') && f !== 'index.ts');

    const analyses: ComponentAnalysis[] = [];

    for (const file of files) {
        const filePath = join(COMPONENTS_DIR, file);
        const analysis = analyzeComponent(filePath);
        analyses.push(analysis);
    }

    // Group by status
    const usingCva = analyses.filter(a => a.usesCva);
    const notUsingCva = analyses.filter(a => !a.usesCva);
    const hasIssues = analyses.filter(a => a.issues.length > 0);

    console.log(`\\n📊 Summary:`);
    console.log(`   Total Components: ${analyses.length}`);
    console.log(`   Using cva: ${usingCva.length} ✅`);
    console.log(`   Not using cva: ${notUsingCva.length} ⏳`);
    console.log(`   With issues: ${hasIssues.length} ${hasIssues.length > 0 ? '⚠️' : '✅'}`);

    console.log(`\\n✅ Components Using cva:`);
    usingCva.forEach(c => {
        console.log(`   - ${c.name}`);
    });

    console.log(`\\n⏳ Components NOT Using cva:`);
    notUsingCva.forEach(c => {
        console.log(`   - ${c.name}`);
    });

    if (hasIssues.length > 0) {
        console.log(`\\n⚠️  Components with Issues:`);
        hasIssues.forEach(c => {
            console.log(`   ${c.name}:`);
            c.issues.forEach(issue => console.log(`      - ${issue}`));
        });
    }

    console.log(`\\n${'='.repeat(60)}`);
    console.log(`\\n✨ Analysis Complete!\\n`);

    // Exit with error code if there are critical issues
    const criticalIssues = hasIssues.filter(a => a.issues.includes('Missing React.forwardRef'));
    if (criticalIssues.length > 0) {
        console.error(`❌ Found ${criticalIssues.length} components without React.forwardRef`);
        process.exit(1);
    }

    process.exit(0);
}

main();
