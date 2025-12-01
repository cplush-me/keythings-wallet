const path = require('path');

const js = require('@eslint/js');
const globals = require('globals');
const tsParser = require('@typescript-eslint/parser');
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
      ...globals.webextensions
    }
  }
};
async function getConfig() {
  const { default: keetaConfig } = await import('@keetanetwork/eslint-config-typescript');

  return[
    {
      ignores: [
        'dist/**',
        'node_modules/**',
        'packages/wallet-core/dist/**',
        'packages/wallet-core/node_modules/**',
        'packages/wallet-core/**',
        'vite.config.ts',
        'tests/**'
      ]
    },
    ...keetaConfig,
    // Override shared config stylistic rules for all TS/JS files
    {
      files: ['**/*.{ts,tsx,js,cjs,mjs}'],
      rules: {
        'no-console': ['error'],
        '@stylistic/indent': 'off',
        '@stylistic/comma-dangle': ['error', 'never'],
        '@stylistic/keyword-spacing': ['error', { before: true, after: true, overrides: { return: { after: false }, throw: { after: false }}}],
        '@stylistic/space-before-function-paren': ['error', { anonymous: 'never', named: 'never', asyncArrow: 'always' }],
        'spaced-comment': 'error',
        'no-trailing-spaces': 'error',
        'space-in-parens': ['error', 'never'],
        curly: ['error', 'multi-line'],
        'return-parens/return-parens': 'off'
      }
    },
    baseConfig,
    // Override shared config TS/TSX rules (must come after keetaConfig and baseConfig where plugin is defined)
    {
      files: ['**/*.{ts,tsx}'],
      rules: {
        // Disable the base rule; rely on @keetanetwork/eslint-config-typescript for @typescript-eslint rules
        'no-unused-vars': 'off'
      }
    },
    // Relax unused-vars checks in type declaration files (base rule only)
    {
      files: ['**/*.d.ts'],
      rules: {
        'no-unused-vars': 'off'
      }
    },
    // Override for Vite config (node env + TS parser)
    {
      files: ['vite.config.ts'],
      languageOptions: {
        parser: tsParser,
        parserOptions: {
          ecmaVersion: 'latest',
          sourceType: 'module',
          project: false
        },
        globals: {
          ...globals.node
        }
      }
    },
    // Package manifest override: relax controlled version rule here
    {
      files: ['package.json'],
      rules: {
        'package-json-dependencies/controlled-versions': 'off'
      }
    },
    // Allow console usage for tooling/debug scripts
    {
      files: ['scripts/**/*.{js,cjs,mjs}'],
      rules: {
        'no-console': 'off'
      }
    },
    // Background handler rewires console for token debug interception
    {
      files: ['src/background/wallet-provider-handler.ts'],
      rules: {
        'no-console': 'off'
      }
    },
    // Secure logger relies on console plumbing by design
    {
      files: ['src/lib/secure-logger.ts'],
      rules: {
        'no-console': 'off'
      }
    },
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
            path.join(__dirname, 'tsconfig.eslint.json')
          ],
          tsconfigRootDir: __dirname
        },
        globals: {
          ...globals.browser,
          ...globals.node,
          ...globals.webextensions
        }
      },
      plugins: {
        react: reactPlugin,
        'react-hooks': reactHooksPlugin,
        'jsx-a11y': jsxA11yPlugin
      },
      settings: {
        react: {
          version: 'detect'
        }
      },
      rules: {
        // Relax assertions/unsafe-any rules to match existing codebase usage patterns
        '@typescript-eslint/consistent-type-assertions': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-argument': 'off',
        '@typescript-eslint/no-unsafe-return': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-call': 'off',
        '@typescript-eslint/no-redundant-type-constituents': 'off',
        // React rules
        'no-restricted-imports': [
          'error',
          {
            paths: [
              {
                name: '~/styles/ui-primitives.css',
                message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.'
              },
              {
                name: '../../styles/ui-primitives.css',
                message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.'
              },
              {
                name: '../styles/ui-primitives.css',
                message: 'Import UI primitives via ~/components/ui/styles.css; do not pull ui-primitives.css directly from feature code.'
              }
            ],
            patterns: [
              {
                group: ['react-bootstrap', 'bootstrap', '@mui/*', '@material-ui/*', 'antd', '@chakra-ui/*', '@nextui-org/*'],
                message: 'Use shared primitives from ~/components/ui instead of third-party UI kits.'
              },
              {
                group: ['~/components/**'],
                importNames: ['*'],
                message: 'Import shared primitives from ~/components/ui. Feature-scoped components should live under src/popup/components/** and be imported relatively.'
              }
            ]
          }
        ],
        // Prevent JSON.parse without Zod validation - use safeParseJson() instead
        'no-restricted-syntax': [
          'error',
          {
            selector: 'CallExpression[callee.object.name="JSON"][callee.property.name="parse"]',
            message: 'Direct JSON.parse() is not allowed. Use safeParseJson() with Zod schema validation for runtime type safety. See AGENTS.md for guidelines.'
          },
          {
            selector: 'JSXElement OpeningElement[name.name="button"]',
            message: 'Use shared Button from ~/components/ui instead of raw <button> in src/popup/**'
          },
          {
            selector: 'JSXElement OpeningElement[name.name="input"]',
            message: 'Use shared Input from ~/components/ui instead of raw <input> in src/popup/**'
          },
          {
            selector: 'JSXElement OpeningElement[name.name="textarea"]',
            message: 'Use shared Textarea from ~/components/ui instead of raw <textarea> in src/popup/**'
          },
          {
            selector: 'Literal[value=/var\\(--/]',
            message: 'Use Tailwind token utilities (text-text, bg-surface, etc.) instead of inline var(...) strings in JSX.'
          }
        ]
      }
    },
    // Package manifest override: relax controlled version rule here
    {
      files: ['package.json'],
      rules: {
        'package-json-dependencies/controlled-versions': 'off'
      }
    }
  ];
}

module.exports = getConfig();
