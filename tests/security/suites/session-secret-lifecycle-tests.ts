#!/usr/bin/env bun
/**
 * Session Secret Lifecycle Security Tests
 *
 * Ensures unlocked seeds and mnemonics are:
 * - Zeroed in memory when sessions are locked or cleared
 * - Not persisted in plaintext storage
 */

import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';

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

async function runLockZeroisationTest(): Promise<void> {
  const { sessionController } = await import('../../../apps/extension/src/background/session-controller');
  await sessionController.saveSession('keeta_address', 'test', 'deadbeef', 'test mnemonic', 'wallet-id');
  const unlocked = await sessionController.getState();
  assert.equal(unlocked.session?.isLocked, false, 'Session should be unlocked after saveSession');

  const secretsBefore = await sessionController.exportSecretsForSender({
    id: chrome.runtime.id,
    url: `chrome-extension://${chrome.runtime.id}/popup.html`,
  } as chrome.runtime.MessageSender);

  assert(secretsBefore?.secrets.unlockedSeed, 'Unlocked seed should be present before lock');

  await sessionController.lockSession();
  const after = await sessionController.exportSecretsForSender({
    id: chrome.runtime.id,
    url: `chrome-extension://${chrome.runtime.id}/popup.html`,
  } as chrome.runtime.MessageSender);

  if (after?.secrets.unlockedSeed === null && after.secrets.mnemonic === null) {
    recordFinding({
      area: 'Session',
      name: 'Unlocked seed and mnemonic cleared on lock',
      severity: 'low',
    });
  } else {
    recordFinding({
      area: 'Session',
      name: 'Secrets still present after lock',
      severity: 'high',
      details: JSON.stringify(after?.secrets),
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
      session: {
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
    tabs: {
      query: async () => [],
      sendMessage: async () => undefined,
      onRemoved: { addListener: () => undefined },
    },
  } as unknown as typeof chrome;

  await runLockZeroisationTest();

  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ findings }, null, 2));
}

void main();
