import fc from 'fast-check';

import {
  normaliseCapabilities,
  parsePendingApproval,
  normaliseApprovals,
} from '../../../apps/extension/src/popup/usePendingApprovals';
import type { PendingOriginApproval } from '../../../apps/extension/src/types/approvals';

type Technique = 'property-based' | 'strategic' | 'dumb';

type FailureFinding = {
  technique: Technique;
  inputDescription: string;
  error: string;
  note?: string;
};

type TechniqueSummary = {
  technique: Technique;
  totalCases: number;
  failureCount: number;
  failures: FailureFinding[];
};

type ValidatorResult = { ok: boolean; message?: string };

type CapabilityTestCase = {
  technique: Technique;
  description: string;
  value: unknown;
  validator: (result: string[]) => ValidatorResult;
};

type ApprovalsTestCase = {
  technique: Technique;
  description: string;
  approvals: unknown[];
  validator: (result: PendingOriginApproval[]) => ValidatorResult;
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
  const key = `${failure.technique}|${failure.inputDescription}|${failure.error}`;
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

const runCapabilityCase = (summary: TechniqueSummary, testCase: CapabilityTestCase) => {
  summary.totalCases += 1;
  try {
    const result = normaliseCapabilities(testCase.value);
    const validation = testCase.validator(result);
    if (!validation.ok) {
      recordFailure(summary, {
        technique: testCase.technique,
        inputDescription: testCase.description,
        error: validation.message ?? 'Validator reported failure',
      });
    }
  } catch (error) {
    recordFailure(summary, {
      technique: testCase.technique,
      inputDescription: testCase.description,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

const runApprovalsCase = (summary: TechniqueSummary, testCase: ApprovalsTestCase) => {
  summary.totalCases += 1;
  try {
    const result = normaliseApprovals(testCase.approvals);
    const validation = testCase.validator(result);
    if (!validation.ok) {
      recordFailure(summary, {
        technique: testCase.technique,
        inputDescription: testCase.description,
        error: validation.message ?? 'Validator reported failure',
      });
    }
  } catch (error) {
    recordFailure(summary, {
      technique: testCase.technique,
      inputDescription: testCase.description,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

const capabilitySamples = fc.sample(
  fc.array(
    fc.oneof(
      fc.constantFrom('read', 'sign', 'transact'),
      fc.string({ maxLength: 8 }),
      fc.integer({ min: -5, max: 5 }),
      fc.constant(null),
    ),
    { maxLength: 8 },
  ),
  180,
).map((value, index) => ({
  technique: 'property-based' as const,
  description: `Generated capability list ${index}`,
  value,
  validator: (result: string[]): ValidatorResult => {
    const validCapabilities = ['read', 'sign', 'transact'];
    const unique = new Set(result);

    if (result.length === 0) {
      return { ok: false, message: 'Normalised capability list was empty' };
    }
    if (unique.size !== result.length) {
      return { ok: false, message: 'Duplicate capabilities detected after normalisation' };
    }
    for (const capability of result) {
      if (!validCapabilities.includes(capability)) {
        return { ok: false, message: `Unexpected capability output: ${capability}` };
      }
    }
    return { ok: true };
  },
} satisfies CapabilityTestCase));

for (const sample of capabilitySamples) {
  runCapabilityCase(propertySummary, sample);
}

const randomPendingApproval = fc.record({
  id: fc.string({ minLength: 0, maxLength: 6 }),
  origin: fc.string({ minLength: 0, maxLength: 20 }),
  createdAt: fc.integer({ min: 0, max: 1_000_000 }),
  pageUrl: fc.option(fc.string({ maxLength: 25 }), { nil: undefined }),
  requestedCapabilities: fc.array(fc.oneof(fc.constantFrom('read', 'sign', 'transact'), fc.string({ maxLength: 6 }), fc.integer({ min: -3, max: 3 })), { maxLength: 6 }),
  reason: fc.option(fc.constantFrom('connect', 'capability', 'other', 'READ'), { nil: undefined }),
});

const approvalsSamples = fc.sample(
  fc.array(
    fc.oneof(
      randomPendingApproval,
      fc.constant(null),
      fc.string({ maxLength: 12 }),
      fc.integer({ min: -10, max: 10 }),
      fc.dictionary(fc.string({ maxLength: 6 }), fc.anything()),
    ),
    { maxLength: 10 },
  ),
  140,
).map((approvals, index) => ({
  technique: 'property-based' as const,
  description: `Generated approvals batch ${index}`,
  approvals,
  validator: (result: PendingOriginApproval[]): ValidatorResult => {
    const earliestById = new Map<string, PendingOriginApproval>();
    for (const entry of approvals) {
      const parsed = parsePendingApproval(entry);
      if (!parsed) {
        continue;
      }
      const existing = earliestById.get(parsed.id);
      if (!existing || parsed.createdAt < existing.createdAt) {
        earliestById.set(parsed.id, parsed);
      }
    }

    const expected = Array.from(earliestById.values()).sort((a, b) => a.createdAt - b.createdAt);

    if (expected.length !== result.length) {
      return {
        ok: false,
        message: `Expected ${expected.length} approvals after normalisation but received ${result.length}`,
      };
    }

    for (let index = 0; index < expected.length; index += 1) {
      const expectedEntry = expected[index];
      const actualEntry = result[index];
      if (expectedEntry.id !== actualEntry.id) {
        return { ok: false, message: 'Approval identifiers do not match expected ordering' };
      }
      if (expectedEntry.createdAt !== actualEntry.createdAt) {
        return { ok: false, message: 'createdAt timestamp mismatch detected' };
      }
      if (expectedEntry.origin !== actualEntry.origin) {
        return { ok: false, message: 'Origin mismatch detected' };
      }
      if (expectedEntry.pageUrl !== actualEntry.pageUrl) {
        return { ok: false, message: 'pageUrl mismatch detected' };
      }
      if (expectedEntry.reason !== actualEntry.reason) {
        return { ok: false, message: 'Reason normalisation mismatch detected' };
      }
      const expectedCapabilities = expectedEntry.requestedCapabilities.join(',');
      const actualCapabilities = actualEntry.requestedCapabilities.join(',');
      if (expectedCapabilities !== actualCapabilities) {
        return { ok: false, message: 'Requested capabilities mismatch detected' };
      }
    }

    return { ok: true };
  },
} satisfies ApprovalsTestCase));

for (const sample of approvalsSamples) {
  runApprovalsCase(propertySummary, sample);
}

const strategicCapabilityCases: CapabilityTestCase[] = [
  {
    technique: 'strategic',
    description: 'Empty capability request defaults to read',
    value: [],
    validator: (result) => ({
      ok: result.length === 1 && result[0] === 'read',
      message: 'Expected default capability to be read',
    }),
  },
  {
    technique: 'strategic',
    description: 'Duplicate capabilities are deduplicated',
    value: ['sign', 'sign', 'read', 'sign'],
    validator: (result) => ({
      ok: result.length === 2 && result.includes('sign') && result.includes('read'),
      message: 'Duplicates were not removed correctly',
    }),
  },
];

for (const testCase of strategicCapabilityCases) {
  runCapabilityCase(strategicSummary, testCase);
}

const strategicApprovalCases: ApprovalsTestCase[] = [
  {
    technique: 'strategic',
    description: 'Duplicate approvals keep earliest timestamp',
    approvals: [
      {
        id: 'abc',
        origin: 'https://example.com',
        createdAt: 200,
        requestedCapabilities: ['read', 'transact', 'invalid'],
        reason: 'capability',
      },
      {
        id: 'abc',
        origin: 'https://example.com',
        createdAt: 150,
        requestedCapabilities: ['sign', 'transact'],
        reason: 'capability',
      },
    ],
    validator: (result) => ({
      ok:
        result.length === 1 &&
        result[0]?.id === 'abc' &&
        result[0]?.createdAt === 150 &&
        result[0]?.requestedCapabilities.includes('sign'),
      message: 'Earliest approval instance was not preserved',
    }),
  },
  {
    technique: 'strategic',
    description: 'Invalid payload is ignored gracefully',
    approvals: [null, undefined, 42, 'not-an-approval'],
    validator: (result) => ({ ok: result.length === 0, message: 'Invalid approvals should be discarded' }),
  },
];

for (const testCase of strategicApprovalCases) {
  runApprovalsCase(strategicSummary, testCase);
}

const dumbCapabilityCases = Array.from({ length: 80 }, (_, index) => ({
  technique: 'dumb' as const,
  description: `Random capability blob ${index}`,
  value: fc.sample(fc.anything(), 1)[0],
  validator: (result: string[]) => {
    const validCapabilities = new Set(['read', 'sign', 'transact']);
    for (const entry of result) {
      if (!validCapabilities.has(entry)) {
        return { ok: false, message: `Unexpected capability emitted: ${entry}` };
      }
    }
    return { ok: true };
  },
} satisfies CapabilityTestCase));

for (const testCase of dumbCapabilityCases) {
  runCapabilityCase(dumbSummary, testCase);
}

const dumbApprovalsCases = Array.from({ length: 80 }, (_, index) => ({
  technique: 'dumb' as const,
  description: `Random approvals blob ${index}`,
  approvals: fc.sample(fc.anything(), 6),
  validator: (result: PendingOriginApproval[]) => {
    for (let idx = 1; idx < result.length; idx += 1) {
      if (result[idx - 1].createdAt > result[idx].createdAt) {
        return { ok: false, message: 'Approvals are not sorted by createdAt' };
      }
    }
    const seen = new Set<string>();
    for (const entry of result) {
      if (seen.has(entry.id)) {
        return { ok: false, message: 'Duplicate identifiers detected in normalised approvals' };
      }
      seen.add(entry.id);
    }
    return { ok: true };
  },
} satisfies ApprovalsTestCase));

for (const testCase of dumbApprovalsCases) {
  runApprovalsCase(dumbSummary, testCase);
}

const summaries: TechniqueSummary[] = [propertySummary, strategicSummary, dumbSummary];

const findingsReport = {
  generatedAt: new Date().toISOString(),
  target: 'pending-approvals-normalisation',
  results: summaries,
};

await writeReport('docs/security/pending-approvals-fuzz-results.json', `${JSON.stringify(findingsReport, null, 2)}\n`);

console.log(JSON.stringify(findingsReport, null, 2));
