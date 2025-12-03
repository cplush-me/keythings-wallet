import {
  MAX_DECIMAL_PRECISION,
  MAX_SAFE_AMOUNT,
  parseAndValidateAmount,
  validateTransactionData
} from '../../../apps/extension/src/lib/input-validation';

interface TestFinding {
  method: 'strategic fuzzing' | 'property-based testing' | 'dumb fuzzing';
  target: string;
  input: unknown;
  observation: string;
  severity: 'info' | 'low' | 'medium' | 'high';
}

const findings: TestFinding[] = [];

function formatError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const candidate = error as { message?: unknown };
    return typeof candidate.message === 'string' ? candidate.message : JSON.stringify(candidate.message);
  }
  return typeof error === 'string' ? error : JSON.stringify(error);
}

function strategicFuzzing() {
  // Strategic test: decimal precision drift for high decimal counts
  const decimalsToProbe = [0, 18, 24, 30, MAX_DECIMAL_PRECISION + 5];
  for (const decimals of decimalsToProbe) {
    const fractionalSeed = decimals === 0 ? '' : `${'0'.repeat(Math.max(decimals - 1, 0))}1`;
    const input = decimals === 0 ? '1' : `0.${fractionalSeed}`;
    try {
      const observed = parseAndValidateAmount(input, decimals);
      const expectedScale = BigInt(10) ** BigInt(decimals);
      const wholePart = decimals === 0 ? BigInt(1) : BigInt(0);
      const fractionalString = decimals === 0 ? '' : fractionalSeed.padEnd(decimals, '0');
      const fractionalDigits = fractionalString ? BigInt(fractionalString) : BigInt(0);
      const expected = wholePart * expectedScale + fractionalDigits;

      if (observed !== expected) {
        findings.push({
          method: 'strategic fuzzing',
          target: 'parseAndValidateAmount',
          input: { amount: input, decimals },
          observation: `Precision drift detected. Expected ${expected}, observed ${observed}.`,
          severity: 'high'
        });
      }
    } catch (error) {
      const message = formatError(error);
      findings.push({
        method: 'strategic fuzzing',
        target: 'parseAndValidateAmount',
        input: { amount: input, decimals },
        observation: `Exception thrown during strategic probe: ${message}`,
        severity: /Decimal precision exceeds supported maximum/.test(message) ? 'info' : 'high'
      });
    }
  }

  // Strategic test: odd-length hex payload passes validation
  const oddLengthHex = '0xabc';
  try {
    validateTransactionData(oddLengthHex);
    findings.push({
      method: 'strategic fuzzing',
      target: 'validateTransactionData',
      input: oddLengthHex,
      observation: 'Odd-length hex payload accepted; downstream decoders expecting byte alignment may misinterpret data.',
      severity: 'medium'
    });
  } catch (error) {
    findings.push({
      method: 'strategic fuzzing',
      target: 'validateTransactionData',
      input: oddLengthHex,
      observation: `Validator rejected odd-length hex as expected: ${formatError(error)}`,
      severity: 'info'
    });
  }
}

function propertyBasedTesting() {
  const iterations = 200;

  for (let i = 0; i < iterations; i += 1) {
    const decimals = Math.floor(Math.random() * (MAX_DECIMAL_PRECISION + 1));
    const wholePart = BigInt(Math.floor(Math.random() * 1_000_000));
    const fractionalDigits = decimals === 0
      ? ''
      : Array.from({ length: decimals }, () => Math.floor(Math.random() * 10)).join('');
    const amount = fractionalDigits ? `${wholePart.toString()}.${fractionalDigits}` : wholePart.toString();
    const scale = BigInt(10) ** BigInt(decimals);
    const expected = (wholePart * scale) + (fractionalDigits ? BigInt(fractionalDigits) : BigInt(0));

    if (expected > MAX_SAFE_AMOUNT) {
      continue;
    }

    try {
      const result = parseAndValidateAmount(amount, decimals);

      if (result !== expected) {
        findings.push({
          method: 'property-based testing',
          target: 'parseAndValidateAmount',
          input: { amount, decimals },
          observation: `Deterministic mismatch discovered. Expected ${expected}, observed ${result}.`,
          severity: 'high'
        });
      }
    } catch (error) {
      findings.push({
        method: 'property-based testing',
        target: 'parseAndValidateAmount',
        input: { amount, decimals },
        observation: `Unexpected exception: ${formatError(error)}`,
        severity: 'high'
      });
    }
  }

  const highDecimals = [MAX_DECIMAL_PRECISION + 1, MAX_DECIMAL_PRECISION + 10];
  for (const decimals of highDecimals) {
    try {
      parseAndValidateAmount('1.1', decimals);
    } catch (error) {
      findings.push({
        method: 'property-based testing',
        target: 'parseAndValidateAmount',
        input: { amount: '1.1', decimals },
        observation: `High decimal precision correctly rejected: ${formatError(error)}`,
        severity: 'info'
      });
    }
  }

  const scaleAnalysisRange = Array.from({ length: 12 }, (_, index) => index + 19);
  for (const decimals of scaleAnalysisRange) {
    try {
      const floatScale = BigInt(10 ** decimals);
      const preciseScale = BigInt(10) ** BigInt(decimals);
      if (floatScale !== preciseScale) {
        findings.push({
          method: 'strategic fuzzing',
          target: 'parseAndValidateAmount',
          input: { decimals },
          observation: `Floating exponentiation loses precision: computed scale ${floatScale} vs expected ${preciseScale}.`,
          severity: 'info'
        });
      }
    } catch (error) {
      findings.push({
        method: 'strategic fuzzing',
        target: 'parseAndValidateAmount',
        input: { decimals },
        observation: `Scale computation overflowed: ${formatError(error)}`,
        severity: 'info'
      });
    }
  }
}

function dumbFuzzing() {
  const digitCharset = '0123456789';
  const iterations = 200;

  for (let i = 0; i < iterations; i += 1) {
    const length = Math.floor(Math.random() * 32) + 1;
    let randomString = Array.from({ length }, () => digitCharset[Math.floor(Math.random() * digitCharset.length)]).join('');
    if (Math.random() < 0.5) {
      const decimalPosition = Math.floor(Math.random() * length);
      randomString = `${randomString.slice(0, decimalPosition)}.${randomString.slice(decimalPosition)}`;
    }
    const decimals = Math.floor(Math.random() * (MAX_DECIMAL_PRECISION + 50));

    try {
      parseAndValidateAmount(randomString, decimals);
    } catch (error) {
      // Expected in most cases; we only log crashes that expose unexpected failures
      const message = formatError(error) || 'Unknown error';
      if (/Infinity cannot be converted to a BigInt/.test(message)) {
        findings.push({
          method: 'dumb fuzzing',
          target: 'parseAndValidateAmount',
          input: { randomString, decimals },
          observation: 'Unbounded decimal handling can reach Infinity leading to RangeError.',
          severity: 'high'
        });
      } else if (/Decimal precision exceeds supported maximum/.test(message)) {
        findings.push({
          method: 'dumb fuzzing',
          target: 'parseAndValidateAmount',
          input: { randomString, decimals },
          observation: 'Out-of-range decimal precision correctly rejected by guard.',
          severity: 'info'
        });
      }
    }
  }
}

function boundaryValidationTests() {
  const negativeInputs = ['-1', '-0.1', ' -10 ', '-0001'];

  for (const amount of negativeInputs) {
    try {
      const result = parseAndValidateAmount(amount, 9);
      findings.push({
        method: 'strategic fuzzing',
        target: 'parseAndValidateAmount',
        input: { amount, decimals: 9, observed: result.toString() },
        observation: 'Negative amount string was accepted; expected rejection based on MIN_SAFE_AMOUNT >= 0.',
        severity: 'high'
      });
    } catch (error) {
      findings.push({
        method: 'strategic fuzzing',
        target: 'parseAndValidateAmount',
        input: { amount, decimals: 9 },
        observation: `Negative amount correctly rejected: ${formatError(error)}`,
        severity: 'info'
      });
    }
  }

  const zeroPayloads = ['0x00', '0x0000', '00', '0000'];
  for (const data of zeroPayloads) {
    try {
      validateTransactionData(data);
      findings.push({
        method: 'strategic fuzzing',
        target: 'validateTransactionData',
        input: data,
        observation: 'All-zero transaction data payload was accepted; expected rejection.',
        severity: 'high'
      });
    } catch (error) {
      findings.push({
        method: 'strategic fuzzing',
        target: 'validateTransactionData',
        input: data,
        observation: `All-zero transaction data correctly rejected: ${formatError(error)}`,
        severity: 'info'
      });
    }
  }
}

strategicFuzzing();
propertyBasedTesting();
dumbFuzzing();
boundaryValidationTests();

console.log(JSON.stringify({ findings }, null, 2));
