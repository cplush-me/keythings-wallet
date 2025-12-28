import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';
import stylistic from '@stylistic/eslint-plugin';
import packageJsonDependencies from 'eslint-plugin-package-json-dependencies';

// Import local rules
import returnParensRule from '../tools/eslint-rules/eslint-enforce-return-parens.mjs';
import preferBigIntLiteralRule from '../tools/eslint-rules/eslint-enforce-bigint-literal.mjs';

// Construct plugins with local rules
const returnParensPlugin = {
	rules: {
		'return-parens': returnParensRule
	}
};

const preferBigIntLiteralPlugin = {
	rules: {
		'prefer-bigint-literal': preferBigIntLiteralRule
	}
};

export default [
	{
		...eslint.configs.recommended,
		files: ['**/*.{ts,tsx}', '**/*.{js,cjs,mjs}'],
		plugins: {
			['@stylistic']: stylistic
		},
		rules: {
			// @stylistic rules
			'@stylistic/comma-dangle': ['error', 'never'],
			'@stylistic/indent': ['error', 'tab'],
			'@stylistic/lines-between-class-members': ['error', 'always', {
				'exceptAfterSingleLine': true
			}],
			'@stylistic/object-curly-spacing': ['error', 'always', {
				'objectsInObjects': false
			}],
			'@stylistic/space-before-function-paren': ['error', {
				'anonymous': 'never',
				'named': 'never',
				'asyncArrow': 'always'
			}]
		}
	},
	...tseslint.config({
		files: ['**/*.ts'],
		extends: [
			eslint.configs.recommended,
			...tseslint.configs.strictTypeChecked,
			...tseslint.configs.stylisticTypeChecked
		],
		plugins: {
			['prefer-bigint-literal']: preferBigIntLiteralPlugin,
			['return-parens']: returnParensPlugin,
			['@stylistic']: stylistic
		},
		languageOptions: {
			parserOptions: {
				project: [
					'tsconfig.eslint.json',
					'tsconfig.json',
					'tsconfig.app.json',
					'apps/mobile/tsconfig.json',
					'packages/mobile-ui/tsconfig.json',
					'packages/wallet-core/tsconfig.eslint.json',
					'packages/wallet-core/tsconfig.tests.json'
				],
				tsconfigRootDir: process.cwd()
			}
		},
		rules: {
			/*
			* This rule (from @typescript-eslint/recommended-type-checked)
			* has no good alternative syntax, so we disable it
			*/
			"@typescript-eslint/no-for-in-array": 'off',

			/*
			* This rule (from @typescript-eslint/recommended-type-checked)
			* is not that useful because in most cases an async function is
			* created to satisfy an interface
			*/
			"@typescript-eslint/require-await": 'off',

			/*
			* This rule does doesn't add value for us because we already
			* require a comment describing why "@ts-" comments are used
			* so adding a linting rule just means we double up on it
			*/
			'@typescript-eslint/ban-ts-comment': 'off',

			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/no-inferrable-types': ['error', {
				'ignoreParameters': true
			}],
			'@typescript-eslint/no-unused-vars': ['error', {
				'argsIgnorePattern': '^_ignore'
			}],
			'@typescript-eslint/dot-notation': 'off',
			'@typescript-eslint/naming-convention': 'off',
			'@typescript-eslint/no-loop-func': 'off',
			'@typescript-eslint/return-await': ['error', 'always'],
			'@typescript-eslint/no-misused-promises': ['error', {
				'checksVoidReturn': false
			}],
			'curly': 'error',
			'spaced-comment': ['error', 'always', {
				'block': {
					'markers': ['*'],
					'balanced': true
				}
			}],
			// No spaces/tabs in end of line/empty line
			'no-trailing-spaces': 'error',
			'array-callback-return': 'error',
			'eol-last': ['error', 'always'],
			'space-in-parens': ['error', 'never'],
			'@typescript-eslint/array-type': ['error', {
				'default': 'array'
			}],
			'@typescript-eslint/consistent-indexed-object-style': ['error', 'index-signature'],
			'@typescript-eslint/prefer-enum-initializers': 'error',
			'@typescript-eslint/prefer-includes': 'error',
			'@typescript-eslint/prefer-string-starts-ends-with': 'error',
			'@typescript-eslint/no-use-before-define': 'error',
			'return-parens/return-parens': 'error',
			// Not compatible with ESLINT 9.x
			// '@getify/proper-arrows/this': 'error'
			'@typescript-eslint/consistent-type-definitions': 'off',
			// Allow 'as' assertions; the codebase uses them extensively for type narrowing
			'@typescript-eslint/consistent-type-assertions': ['error', {
				assertionStyle: 'as',
				objectLiteralTypeAssertions: 'allow'
			}],
			'@typescript-eslint/no-empty-function': ['error', {
				allow: [
					'arrowFunctions',
					'functions',
					'methods'
				]
			}],
			'@typescript-eslint/switch-exhaustiveness-check': ['error', {
				allowDefaultCaseForExhaustiveSwitch: true,
				considerDefaultExhaustiveForUnions: true,
				requireDefaultForNonUnion: false
			}],
			'@typescript-eslint/no-extraneous-class': ['error', {
				allowStaticOnly: true
			}],
			'@typescript-eslint/no-unnecessary-condition': 'off',
			'@typescript-eslint/prefer-regexp-exec': 'off',
			'@typescript-eslint/no-confusing-void-expression': 'off',
			'@typescript-eslint/restrict-template-expressions': 'off',
			'@typescript-eslint/no-unnecessary-type-arguments': 'off',
			'@typescript-eslint/no-unnecessary-type-parameters': 'off',
			'@typescript-eslint/prefer-promise-reject-errors': ['error', { allowEmptyReject: true }],
			'prefer-bigint-literal/prefer-bigint-literal': 'error',
			'@typescript-eslint/no-unused-expressions': 'off'
		}
	}),
	{
		files: ['package.json'],
		plugins: {
			['package-json-dependencies']: packageJsonDependencies
		},
		languageOptions: {
			parser: packageJsonDependencies,
			parserOptions: {
				extraFileExtensions: ['.json']
			}
		},
		rules: {
			'package-json-dependencies/controlled-versions': 'off',
			'package-json-dependencies/alphabetically-sorted-dependencies': 'error'
		}
	}
];
