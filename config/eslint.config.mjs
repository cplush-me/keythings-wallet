import path from 'node:path';
import { fileURLToPath } from 'node:url';

import globals from 'globals';
import tseslint from 'typescript-eslint';
import tsParser from '@typescript-eslint/parser';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import jsxA11yPlugin from 'eslint-plugin-jsx-a11y';
import keetaConfig from './keeta-eslint-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─────────────────────────────────────────────────────────────────────────────
// Shared Import Restriction Constants
// These are used across multiple file patterns to enforce consistent rules.
// ─────────────────────────────────────────────────────────────────────────────

const UI_PRIMITIVES_CSS_MESSAGE = 'Import UI primitives via @keythings/extension-ui/styles.css; do not pull ui-primitives.css directly from feature code.';

const RESTRICTED_UI_PRIMITIVES_PATHS = [
	{ name: '~/styles/ui-primitives.css', message: UI_PRIMITIVES_CSS_MESSAGE },
	{ name: '../../styles/ui-primitives.css', message: UI_PRIMITIVES_CSS_MESSAGE },
	{ name: '../styles/ui-primitives.css', message: UI_PRIMITIVES_CSS_MESSAGE }
];

const RESTRICTED_SDK_PATHS = (context) => [
	{
		name: '@keetanetwork/keetanet-client',
		message: `${context} must not import the Keeta SDK directly. Import from ~/lib/platform/keetanet-client (or use @keetanetwork/wallet-core) instead.`
	},
	{
		name: '@keetanetwork/anchor',
		message: `${context} must not import privileged Keeta SDK helpers directly. Import from ~/lib/platform/keeta-anchor (or use @keetanetwork/wallet-core) instead.`
	}
];

const RESTRICTED_THIRD_PARTY_UI_PATTERNS = [
	{
		group: [
			'react-bootstrap',
			'bootstrap',
			'@mui/*',
			'@material-ui/*',
			'antd',
			'@chakra-ui/*',
			'@nextui-org/*'
		],
		message: 'Use shared primitives from @keythings/extension-ui instead of third-party UI kits.'
	},
	{
		group: ['~/components/shadcn/**'],
		importNames: ['*'],
		message: 'Import shared primitives from @keythings/extension-ui.'
	}
];

const RESTRICTED_SDK_PATTERNS = (context) => [
	{
		group: ['@keetanetwork/keetanet-client/*', '@keetanetwork/keetanet-client/**'],
		message: `${context} must not import Keeta SDK subpaths directly. Import from ~/lib/platform/keetanet-client (or use @keetanetwork/wallet-core) instead.`
	},
	{
		group: ['@keetanetwork/anchor/*', '@keetanetwork/anchor/**'],
		message: `${context} must not import privileged Keeta SDK helper subpaths directly. Import from ~/lib/platform/keeta-anchor (or use @keetanetwork/wallet-core) instead.`
	}
];

const baseConfig = {
	languageOptions: {
		globals: {
			...globals.browser,
			...globals.node,
			...globals.webextensions
		},
		parserOptions: {
			ecmaVersion: 'latest',
			sourceType: 'module',
			project: [
				'../tsconfig.eslint.json',
				'../tsconfig.json',
				'../tsconfig.app.json',
				'../apps/mobile/tsconfig.json',
				'../packages/mobile-ui/tsconfig.json',
				'../packages/wallet-core/tsconfig.eslint.json',
				'../packages/wallet-core/tsconfig.tests.json',
				'../packages/extension-ui/tsconfig.json',
				'../packages/asn1-napi-rs/tsconfig.json'
			],
			tsconfigRootDir: __dirname
		}
	}
};

export default [
	{
		ignores: [
			'dist/**',
			'apps/extension/dist/**',
			'apps/docs/**',
			'node_modules/**',
			'packages/wallet-core/dist/**'
		]
	},
	...keetaConfig,
	baseConfig,
	{
		files: ['**/*.{ts,tsx,js,cjs,mjs}'],
		plugins: {
			'@typescript-eslint': tseslint.plugin
		},
		rules: {
			'no-console': ['error'],
			'no-restricted-syntax': [
				'error',
				{
					selector:
						'CallExpression[callee.object.name="JSON"][callee.property.name="parse"]',
					message:
						'Direct JSON.parse() is not allowed. Use safeParseJson() with Zod schema validation for runtime type safety. See AGENTS.md for guidelines.'
				}
			]
			// Note: consistent-type-assertions is defined in keeta-eslint-config.mjs
			// and should not be overridden here
		}
	},
	{
		files: ['**/*.d.ts'],
		rules: {
			'no-unused-vars': 'off'
		}
	},
	{
		files: ['tests/**/*.{ts,tsx}', '**/*.test.{ts,tsx}', '**/*.spec.{ts,tsx}', '**/*/benchmark/*.ts'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [
					path.join(__dirname, '..', 'tsconfig.eslint.json'),
					path.join(__dirname, '..', 'packages/wallet-core/tsconfig.tests.json'),
					path.join(__dirname, '..', 'packages/asn1-napi-rs/tsconfig.json')
				],
				tsconfigRootDir: __dirname
			},
			globals: {
				...globals.node
			}
		},
		rules: {
			'no-console': 'off',
			'security/detect-object-injection': 'off',
			'@typescript-eslint/consistent-type-assertions': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-non-null-assertion': 'off',
			'@typescript-eslint/unbound-method': 'off'
		}
	},
	{
		files: ['tests/**/*.{js,cjs,mjs}'],
		languageOptions: {
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module'
			},
			globals: {
				...globals.node
			}
		},
		rules: {
			'no-console': 'off',
			'security/detect-object-injection': 'off'
		}
	},
	{
		files: ['apps/extension/src/**/*.{ts,tsx}'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [
					path.join(__dirname, '..', 'tsconfig.json'),
					path.join(__dirname, '..', 'tsconfig.eslint.json')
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
			'no-restricted-imports': [
				'error',
				{
					paths: [
						...RESTRICTED_SDK_PATHS('Extension code'),
						...RESTRICTED_UI_PRIMITIVES_PATHS
					],
					patterns: [
						...RESTRICTED_THIRD_PARTY_UI_PATTERNS,
						...RESTRICTED_SDK_PATTERNS('Extension code')
					]
				}
			],
			'no-restricted-syntax': [
				'error',
				{
					selector: 'JSXElement OpeningElement[name.name="button"]',
					message:
						'Use shared Button from @keythings/extension-ui instead of raw <button> in src/popup/**'
				},
				{
					selector: 'JSXElement OpeningElement[name.name="input"]',
					message:
						'Use shared Input from @keythings/extension-ui instead of raw <input> in src/popup/**'
				},
				{
					selector: 'JSXElement OpeningElement[name.name="textarea"]',
					message:
						'Use shared Textarea from @keythings/extension-ui instead of raw <textarea> in src/popup/**'
				},
				{
					selector: 'Literal[value=/var\\(--/]',
					message:
						'Use Tailwind token utilities (text-text, bg-surface, etc.) instead of inline var(...) strings in JSX.'
				}
			]
		}
	},
	{
		files: [
			'apps/extension/src/lib/platform/**/*.{ts,tsx}',
			'apps/extension/src/background/**/*.{ts,tsx}'
		],
		rules: {
			'no-restricted-imports': 'off',
			// Disable unsafe assignment rules for Effect TS error handling patterns
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off'
		}
	},
	{
		files: [
			'apps/extension/src/popup/**/*.{ts,tsx}',
			'apps/extension/src/offscreen/**/*.{ts,tsx}',
			'packages/extension-ui/**/*.{ts,tsx}'
		],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [
						...RESTRICTED_UI_PRIMITIVES_PATHS,
						...RESTRICTED_SDK_PATHS('UI surfaces')
					],
					patterns: [
						...RESTRICTED_THIRD_PARTY_UI_PATTERNS,
						...RESTRICTED_SDK_PATTERNS('UI surfaces')
					]
				}
			]
		}
	},
	{
		files: ['apps/extension/src/**/*.{ts,tsx}'],
		rules: {
			// Disable unsafe assignment rules for Effect TS error handling patterns
			// Effect TS's error channel is designed to handle errors safely
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	},
	{
		files: ['apps/extension/src/features/history/model/optimistic-history.ts'],
		rules: {
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: ['apps/mobile/**/*.{ts,tsx}'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [path.join(__dirname, '..', 'apps/mobile/tsconfig.json')],
				tsconfigRootDir: __dirname
			},
			globals: {
				...globals.browser,
				...globals.node
			}
		},
		rules: {
			'@stylistic/comma-dangle': 'off',
			'@stylistic/indent': 'off',
			'return-parens/return-parens': 'off',
			'@typescript-eslint/consistent-indexed-object-style': 'off',
			'@typescript-eslint/return-await': 'off',
			'spaced-comment': 'off',
			// Disable unsafe assignment rules for Effect TS error handling patterns
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	},
	{
		files: ['apps/mobile/**/*.{js,jsx}'],
		languageOptions: {
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				ecmaFeatures: {
					jsx: true
				}
			},
			globals: {
				...globals.browser,
				...globals.node
			}
		},
		rules: {
			'@stylistic/indent': 'off'
		}
	},
	{
		files: ['packages/extension-ui/**/*.{ts,tsx}'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [path.join(__dirname, '..', 'packages/extension-ui/tsconfig.json')],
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
		}
	},
	{
		files: ['packages/mobile-ui/**/*.{ts,tsx}'],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [path.join(__dirname, '..', 'packages/mobile-ui/tsconfig.json')],
				tsconfigRootDir: __dirname
			},
			globals: {
				...globals.node
			}
		}
	},
	{
		files: [
			'packages/wallet-core/tests/**/*.{ts,tsx}',
			'packages/wallet-core/vitest.config.ts'
		],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: [
					path.join(__dirname, '..', 'packages/wallet-core/tsconfig.tests.json')
				],
				tsconfigRootDir: __dirname
			},
			globals: {
				...globals.node
			}
		}
	},
	{
		files: ['packages/asn1-napi-rs/**/*.ts'],
		rules: {
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-base-to-string': 'off',
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: ['apps/extension/src/lib/safe-json.ts'],
		rules: {
			'no-restricted-syntax': 'off'
		}
	},
	{
		files: ['apps/extension/src/features/history/model/optimistic-history.ts'],
		rules: {
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: ['apps/extension/src/**/*.{ts,tsx}'],
		rules: {
			// Disable unsafe assignment rules for Effect TS error handling patterns
			// Effect TS's error channel is designed to handle errors safely
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	},
	{
		files: ['apps/extension/src/features/history/model/optimistic-history.ts'],
		rules: {
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: [
			'apps/extension/src/lib/contacts.ts',
			'apps/extension/src/lib/history-normalization.ts',
			'apps/extension/src/lib/keeta-account-types.ts',
			'apps/extension/src/lib/keeta-amount-utils.ts',
			'apps/extension/src/lib/approved-accounts.ts',
			'apps/extension/src/lib/blocked-accounts.ts',
			'apps/extension/src/inpage/inpage-provider.ts'
		],
		rules: {
			// Disable unsafe assignment rules for Effect TS error handling patterns
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	},
	{
		files: [
			'apps/extension/src/features/**/*.{ts,tsx}',
			'apps/extension/src/lib/messaging-cache-effect.ts',
			'apps/extension/src/lib/messaging-service-effect.ts'
		],
		rules: {
			// Disable unsafe assignment rules for Effect TS error handling patterns
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off'
		}
	},
	{
		files: [
			'apps/extension/src/background/handlers/**/*.{ts,tsx}',
			'apps/extension/src/background/messaging-controller.ts',
			'apps/extension/src/background/session-controller.ts',
			'apps/extension/src/background/user-client-registry.ts',
			'apps/extension/src/background/wallet-provider-handler.ts'
		],
		rules: {
			// Disable unsafe assignment rules for Effect TS error handling patterns
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	},
	{
		files: ['packages/wallet-core/src/profile/profile.ts'],
		rules: {
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: ['packages/wallet-core/src/utils/safe-json.ts'],
		rules: {
			'no-restricted-syntax': 'off',
			'@typescript-eslint/consistent-type-assertions': 'off'
		}
	},
	{
		files: ['packages/wallet-core/src/intents/builder-plan.ts'],
		rules: {
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-unnecessary-type-assertion': 'off',
			'@typescript-eslint/consistent-type-assertions': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off'
		}
	},
	{
		files: ['apps/mobile/lib/safe-json.ts'],
		rules: {
			'no-restricted-syntax': 'off'
		}
	},
	{
		files: ['tools/**/*.{js,cjs,mjs,ts}'],
		rules: {
			'no-console': 'off'
		}
	},
	{
		files: [
			'apps/extension/src/background/wallet-provider-handler.ts',
			'apps/extension/src/lib/secure-logger.ts'
		],
		rules: {
			'no-console': 'off'
		}
	},
	{
		files: [
			'packages/wallet-core/src/**/*.{ts,tsx}',
			'packages/wallet-core/examples/**/*.{ts,tsx}'
		],
		languageOptions: {
			parser: tsParser,
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module',
				project: path.join(
					__dirname,
					'..',
					'packages/wallet-core/tsconfig.eslint.json'
				),
				tsconfigRootDir: __dirname
			},
			globals: {
				...globals.node
			}
		},
		rules: {
			'no-console': ['error', { allow: ['warn', 'error'] }]
		}
	},
	{
		files: ['packages/wallet-core/examples/node-host/index.ts'],
		rules: {
			'no-console': 'off',
			'no-restricted-syntax': 'off',
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-dynamic-delete': 'off',
			'@typescript-eslint/use-unknown-in-catch-callback-variable': 'off'
		}
	},
	{
		files: [
			'tests/validation/check-bundle-size.js',
			'tests/validation/validate-manifest.js',
			'tests/security/tools/run-penetration-suite.mjs',
			'tests/tools/test-fx-resolver.mjs'
		],
		languageOptions: {
			parserOptions: {
				ecmaVersion: 'latest',
				sourceType: 'module'
			}
		},
		rules: {
			'no-restricted-syntax': 'off'
		}
	},
	{
		files: ['tools/scripts/audit-dependencies.ts'],
		rules: {
			// Disable unsafe assignment rules for Zod schema inference
			'@typescript-eslint/no-unsafe-assignment': 'off',
			'@typescript-eslint/no-unsafe-return': 'off',
			'@typescript-eslint/no-unsafe-member-access': 'off',
			'@typescript-eslint/no-unsafe-call': 'off',
			'@typescript-eslint/no-unsafe-argument': 'off',
			'@typescript-eslint/no-redundant-type-constituents': 'off'
		}
	}
];
