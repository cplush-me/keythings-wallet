const fs = require('fs');
const content = fs.readFileSync('lint_results.json', 'utf16le');
const data = JSON.parse(content.trim());
data.filter(f => f.errorCount > 0).forEach(f => {
    console.log(f.filePath);
    f.messages.filter(m => m.severity === 2).forEach(m => {
        console.log(`  ${m.line}:${m.column} ${m.ruleId}: ${m.message}`);
    });
});
