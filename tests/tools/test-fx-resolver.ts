#!/usr/bin/env bun

import * as KeetaNet from '@keetanetwork/keetanet-client';
import { FX } from '@keetanetwork/anchor';

const RESOLVER_ADDRESS = 'keeta_athqkb6yw6h2e436xxaakuy4bctrqkqfctvy5xsp3ugvb3avv56zruxjcxauq';
const RESOLVER_TRADEABLE_TOKEN =
  'keeta_ao7nitutebhm2pkrfbtniepivaw324hecyb43wsxts5rrhi2p5ckgof37racm';

async function main() {
  const networkEnv = (process.env.KEETA_NETWORK === 'main' ? 'main' : 'test') as 'main' | 'test';
  console.log(`[fx-resolver-test] Using network: ${networkEnv}`);
  console.log(`[fx-resolver-test] Resolver: ${RESOLVER_ADDRESS}`);
  console.log(`[fx-resolver-test] Resolver tradable token: ${RESOLVER_TRADEABLE_TOKEN}`);

  // Create a temporary account just to get a UserClient and baseToken for this network.
  const seed = KeetaNet.lib.Account.generateRandomSeed({ asString: true }) as string;
  const account = await KeetaNet.lib.Account.fromSeed(seed, 0);

  const client = KeetaNet.UserClient.fromNetwork(networkEnv, account);

  const baseTokenRaw = client.baseToken as unknown;
  let baseTokenAddress: string;

  if (typeof baseTokenRaw === 'string') {
    baseTokenAddress = baseTokenRaw;
  } else if (
    baseTokenRaw &&
    typeof (baseTokenRaw as { publicKeyString?: { get?: () => unknown } }).publicKeyString?.get === 'function'
  ) {
    const value = (baseTokenRaw as { publicKeyString?: { get?: () => unknown } }).publicKeyString?.get?.();
    baseTokenAddress = typeof value === 'string' ? value : String(value);
  } else {
    baseTokenAddress = String(baseTokenRaw);
  }

  console.log(`[fx-resolver-test] Base token address: ${baseTokenAddress}`);

  const fxClient = new FX.Client(client);

  // Type helper for FX client token parameters
  type FxTokenInput = Parameters<typeof fxClient.listPossibleConversions>[0]['from'];
  const asFxToken = (token: string): FxTokenInput => token as unknown as FxTokenInput;

  async function testListPossibleConversions(from: string, label: string) {
    console.log(`\n=== listPossibleConversions from ${label} ===`);
    console.log(`[fx-resolver-test] from = ${from}`);
    try {
      const result = await fxClient.listPossibleConversions({ from: asFxToken(from) });
      console.log('[fx-resolver-test] Raw result:', result);
      if (!result || !Array.isArray(result.conversions) || result.conversions.length === 0) {
        console.log('[fx-resolver-test] No conversions returned.');
      } else {
        console.log('[fx-resolver-test] Conversions:', result.conversions);
      }
    } catch (error) {
      console.error(`[fx-resolver-test] Error in listPossibleConversions from ${label}:`, error);
    }
  }

  await testListPossibleConversions(baseTokenAddress, 'baseToken');
  await testListPossibleConversions(RESOLVER_TRADEABLE_TOKEN, 'resolver tradeable token');

  // Optional: try to get an estimate from baseToken -> resolver token with a tiny amount
  console.log('\n=== getEstimates (baseToken -> resolverToken) ===');
  try {
    const amount = 1n; // smallest amount; goal is to see if FX accepts the pair
    const estimates = await fxClient.getEstimates({
      from: asFxToken(baseTokenAddress),
      to: asFxToken(RESOLVER_TRADEABLE_TOKEN),
      amount,
      affinity: 'from',
    });
    console.log('[fx-resolver-test] getEstimates result:', estimates);
  } catch (error) {
    console.error('[fx-resolver-test] Error in getEstimates:', error);
  }

  console.log('\n[fx-resolver-test] Done.');
}

main().catch((error) => {
  console.error('[fx-resolver-test] Unexpected error:', error);
  process.exitCode = 1;
});
