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
async function getConfig() {
  const { default: keetaConfig } = await import('@keetanetwork/eslint-config-typescript');

  return [
    {
      ignores: ['dist/**', 'node_modules/**'],
    },
    ...keetaConfig,
    // Override shared config stylistic rules for all TS/JS files
    {
      files: ['**/*.{ts,tsx,js,cjs,mjs}'],
      rules: {
        '@stylistic/indent': 'off',
        // '@stylistic/comma-dangle': 'off',
        // '@stylistic/keyword-spacing': 'off',
        // '@stylistic/object-curly-spacing': 'off',
        // '@stylistic/lines-between-class-members': 'off',
        // '@stylistic/space-before-function-paren': 'off',
        // 'spaced-comment': 'off',
        // 'eol-last': 'off',
        // 'no-trailing-spaces': 'off',
        // 'space-in-parens': 'off',
        // 'curly': 'off',
        // 'return-parens/return-parens': 'off',
        // 'prefer-bigint-literal/prefer-bigint-literal': 'off',
        // 'array-callback-return': 'off',
      },
    },
    // Override shared config TS rules (must come after keetaConfig where plugin is defined)
    {
      files: ['**/*.ts'],
      rules: {
        // '@typescript-eslint/consistent-indexed-object-style': 'off',
        '@typescript-eslint/consistent-type-assertions': 'off',
        // '@typescript-eslint/consistent-type-imports': 'off',
        // '@typescript-eslint/no-floating-promises': 'off',
        // '@typescript-eslint/prefer-promise-reject-errors': 'off',
        // '@typescript-eslint/no-misused-promises': 'off',
        // '@typescript-eslint/restrict-template-expressions': 'off',
        // '@typescript-eslint/no-unsafe-argument': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-call': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        // '@typescript-eslint/no-unsafe-return': 'off',
        // '@typescript-eslint/no-use-before-define': 'off',
        // '@typescript-eslint/no-unnecessary-type-assertion': 'off',
        // '@typescript-eslint/no-deprecated': 'off',
        // '@typescript-eslint/array-type': 'off',
        '@typescript-eslint/only-throw-error': 'off',
        // '@typescript-eslint/no-inferrable-types': 'off',
        // '@typescript-eslint/return-await': 'off',
        // '@typescript-eslint/prefer-nullish-coalescing': 'off',
        // '@typescript-eslint/prefer-optional-chain': 'off',
        // '@typescript-eslint/use-unknown-in-catch-callback-variable': 'off',
        // '@typescript-eslint/no-redundant-type-constituents': 'off',
        // '@typescript-eslint/no-base-to-string': 'off',
        // '@typescript-eslint/no-invalid-void-type': 'off',
        // '@typescript-eslint/no-duplicate-type-constituents': 'off',
        // '@typescript-eslint/await-thenable': 'off',
        // '@typescript-eslint/no-unnecessary-boolean-literal-compare': 'off',
        // '@typescript-eslint/prefer-includes': 'off',
        // '@typescript-eslint/prefer-string-starts-ends-with': 'off',
        // '@typescript-eslint/switch-exhaustiveness-check': 'off',
        // '@typescript-eslint/no-extraneous-class': 'off',
        // '@typescript-eslint/no-empty-function': 'off',
        // '@typescript-eslint/no-dynamic-delete': 'off',
        // '@typescript-eslint/non-nullable-type-assertion-style': 'off',
        // '@typescript-eslint/unbound-method': 'off',
        // '@typescript-eslint/no-non-null-assertion': 'off',
        // '@typescript-eslint/consistent-generic-constructors': 'off',
        '@typescript-eslint/no-unused-vars': ['error', {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        }],
        // '@typescript-eslint/restrict-plus-operands': 'off',
      },
    },
    baseConfig,
    // React/JSX config for src files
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
        // React rules
        'react/react-in-jsx-scope': 'off',
        'react/jsx-uses-react': 'off',
        'react/prop-types': 'off',
        'no-unused-vars': 'off',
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
}

module.exports = getConfig();
