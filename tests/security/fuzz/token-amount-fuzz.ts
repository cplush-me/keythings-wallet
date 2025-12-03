import { randomBytes } from 'node:crypto';
import fc from 'fast-check';
import { parseDecimalStringToBigInt } from '../../../apps/extension/src/lib/keeta-amount-utils';

type FieldType = 'decimalPlaces';

type Technique = 'property-based' | 'strategic' | 'dumb';

type FailureFinding = {
  technique: Technique;
  input: string;
  decimals: number;
  fieldType: FieldType;
  error: string;
  note?: string;
};

type TechniqueSummary = {
  technique: Technique;
  totalCases: number;
  failureCount: number;
  failures: FailureFinding[];
};

const MAX_DECIMALS = 18;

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
  const key = `${failure.technique}|${failure.input}|${failure.decimals}|${failure.fieldType}|${failure.error}`;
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

type Expectation = 'ok' | 'error' | 'any';

type ValidatorResult = { ok: boolean; message?: string };

type ParseValidator = (value: bigint) => ValidatorResult;

type ParseTestCase = {
  technique: Technique;
  input: string;
  decimals: number;
  fieldType: FieldType;
  note?: string;
  expectation?: Expectation;
  validator?: ParseValidator;
};

const runValidator = (validator: ParseValidator | undefined, value: bigint): ValidatorResult => {
  if (!validator) {
    return { ok: true };
  }
  try {
    return validator(value);
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `Validator threw: ${error.message}`
          : `Validator threw: ${String(error)}`,
    };
  }
};

const safeParse = (summary: TechniqueSummary, testCase: ParseTestCase) => {
  const { technique, input, decimals, fieldType, note, expectation = 'ok', validator } = testCase;
  summary.totalCases += 1;
  try {
    const value = parseDecimalStringToBigInt(input, decimals, fieldType);
    if (expectation === 'error') {
      recordFailure(summary, {
        technique,
        input,
        decimals,
        fieldType,
        note,
        error: 'Expected parser to reject input but it succeeded',
      });
      return;
    }

    const result = runValidator(validator, value);
    if (!result.ok) {
      recordFailure(summary, {
        technique,
        input,
        decimals,
        fieldType,
        note,
        error: result.message ?? 'Validator reported failure',
      });
    }
  } catch (error) {
    if (expectation === 'ok') {
      recordFailure(summary, {
        technique,
        input,
        decimals,
        fieldType,
        note,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
};

const digitsArbitrary = (minLength: number, maxLength: number) =>
  fc.array(fc.integer({ min: 0, max: 9 }), { minLength, maxLength }).map((digits) =>
    digits.map((digit) => String(digit)).join(''),
  );

const computeExpectedValue = (
  fieldType: FieldType,
  decimals: number,
  sign: string,
  integerPart: string,
  fractionalPart: string,
): bigint => {
  const signValue = sign === '-' ? -1n : 1n;
  const safeInteger = integerPart === '' ? '0' : integerPart;

  if (fieldType === 'decimalPlaces') {
    const truncated = fractionalPart.slice(0, decimals);
    const padded = truncated.padEnd(decimals, '0');
    const combined = `${safeInteger}${padded}`;
    return signValue * BigInt(combined || '0');
  }

  const multiplier = 10n ** BigInt(decimals);
  const truncated = fractionalPart.slice(0, decimals);
  const padded = truncated.padEnd(decimals, '0');
  const fractionalValue = decimals === 0 || padded === '' ? 0n : BigInt(padded);
  return signValue * (BigInt(safeInteger) * multiplier + fractionalValue);
};

const runPropertyBased = () => {
  const sampleCount = 750;
  const decimalRecord = fc
    .record({
      fieldType: fc.constantFrom<FieldType>('decimalPlaces', 'decimalPlaces'),
      decimals: fc.integer({ min: 0, max: MAX_DECIMALS }),
      leadingWhitespace: fc.constantFrom('', ' ', '\t'),
      trailingWhitespace: fc.constantFrom('', ' ', '\t'),
      sign: fc.constantFrom('', '+', '-'),
      integerPart: digitsArbitrary(1, 24),
      fractionalPart: digitsArbitrary(0, 24),
      hasDecimalPoint: fc.boolean(),
    })
    .map(({
      fieldType,
      decimals,
      leadingWhitespace,
      trailingWhitespace,
      sign,
      integerPart,
      hasDecimalPoint,
      fractionalPart,
    }) => {
      const effectiveFractional = hasDecimalPoint ? fractionalPart : '';
      const decimalSegment = hasDecimalPoint ? `.${fractionalPart}` : '';
      const input = `${leadingWhitespace}${sign}${integerPart}${decimalSegment}${trailingWhitespace}`;
      const expected = computeExpectedValue(
        fieldType,
        decimals,
        sign,
        integerPart,
        effectiveFractional,
      );

      return {
        fieldType,
        decimals,
        input,
        note: hasDecimalPoint
          ? 'Generated numeric string with optional fractional component'
          : 'Generated whole number string',
        sign,
        integerPart,
        fractionalPart: effectiveFractional,
        expected,
      };
    });

  const samples = fc.sample(decimalRecord, sampleCount);
  for (const sample of samples) {
    const overflow = sample.fractionalPart.slice(sample.decimals);
    const hasPrecisionOverflow = overflow.replace(/0+$/u, '').length > 0;
    const expectation: Expectation = hasPrecisionOverflow ? 'error' : 'ok';

    safeParse(propertySummary, {
      technique: 'property-based',
      input: sample.input,
      decimals: sample.decimals,
      fieldType: sample.fieldType,
      note: sample.note,
      expectation,
      validator: expectation === 'ok'
        ? (value) => ({
            ok: value === sample.expected,
            message: `Expected ${sample.expected.toString()} but received ${value.toString()}`,
          })
        : undefined,
    });
  }
};

const strategicCases: ParseTestCase[] = [
  {
    technique: 'strategic',
    input: '',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Empty string should normalise to zero',
    expectation: 'ok',
    validator: (value) => ({ ok: value === 0n, message: `Expected 0n but received ${value.toString()}` }),
  },
  {
    technique: 'strategic',
    input: '.',
    decimals: 2,
    fieldType: 'decimalPlaces',
    note: 'Missing integer digits before decimal point must be rejected',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '   ',
    decimals: 4,
    fieldType: 'decimalPlaces',
    note: 'Whitespace-only input should collapse to zero',
    expectation: 'ok',
    validator: (value) => ({ ok: value === 0n, message: `Expected 0n but received ${value.toString()}` }),
  },
  {
    technique: 'strategic',
    input: '0.',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Decimal separator without fractional digits should be treated as zero',
    expectation: 'ok',
    validator: (value) => ({ ok: value === 0n, message: `Expected 0n but received ${value.toString()}` }),
  },
  {
    technique: 'strategic',
    input: '.25',
    decimals: 4,
    fieldType: 'decimalPlaces',
    note: 'No integer digits should still parse as fractional amount',
    expectation: 'ok',
    validator: (value) => ({ ok: value === 2500n, message: `Expected 2500n but received ${value.toString()}` }),
  },
  {
    technique: 'strategic',
    input: '1 234',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Embedded whitespace is not allowed',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '1\t234',
    decimals: 2,
    fieldType: 'decimalPlaces',
    note: 'Tab characters should trigger validation failure',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '０１',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Full-width unicode numerals must be rejected',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '1e5',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Scientific notation is unsupported',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '0x10',
    decimals: 0,
    fieldType: 'decimalPlaces',
    note: 'Hexadecimal prefix is invalid',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '1234567890123456789012345678901234567890.12345678901234567890',
    decimals: 5,
    fieldType: 'decimalPlaces',
    note: 'Fractional digits beyond configured precision should be rejected with a precision error',
    expectation: 'error',
  },
  {
    technique: 'strategic',
    input: '-.5',
    decimals: 4,
    fieldType: 'decimalPlaces',
    note: 'Negative fractional number without leading zero should parse correctly',
    expectation: 'ok',
    validator: (value) => ({ ok: value === -5000n, message: `Expected -5000n but received ${value.toString()}` }),
  },
];

const runStrategic = () => {
  for (const testCase of strategicCases) {
    safeParse(strategicSummary, testCase);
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

const classifyRandomExpectation = (
  input: string,
  decimals: number,
  fieldType: FieldType,
): { expectation: Expectation; expected?: bigint } => {
  const trimmed = input.trim();
  if (!trimmed) {
    return { expectation: 'ok', expected: 0n };
  }

  const clean = trimmed.replace(/,/g, '');
  const firstChar = clean[0];
  const hasSign = firstChar === '+' || firstChar === '-';
  const signValue = firstChar === '-' ? -1n : 1n;
  const unsigned = hasSign ? clean.slice(1) : clean;

  if (!unsigned) {
    return { expectation: 'ok', expected: 0n };
  }

  // Reject bare decimal separators (e.g. '.', or inputs like '.,' that normalise to '.')
  // even if they technically match the numeric regex; these are not valid amounts
  // according to the parser and should be treated as expected errors rather than failures.
  if (unsigned === '.') {
    return { expectation: 'error' };
  }

  if (!/^\d*(?:\.\d*)?$/.test(unsigned)) {
    return { expectation: 'error' };
  }

  const [integerPartRaw = '', fractionalPartRaw = ''] = unsigned.split('.', 2);
  if (!/^\d*$/.test(integerPartRaw) || !/^\d*$/.test(fractionalPartRaw)) {
    return { expectation: 'error' };
  }

  const integerPart = integerPartRaw === '' ? '0' : integerPartRaw;
  const fractionalPart = fractionalPartRaw;

  const overflow = fractionalPart.slice(decimals);
  const hasPrecisionOverflow = overflow.replace(/0+$/, '').length > 0;

  if (hasPrecisionOverflow) {
    return { expectation: 'error' };
  }

  if (fieldType === 'decimalPlaces') {
    const truncated = fractionalPart.slice(0, decimals);
    const padded = truncated.padEnd(decimals, '0');
    const combined = `${integerPart}${padded}`;
    if (!combined) {
      return { expectation: 'error' };
    }
    return { expectation: 'ok', expected: signValue * BigInt(combined || '0') };
  }

  const multiplier = 10n ** BigInt(decimals);
  const truncated = fractionalPart.slice(0, decimals);
  const padded = truncated.padEnd(decimals, '0');
  const fractionalValue = decimals === 0 || padded === '' ? 0n : BigInt(padded);
  return {
    expectation: 'ok',
    expected: signValue * (BigInt(integerPart) * multiplier + fractionalValue),
  };
};

const runDumb = () => {
  const iterations = 500;
  for (let index = 0; index < iterations; index += 1) {
    const length = 1 + (randomBytes(1)[0] % 40);
    const input = randomAscii(length);
    const decimals = randomBytes(1)[0] % (MAX_DECIMALS + 1);
    const fieldType: FieldType = randomBytes(1)[0] % 2 === 0 ? 'decimalPlaces' : 'decimalPlaces';
    const classification = classifyRandomExpectation(input, decimals, fieldType);

    safeParse(dumbSummary, {
      technique: 'dumb',
      input,
      decimals,
      fieldType,
      expectation: classification.expectation,
      note: 'Random ASCII fuzz input',
      validator: classification.expected
        ? (value) => ({
            ok: value === classification.expected,
            message: `Expected ${classification.expected?.toString()} but received ${value.toString()}`,
          })
        : undefined,
    });
  }
};

runPropertyBased();
runStrategic();
runDumb();

const summaries: TechniqueSummary[] = [propertySummary, strategicSummary, dumbSummary];

const findingsReport = {
  generatedAt: new Date().toISOString(),
  target: 'parseDecimalStringToBigInt',
  results: summaries,
};

await writeReport('docs/security/token-amount-fuzz-results.json', `${JSON.stringify(findingsReport, null, 2)}\n`);

console.log(JSON.stringify(findingsReport, null, 2));

const totalFailures = summaries.reduce((count, summary) => count + summary.failureCount, 0);
if (totalFailures > 0) {
  for (const summary of summaries) {
    for (const failure of summary.failures) {
      console.error(
        `[${summary.technique}] ${failure.input} (decimals=${failure.decimals}, fieldType=${failure.fieldType}) -> ${failure.error}`,
      );
    }
  }

  if (typeof process !== 'undefined' && typeof process.exitCode !== 'undefined') {
    process.exitCode = 1;
  }
}
