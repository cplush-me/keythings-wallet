import { randomBytes } from 'node:crypto';
import fc from 'fast-check';
import { entropyToMnemonic, mnemonicToEntropy, validateMnemonic } from '@scure/bip39';
import { wordlist as english } from '@scure/bip39/wordlists/english.js';

import { parseSecretInput } from '../../../apps/extension/src/lib/secret-parsing';
import { normaliseMnemonic, seedBytesToString } from '../../../apps/extension/src/lib/keeta-utils';
import {
  BIP39_ENTROPY_BYTE_LENGTHS,
  isValidBip39EntropyLength,
  type Bip39EntropyByteLength,
} from '../../../apps/extension/src/lib/bip39-entropy';

type Technique = 'property-based' | 'strategic' | 'dumb';

type FailureFinding = {
  technique: Technique;
  input: string;
  error: string;
  note?: string;
};

type TechniqueSummary = {
  technique: Technique;
  totalCases: number;
  failureCount: number;
  failures: FailureFinding[];
};

type Expectation = 'ok' | 'error' | 'any';

type ValidatorResult = { ok: boolean; message?: string };

type ParseValidator = (result: Awaited<ReturnType<typeof parseSecretInput>>) => ValidatorResult;

type ParseTestCase = {
  technique: Technique;
  input: string;
  note?: string;
  expectation?: Expectation;
  validator?: ParseValidator;
};

const makeSummary = (technique: Technique): TechniqueSummary => ({
  technique,
  totalCases: 0,
  failureCount: 0,
  failures: [],
});

const propertySummary = makeSummary('property-based');
const strategicSummary = makeSummary('strategic');
const dumbSummary = makeSummary('dumb');

const recordedFailures = new Set<string>();

const recordFailure = (summary: TechniqueSummary, failure: FailureFinding) => {
  summary.failureCount += 1;
  const key = `${failure.technique}|${failure.input}|${failure.error}`;
  if (!recordedFailures.has(key)) {
    recordedFailures.add(key);
    summary.failures.push(failure);
  }
};

const writeReport = async (path: string, data: string) => {
  const bun = globalThis.Bun;
  if (bun && typeof bun.write === 'function') {
    await bun.write(path, data);
  } else {
    console.warn(`Skipping fuzz report write to ${path}: Bun runtime is not available.`);
  }
};

const runValidator = async (
  validator: ParseValidator | undefined,
  result: Awaited<ReturnType<typeof parseSecretInput>>,
): Promise<ValidatorResult> => {
  if (!validator) {
    return { ok: true };
  }
  try {
    return validator(result);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error ? `Validator threw: ${error.message}` : `Validator threw: ${String(error)}`,
    };
  }
};

const arraysEqual = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.length !== b.length) {
    return false;
  }
  for (let index = 0; index < a.length; index += 1) {
    if (a[index] !== b[index]) {
      return false;
    }
  }
  return true;
};

const safeParse = async (summary: TechniqueSummary, testCase: ParseTestCase) => {
  const { technique, input, note, expectation = 'ok', validator } = testCase;
  summary.totalCases += 1;
  try {
    const result = await parseSecretInput(input);
    if (expectation === 'error') {
      recordFailure(summary, {
        technique,
        input,
        note,
        error: 'Expected parser to reject input but it succeeded',
      });
      return;
    }

    // Only run validator if expectation is 'ok' or 'any' (success case)
    if (expectation === 'ok' || expectation === 'any') {
      const validation = await runValidator(validator, result);
      if (!validation.ok) {
        recordFailure(summary, {
          technique,
          input,
          note,
          error: validation.message ?? 'Validator reported failure',
        });
      }
    }
  } catch (error) {
    // Only record failure if expectation is 'ok' (should succeed but failed)
    // If expectation is 'any', both success and error are acceptable
    if (expectation === 'ok') {
      recordFailure(summary, {
        technique,
        input,
        note,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    // If expectation is 'any' or 'error', catching an error is expected/acceptable
  }
};

const selectValidEntropyLengths = (sizes: readonly number[]): readonly Bip39EntropyByteLength[] => {
  const valid = sizes.filter((size): size is Bip39EntropyByteLength => isValidBip39EntropyLength(size));
  return valid.length > 0 ? valid : BIP39_ENTROPY_BYTE_LENGTHS;
};

const bytesArbitrary = (sizes: number[]) => {
  const validSizes = selectValidEntropyLengths(sizes);
  return fc.oneof(
    ...validSizes.map((size) =>
      fc.uint8Array({ minLength: size, maxLength: size }).map((value) => Uint8Array.from(value)),
    ),
  );
};

const runPropertyBased = async () => {
  const mnemonicSamples = fc.sample(
    bytesArbitrary([...BIP39_ENTROPY_BYTE_LENGTHS]).map((entropy) => {
      if (!isValidBip39EntropyLength(entropy.length)) {
        return null;
      }
      const mnemonic = entropyToMnemonic(entropy, english);
      
      // Note: parseSecretInput uses KeetaNet.seedFromPassphrase which derives a seed,
      // not the original BIP39 entropy, so we can't validate against expectedBytes
      const expectedMnemonic = normaliseMnemonic(mnemonic);

      return {
        technique: 'property-based',
        input: mnemonic,
        note: `Valid mnemonic with ${mnemonic.split(' ').length} words`,
        validator: (result: Awaited<ReturnType<typeof parseSecretInput>>): ValidatorResult => {
          if (!result.mnemonic || result.mnemonic !== expectedMnemonic) {
            return {
              ok: false,
              message: 'Normalised mnemonic was not preserved in result',
            };
          }

          // Verify that seed was derived (don't compare to BIP39 entropy as they're different)
          if (!result.bytes || result.bytes.length === 0) {
            return {
              ok: false,
              message: 'Seed bytes should be derived from mnemonic',
            };
          }

          if (!result.seedHex || result.seedHex.length === 0) {
            return {
              ok: false,
              message: 'Seed hex should be present',
            };
          }

          return { ok: true };
        },
      } satisfies ParseTestCase;
    }),
    120,
  ).filter((sample) => sample !== null && sample.validator !== undefined) as ParseTestCase[];

  for (const sample of mnemonicSamples) {
    await safeParse(propertySummary, {
      technique: 'property-based',
      input: sample.input,
      note: sample.note,
      expectation: 'ok',
      validator: sample.validator,
    });
  }

  const hexSamples = fc.sample(
    fc.record({
      bytes: fc.uint8Array({ minLength: 16, maxLength: 64 }).map((value) => Uint8Array.from(value)),
      prefix: fc.boolean(),
      uppercase: fc.boolean(),
      spacing: fc.constantFrom<'none' | 'space' | 'newline' | 'mixed'>('none', 'space', 'newline', 'mixed'),
      leading: fc.constantFrom('', ' ', '\t', '\n'),
      trailing: fc.constantFrom('', ' ', '\t', '\n'),
    }).map(({ bytes, prefix, uppercase, spacing, leading, trailing }) => {
      const baseHex = Buffer.from(bytes).toString('hex');
      const normalisedHex = uppercase ? baseHex.toUpperCase() : baseHex.toLowerCase();

      let decorated = normalisedHex;
      if (spacing === 'space') {
        decorated = normalisedHex.replace(/(.{2})/g, '$1 ').trim();
      } else if (spacing === 'newline') {
        decorated = normalisedHex.replace(/(.{4})/g, '$1\n').trim();
      } else if (spacing === 'mixed') {
        decorated = normalisedHex
          .replace(/(.{2})/g, (chunk, _, offset) => (offset % 4 === 0 ? `${chunk} ` : `${chunk}\n`))
          .trim();
      }

      const candidate = `${leading}${prefix ? '0x' : ''}${decorated}${trailing}`;
      const expectedSeedHex = seedBytesToString(bytes);

      return {
        technique: 'property-based',
        input: candidate,
        note: `Formatted hex seed (${bytes.length} bytes, spacing=${spacing}, prefix=${prefix})`,
        validator: (result: Awaited<ReturnType<typeof parseSecretInput>>): ValidatorResult => {
          if (!arraysEqual(result.bytes, bytes)) {
            return {
              ok: false,
              message: 'Returned seed bytes did not match input hex sequence',
            };
          }

          if (result.seedHex !== expectedSeedHex) {
            return {
              ok: false,
              message: 'Seed hex was not normalised correctly',
            };
          }

          if (result.mnemonic !== undefined) {
            return {
              ok: false,
              message: 'Hex seed should not return a mnemonic value',
            };
          }

          return { ok: true };
        },
      } satisfies ParseTestCase;
    }),
    120,
  );

  for (const sample of hexSamples) {
    await safeParse(propertySummary, {
      technique: 'property-based',
      input: sample.input,
      note: sample.note,
      expectation: 'ok',
      validator: sample.validator,
    });
  }
};

const strategicCases: ParseTestCase[] = [
  {
    technique: 'strategic',
    input: '',
    note: 'Empty input should be rejected explicitly',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '    ',
    note: 'Whitespace-only input should be rejected',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: 'hello world',
    note: 'Insufficient mnemonic word count should fail validation',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: 'apple '.repeat(12).trim(),
    note: 'Invalid mnemonic words should be rejected',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '0x',
    note: 'Hex prefix without payload must fail',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '1234Z678',
    note: 'Invalid hex characters should trigger failure',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '1234567890abcdef',
    note: 'Valid hex without prefix should succeed',
    expectation: 'ok',
    validator: (result) => {
      const expectedBytes = Uint8Array.from(Buffer.from('1234567890abcdef', 'hex'));
      if (result.seedHex !== '1234567890ABCDEF') {
        return { ok: false, message: 'Hex seed was not normalised to uppercase' };
      }
      if (!arraysEqual(result.bytes, expectedBytes)) {
        return { ok: false, message: 'Returned bytes did not match expected hex payload' };
      }
      if (result.mnemonic !== undefined) {
        return { ok: false, message: 'Hex payload should not produce a mnemonic' };
      }
      return { ok: true };
    },
  },
];

const runStrategic = async () => {
  for (const testCase of strategicCases) {
    await safeParse(strategicSummary, testCase);
  }
};

const randomAscii = (length: number) => {
  const bytes = randomBytes(length);
  let result = '';
  for (let index = 0; index < length; index += 1) {
    const code = 32 + (bytes[index] % 95);
    result += String.fromCharCode(code);
  }
  return result;
};

const runDumb = async () => {
  const iterations = 400;
  for (let index = 0; index < iterations; index += 1) {
    const length = 1 + (randomBytes(1)[0] % 48);
    const input = randomAscii(length);

    await safeParse(dumbSummary, {
      technique: 'dumb',
      input,
      expectation: 'any',
      note: 'Random ASCII fuzz input',
      validator: (result) => {
        if (result.mnemonic) {
          if (!validateMnemonic(result.mnemonic, english)) {
            return { ok: false, message: 'Parser returned an invalid mnemonic phrase' };
          }
        }

        const rebuilt = seedBytesToString(result.bytes);
        if (rebuilt !== result.seedHex) {
          return { ok: false, message: 'Seed hex did not match round-tripped bytes' };
        }

        return { ok: true };
      },
    });
  }
};

await runPropertyBased();
await runStrategic();
await runDumb();

const summaries: TechniqueSummary[] = [propertySummary, strategicSummary, dumbSummary];

const findingsReport = {
  generatedAt: new Date().toISOString(),
  target: 'parseSecretInput',
  results: summaries,
};

await writeReport('tests/reports/fuzz/secret-input-fuzz-results.json', `${JSON.stringify(findingsReport, null, 2)}\n`);

console.log(JSON.stringify(findingsReport, null, 2));
