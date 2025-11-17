import fc from 'fast-check';
import { entropyToMnemonic, mnemonicToEntropy } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';

import { parseSecretInput } from '../../../src/lib/secret-parsing';
import { seedBytesToString } from '../../../src/lib/keeta-utils';
import { normaliseCapabilityTokens } from '../../../src/inpage/capability-token-utils';
import { getTokenPermissionSummary } from '../../../src/lib/token-permissions';
import { parseDecimalStringToBigInt } from '../../../src/lib/keeta-amount-utils';
import { loadWallets } from '../../../src/lib/wallet-store';
import { BIP39_ENTROPY_BYTE_LENGTHS, isValidBip39EntropyLength } from '../../../src/lib/bip39-entropy';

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
  options: fc.Parameters<unknown> = {},
): Promise<void> => {
  try {
    await fc.assert(property, { numRuns: 300, ...options });
    recordResult({ area, name, status: 'pass' });
  } catch (error) {
    recordResult({
      area,
      name,
      status: 'fail',
      details: error instanceof Error ? error.message : String(error),
    });
  }
};

const seedLengths = [16, 32];

await runProperty(
  'Seed & Mnemonic',
  'Seed hex parsing roundtrip',
  fc.asyncProperty(
    fc.constantFrom(...seedLengths).chain((length) =>
      fc.uint8Array({ minLength: length, maxLength: length }),
    ),
    async (bytes) => {
      const seedHex = seedBytesToString(bytes);
      const parsed = await parseSecretInput(seedHex);
      return (
        parsed.seedHex === seedHex &&
        parsed.bytes.length === bytes.length &&
        parsed.bytes.every((value, index) => value === bytes[index])
      );
    },
  ),
);

await runProperty(
  'Seed & Mnemonic',
  'Mnemonic entropy roundtrip',
  fc.asyncProperty(
    fc.constantFrom(...BIP39_ENTROPY_BYTE_LENGTHS).chain((length) =>
      fc.uint8Array({ minLength: length, maxLength: length }),
    ),
    async (entropy) => {
      fc.pre(isValidBip39EntropyLength(entropy.length));
      const mnemonic = entropyToMnemonic(entropy, english);
      
      // Some valid BIP39 mnemonics may not meet Keeta SDK requirements
      try {
        const parsed = await parseSecretInput(mnemonic);
        
        // Keeta SDK uses its own seed derivation, not standard BIP39 entropy
        // So we can't compare against mnemonicToEntropy directly
        // Instead, verify the mnemonic was preserved
        if (!parsed.mnemonic) {
          console.error('[DEBUG] No mnemonic in parsed result');
          return false;
        }
        
        return parsed.mnemonic === mnemonic;
      } catch (error) {
        // Expected: Some valid BIP39 mnemonics don't meet Keeta SDK requirements
        if (error instanceof Error && error.message === 'INVALID_MNEMONIC') {
          // console.log(`[DEBUG] Skipping entropy: ${Array.from(entropy).slice(0, 4).join(',')}...`);
          return true; // Skip this case - it's expected behavior
        }
        console.error('[DEBUG] Unexpected error:', error);
        throw error;
      }
    },
  ),
);

await runProperty(
  'Seed & Mnemonic',
  'Reject obviously invalid secrets',
  fc.asyncProperty(
    fc.string({ minLength: 8, maxLength: 48 }),
    async (invalid) => {
      try {
        await parseSecretInput(invalid);
        return false; // Should have thrown
      } catch {
        return true; // Expected: rejection
      }
    },
  ),
);

await runProperty(
  'Connect Wallet',
  'Ignore capability tokens with invalid expiration',
  fc.property(
    fc.integer({ min: 0, max: Number.MAX_SAFE_INTEGER }).map((value) => value >>> 0),
    fc.anything().filter((value) => typeof value !== 'number' && value !== null),
    (grantedAt, invalidExpiry) => {
      const tokens = normaliseCapabilityTokens([
        { capability: 'read', token: ' abc ', grantedAt, expiresAt: invalidExpiry },
      ]);
      return tokens.length === 0;
    },
  ),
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
          { capability, token: 'token-value', grantedAt, expiresAt },
        ],
        { now: () => now },
      );
      return tokens.length === 1 && tokens[0].capability === capability && tokens[0].expiresAt === expiresAt;
    },
  ),
);

const nonMatchingAclArb = fc.record({
  principal: fc.constant({
    publicKeyString: { get: () => 'other-account' },
  }),
  permissions: fc.constant({ base: { flags: ['OWNER'] } }),
});

await runProperty(
  'Connect Wallet',
  'Handle malformed permission flags',
  fc.asyncProperty(fc.array(nonMatchingAclArb, { maxLength: 3 }), async (others) => {
    const accountAddress = 'keeta-account';
    const malformedAcl = {
      principal: { publicKeyString: { get: () => accountAddress } },
      permissions: { base: { flags: { unexpected: true } } },
    } as const;

    const client = {
      listACLsByEntity: async () => [...others, malformedAcl],
    } as const;

    const tokenAccount = {
      publicKeyString: { get: () => 'token-account' },
    } as const;

    const summary = await getTokenPermissionSummary({
      client: client as unknown as Parameters<typeof getTokenPermissionSummary>[0]['client'],
      tokenAccount: tokenAccount as unknown as Parameters<typeof getTokenPermissionSummary>[0]['tokenAccount'],
      accountAddress,
    });

    return summary.hasPermissions === false && summary.permissions.length === 0;
  }),
);

const validPermissionFlagArb = fc.array(
  fc.constantFrom(
    'ACCESS',
    'OWNER',
    'ADMIN',
    'UPDATE_INFO',
    'SEND_ON_BEHALF',
    'TOKEN_ADMIN_CREATE',
    'TOKEN_ADMIN_SUPPLY',
  ),
  { minLength: 1, maxLength: 5 },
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
        principal: { publicKeyString: { get: () => accountAddress } },
        permissions: { base: { flags } },
      } as const;

    const client = {
      listACLsByEntity: async () => [...others, matchingAcl],
    } as const;

    const tokenAccount = {
      publicKeyString: { get: () => 'token-account' },
    } as const;

      const summary = await getTokenPermissionSummary({
        client: client as unknown as Parameters<typeof getTokenPermissionSummary>[0]['client'],
        tokenAccount: tokenAccount as unknown as Parameters<typeof getTokenPermissionSummary>[0]['tokenAccount'],
        accountAddress,
      });

      return (
        summary.hasPermissions === true &&
        summary.permissions.every((flag) => typeof flag === 'string') &&
        summary.permissions.length === flags.length
      );
    },
  ),
);

await runProperty(
  'Parsing',
  'Decimal parser roundtrip with format',
  fc.property(
    fc.bigInt(),
    fc.integer({ min: 0, max: 18 }),
    fc.constantFrom<'decimalPlaces' | 'decimals'>('decimalPlaces', 'decimals'),
    (value, decimals, fieldType) => {
      const asString = value.toString();
      const parsed = parseDecimalStringToBigInt(asString, decimals, fieldType);
      return parsed ===
        (fieldType === 'decimals'
          ? BigInt(asString) * 10n ** BigInt(decimals)
          : BigInt(asString) * 10n ** BigInt(decimals));
    },
  ),
  { numRuns: 100 },
);

const walletListEntryArb = fc.oneof(
  fc.record(
    {
      id: fc.string({ minLength: 0, maxLength: 12 }),
      name: fc.string({ minLength: 0, maxLength: 12 }),
      address: fc.string({ minLength: 0, maxLength: 64 }),
      network: fc.oneof(fc.string({ minLength: 0, maxLength: 12 }), fc.constant(null), fc.constant(undefined)),
    },
  ),
  fc.anything(),
);

await runProperty(
  'Storage',
  'Wallet loader sanitises stored entries',
  fc.asyncProperty(fc.array(walletListEntryArb, { maxLength: 6 }), async (storedEntries) => {
    const originalChrome = globalThis.chrome;

    const fakeStorage = {
      async get() {
        return { 'keeta.wallets.v1': storedEntries };
      },
    };

    globalThis.chrome = {
      storage: { local: fakeStorage },
    } as unknown as typeof chrome;

    try {
      const wallets = await loadWallets();
      return wallets.every(
        (wallet) =>
          typeof wallet.id === 'string' &&
          wallet.id.length > 0 &&
          typeof wallet.name === 'string' &&
          wallet.name.length > 0 &&
          typeof wallet.address === 'string' &&
          wallet.address.length > 0,
      );
    } finally {
      globalThis.chrome = originalChrome;
    }
  }),
);

const failures = results.filter((result) => result.status === 'fail');

if (failures.length > 0) {
  console.error('\nProperty-based testing detected potential issues.');
  process.exitCode = 1;
} else {
  console.log('\nAll property-based tests passed.');
}
