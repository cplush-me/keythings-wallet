const fs = require('fs');
const content = fs.readFileSync('lint_extension.json', 'utf8');
const data = JSON.parse(content.trim());
data.filter(f => f.errorCount > 0).forEach(f => {
    f.messages.filter(m => m.severity === 2 && m.ruleId === '@typescript-eslint/consistent-type-assertions').forEach(m => {
        console.log(`${f.filePath}:${m.line}:${m.column}`);
    });
});
