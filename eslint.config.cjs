const path = require('path');

const js = require('@eslint/js');
const globals = require('globals');
const tsParser = require('@typescript-eslint/parser');
const tsPlugin = require('@typescript-eslint/eslint-plugin');
const reactPlugin = require('eslint-plugin-react');
const reactHooksPlugin = require('eslint-plugin-react-hooks');
const jsxA11yPlugin = require('eslint-plugin-jsx-a11y');

const baseConfig = {
  ...js.configs.recommended,
  languageOptions: {
    ...js.configs.recommended.languageOptions,
    globals: {
      ...js.configs.recommended.languageOptions?.globals,
      ...globals.browser,
      ...globals.node,
      ...globals.webextensions,
    },
  },
};

module.exports = [
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  baseConfig,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        project: [
          path.join(__dirname, 'tsconfig.json'),
          path.join(__dirname, 'tsconfig.eslint.json'),
        ],
        tsconfigRootDir: __dirname,
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.webextensions,
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      'jsx-a11y': jsxA11yPlugin,
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
    rules: {
      'react/react-in-jsx-scope': 'off',
      'react/jsx-uses-react': 'off',
      'react/prop-types': 'off',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      'no-console': [
        'error',
        { allow: ['warn', 'error', 'debug'] },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '~/styles/ui-primitives.css',
              message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.',
            },
            {
              name: '../../styles/ui-primitives.css',
              message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.',
            },
            {
              name: '../styles/ui-primitives.css',
              message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.',
            },
          ],
          patterns: [
            {
              group: ['react-bootstrap', 'bootstrap', '@mui/*', '@material-ui/*', 'antd', '@chakra-ui/*', '@nextui-org/*'],
              message: 'Use shared primitives from ~/components/ui instead of third-party UI kits.',
            },
            {
              group: ['~/components/**'],
              importNames: ['*'],
              message: 'Import shared primitives from ~/components/ui. Feature-scoped components should live under src/popup/components/** and be imported relatively.',
            },
          ],
        },
      ],
      // Prevent JSON.parse without Zod validation - use safeParseJson() instead
      'no-restricted-syntax': [
        'error',
        {
          selector: 'CallExpression[callee.object.name="JSON"][callee.property.name="parse"]',
          message: 'Direct JSON.parse() is not allowed. Use safeParseJson() with Zod schema validation for runtime type safety. See AGENTS.md for guidelines.',
        },
        {
          selector: 'JSXElement OpeningElement[name.name="button"]',
          message: 'Use shared Button from ~/components/ui instead of raw <button> in src/popup/**',
        },
        {
          selector: 'JSXElement OpeningElement[name.name="input"]',
          message: 'Use shared Input from ~/components/ui instead of raw <input> in src/popup/**',
        },
        {
          selector: 'JSXElement OpeningElement[name.name="textarea"]',
          message: 'Use shared Textarea from ~/components/ui instead of raw <textarea> in src/popup/**',
        },
        {
          selector: 'Literal[value=/var\\(--/]',
          message: 'Use Tailwind token utilities (text-text, bg-surface, etc.) instead of inline var(...) strings in JSX.',
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/popup/Certificates.tsx'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
];
