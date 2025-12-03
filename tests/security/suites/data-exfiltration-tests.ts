#!/usr/bin/env bun
/**
 * Data Exfiltration / Non-Custodial Security Tests
 *
 * Verifies that wallet internals never leak mnemonics/seeds over network or logs.
 */

import assert from 'node:assert/strict';

import { secureLogger } from '../../../apps/extension/src/lib/secure-logger';

interface SecurityFinding {
  area: string;
  name: string;
  severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  details?: string;
}

const findings: SecurityFinding[] = [];

const recordFinding = (finding: SecurityFinding) => {
  findings.push(finding);
  const prefix = finding.severity === 'critical' || finding.severity === 'high' ? '🚨' : '⚠️';
  // eslint-disable-next-line no-console
  console.log(`${prefix} [${finding.area}] ${finding.name} - ${finding.severity}`);
  if (finding.details) {
    // eslint-disable-next-line no-console
    console.log(`   ${finding.details}`);
  }
};

async function runNetworkLeakTest(): Promise<void> {
  const { sessionController } = await import('../../../apps/extension/src/background/session-controller');
  const capturedBodies: unknown[] = [];

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.body) {
      capturedBodies.push(init.body);
    }
    return new Response('ok');
  }) as typeof fetch;

  // Simulate a full session lifecycle with unlock
  await sessionController.saveSession('keeta_address', 'test', 'deadbeef', 'test mnemonic', 'wallet-id');
  await sessionController.lockSession();

  const asJson = JSON.stringify(capturedBodies);
  assert(!/mnemonic/i.test(asJson), 'Network body should not contain mnemonic');
  assert(!/deadbeef/i.test(asJson), 'Network body should not contain seed hex');

  recordFinding({
    area: 'Non-Custodial',
    name: 'No obvious secrets sent via fetch bodies in session lifecycle flow',
    severity: 'info',
  });
}

async function runLoggerLeakTest(): Promise<void> {
  const { sessionController } = await import('../../../apps/extension/src/background/session-controller');

  const originalWarn = secureLogger.warn.bind(secureLogger);
  const captured: string[] = [];

  // Monkey-patch secureLogger.warn to capture messages
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (secureLogger as any).warn = (...args: unknown[]) => {
    captured.push(args.map((arg) => String(arg)).join(' '));
    // Use apply to avoid spread-type restrictions in TypeScript
    (originalWarn as unknown as (...args: unknown[]) => void).apply(secureLogger, args);
  };

  await sessionController.clearSession();

  const joined = captured.join('\n');
  if (/mnemonic/i.test(joined) || /seed/i.test(joined)) {
    recordFinding({
      area: 'Non-Custodial',
      name: 'Secrets appeared in secureLogger output',
      severity: 'high',
      details: joined.slice(0, 200),
    });
  } else {
    recordFinding({
      area: 'Non-Custodial',
      name: 'No mnemonics or seeds in secureLogger warnings for clearSession flow',
      severity: 'low',
    });
  }
}

async function main(): Promise<void> {
  globalThis.chrome = {
    runtime: {
      id: 'test-extension-id',
      onMessage: { addListener: () => undefined },
    },
    storage: {
      local: {
        get: async () => ({}),
        set: async () => undefined,
        remove: async () => undefined,
      },
    },
    alarms: {
      clear: async () => true,
      create: () => undefined,
      onAlarm: { addListener: () => undefined },
    },
  } as unknown as typeof chrome;

  await runNetworkLeakTest();
  await runLoggerLeakTest();

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ findings }, null, 2));
}

void main();
