import fc from 'fast-check';

import { normaliseCapabilityTokens } from '../../../apps/extension/src/inpage/capability-token-utils';
import { getTokenPermissionSummary } from '../../../apps/extension/src/features/tokens/model/token-permissions';
import { loadWallets } from '../../../apps/extension/src/lib/wallet-store';

interface TestResult {
	area: string;
	name: string;
	status: 'pass' | 'fail';
	details?: string;
}

const results: TestResult[] = [];

const recordResult = (result: TestResult) => {
	results.push(result);
	const prefix = result.status === 'pass' ? '\u2705' : '\u274c';
	const summary = `${prefix} [${result.area}] ${result.name}`;
	if (result.status === 'pass') {
		console.log(summary);
	} else {
		console.error(summary);
		if (result.details) {
			console.error(`    ${result.details}`);
		}
	}
};

const runProperty = async (
	area: string,
	name: string,
	property: fc.IAsyncProperty<unknown> | fc.IProperty<unknown>,
	options: fc.Parameters<unknown> = {}
): Promise<void> => {
	try {
		await fc.assert(property, { numRuns: 300, ...options });
		recordResult({ area, name, status: 'pass' });
	} catch (error) {
		recordResult({
			area,
			name,
			status: 'fail',
			details: error instanceof Error ? error.message : String(error)
		});
	}
};

await runProperty(
	'Connect Wallet',
	'Ignore capability tokens with invalid expiration',
	fc.property(
		fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }).map((value) => value >>> 0),
		fc.anything().filter((value) => typeof value !== 'number' && value !== null),
		(grantedAt, invalidExpiry) => {
			const tokens = normaliseCapabilityTokens([
				{ capability: 'read', token: ' abc ', grantedAt, expiresAt: invalidExpiry }
			]);
			return(tokens.length === 0);
		}
	)
);

await runProperty(
	'Connect Wallet',
	'Preserve valid capability tokens',
	fc.property(
		fc.constantFrom<'read' | 'sign' | 'transact'>('read', 'sign', 'transact'),
		fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }).map((value) => value >>> 0),
		fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }).map((value) => value >>> 0),
		(capability, grantedAt, offset) => {
			const now = grantedAt;
			const expiresAt = grantedAt + offset + 1;
			const tokens = normaliseCapabilityTokens(
				[
					{ capability, token: 'token-value', grantedAt, expiresAt }
				],
				{ now: () => now }
			);
			return(tokens.length === 1 && tokens[0].capability === capability && tokens[0].expiresAt === expiresAt);
		}
	)
);

const nonMatchingAclArb = fc.record({
	principal: fc.constant({
		publicKeyString: 'other-account'
	}),
	permissions: fc.constant({ base: { flags: ['OWNER'] }})
});

await runProperty(
	'Connect Wallet',
	'Handle malformed permission flags',
	fc.asyncProperty(fc.array(nonMatchingAclArb, { maxLength: 3 }), async (others) => {
		const accountAddress = 'keeta-account';
		const malformedAcl = {
			principal: { publicKeyString: { get: () => accountAddress }},
			permissions: { base: { flags: { unexpected: true }}}
		};

		const client = {
			listACLsByEntity: async () => [...others, malformedAcl]
		};

		const token = {
			publicKeyString: { get: () => 'token-account' }
		};

		const isClient = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof getTokenPermissionSummary>[0]['client'] => true;
		const isToken = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof getTokenPermissionSummary>[0]['token'] => true;

		if (isClient(client) && isToken(token)) {
			const summary = await getTokenPermissionSummary({
				client,
				token,
				accountAddress
			});

			return (!summary.hasPermissions && summary.permissions.length === 0);
		}
		return (false);
	})
);

const validPermissionFlagArb = fc.array(
	fc.constantFrom(
		'ACCESS',
		'OWNER',
		'ADMIN',
		'UPDATE_INFO',
		'SEND_ON_BEHALF',
		'TOKEN_ADMIN_CREATE',
		'TOKEN_ADMIN_SUPPLY'
	),
	{ minLength: 1, maxLength: 5 }
);

await runProperty(
	'Connect Wallet',
	'Preserve valid permission summaries',
	fc.asyncProperty(
		fc.array(nonMatchingAclArb, { maxLength: 3 }),
		validPermissionFlagArb,
		async (others, flags) => {
			const accountAddress = 'keeta-account';
			const matchingAcl = {
				principal: { publicKeyString: accountAddress },
				permissions: { base: { flags }}
			};

			const client = {
				listACLsByEntity: async () => [...others, matchingAcl]
			};

			const token = {
				publicKeyString: { get: () => 'token-account' }
			};

			const isClient = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof getTokenPermissionSummary>[0]['client'] => true;
			const isToken = (_ignoreValue: unknown): _ignoreValue is Parameters<typeof getTokenPermissionSummary>[0]['token'] => true;

			if (isClient(client) && isToken(token)) {
				const summary = await getTokenPermissionSummary({
					client,
					token,
					accountAddress
				});

				return (summary.hasPermissions &&
					summary.permissions.every((flag: unknown) => typeof flag === 'string') &&
					summary.permissions.length === flags.length);
			}
			return (false);
		}
	)
);

const walletListEntryArb = fc.oneof(
	fc.record(
		{
			id: fc.string({ minLength: 0, maxLength: 12 }),
			name: fc.string({ minLength: 0, maxLength: 12 }),
			address: fc.string({ minLength: 0, maxLength: 64 }),
			network: fc.oneof(fc.string({ minLength: 0, maxLength: 12 }), fc.constant(null), fc.constant(undefined))
		}
	),
	fc.anything()
);

await runProperty(
	'Storage',
	'Wallet loader sanitises stored entries',
	fc.asyncProperty(fc.array(walletListEntryArb, { maxLength: 6 }), async (storedEntries) => {
		const originalChrome = globalThis.chrome;

		const fakeStorage = {
			async get() {
				const result: { [key: string]: unknown } = {};
				result['keeta.wallets.v1'] = storedEntries;
				return (result);
			}
		};

		const mockChrome = {
			storage: { local: fakeStorage }
		};

		const isChrome = (_ignoreValue: unknown): _ignoreValue is typeof chrome => true;
		if (isChrome(mockChrome)) {
			Reflect.set(globalThis, 'chrome', mockChrome);
		}

		try {
			const wallets = await loadWallets();
			return (wallets.every((wallet) => {
				const isWallet = (v: unknown): v is { id: string; name: string; address: string } =>
					typeof v === 'object' && v !== null && 'id' in v && 'name' in v && 'address' in v;

				if (isWallet(wallet)) {
					return (typeof wallet.id === 'string' &&
						wallet.id.length > 0 &&
						typeof wallet.name === 'string' &&
						wallet.name.length > 0 &&
						typeof wallet.address === 'string' &&
						wallet.address.length > 0);
				}
				return (false);
			}));
		} finally {
			Reflect.set(globalThis, 'chrome', originalChrome);
		}
	})
);

const failures = results.filter((result) => result.status === 'fail');

if (failures.length > 0) {
	console.error('\nProperty-based testing detected potential issues.');
	process.exitCode = 1;
} else {
	console.log('\nAll property-based tests passed.');
}
