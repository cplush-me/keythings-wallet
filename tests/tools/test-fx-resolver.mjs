#!/usr/bin/env node

import * as KeetaNet from '@keetanetwork/keetanet-client';
import { FX, lib } from '@keetanetwork/anchor';

const { Resolver } = lib;

const RESOLVER_ADDRESS = 'keeta_athqkb6yw6h2e436xxaakuy4bctrqkqfctvy5xsp3ugvb3avv56zruxjcxauq';
const RESOLVER_TRADEABLE_TOKEN =
  'keeta_ao7nitutebhm2pkrfbtniepivaw324hecyb43wsxts5rrhi2p5ckgof37racm';

async function main() {
  const networkEnv = process.env.KEETA_NETWORK === 'main' ? 'main' : 'test';
  console.log(`[fx-resolver-test] Using network: ${networkEnv}`);
  console.log(`[fx-resolver-test] Resolver address: ${RESOLVER_ADDRESS}`);
  console.log(`[fx-resolver-test] Resolver tradable token: ${RESOLVER_TRADEABLE_TOKEN}`);

  // Create a temporary account just to get a UserClient and baseToken for this network.
  const seed = KeetaNet.lib.Account.generateRandomSeed({ asString: true });
  const account = await KeetaNet.lib.Account.fromSeed(seed, 0);

  const client = KeetaNet.UserClient.fromNetwork(networkEnv, account);

  const baseTokenRaw = client.baseToken;
  let baseTokenAddress;

  if (typeof baseTokenRaw === 'string') {
    baseTokenAddress = baseTokenRaw;
  } else if (
    baseTokenRaw &&
    baseTokenRaw.publicKeyString &&
    typeof baseTokenRaw.publicKeyString.get === 'function'
  ) {
    const value = baseTokenRaw.publicKeyString.get();
    baseTokenAddress = typeof value === 'string' ? value : String(value);
  } else {
    baseTokenAddress = String(baseTokenRaw);
  }

  console.log(`[fx-resolver-test] Base token address: ${baseTokenAddress}`);

  const baseTokenAccount = KeetaNet.lib.Account.fromPublicKeyString(baseTokenAddress);
  const resolverTokenAccount = KeetaNet.lib.Account.fromPublicKeyString(RESOLVER_TRADEABLE_TOKEN);

  // *** THE GAP: Create a custom Resolver rooted at the resolver address ***
  const resolverRootAccount = KeetaNet.lib.Account.fromPublicKeyString(RESOLVER_ADDRESS);
  const customResolver = new Resolver({
    client: client,
    root: resolverRootAccount,
    trustedCAs: [],
  });
  console.log(`[fx-resolver-test] Created custom resolver with root: ${RESOLVER_ADDRESS}`);

  // Pass the custom resolver to FX.Client
  const fxClient = new FX.Client(client, { resolver: customResolver });

  async function testListPossibleConversions(from, label) {
    console.log(`\n=== listPossibleConversions from ${label} ===`);
    const fromDisplay =
      from &&
      typeof from === 'object' &&
      from.publicKeyString &&
      typeof from.publicKeyString.get === 'function'
        ? from.publicKeyString.get()
        : String(from);
    console.log(`[fx-resolver-test] from = ${fromDisplay}`);
    try {
      const result = await fxClient.listPossibleConversions({ from });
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

  await testListPossibleConversions(baseTokenAccount, 'baseToken');
  await testListPossibleConversions(resolverTokenAccount, 'resolver tradeable token');

  // Probe using currency codes directly, to mirror official wallet behavior
  await testListPossibleConversions('KTA', 'currency code KTA');
  await testListPossibleConversions('MURF', 'currency code MURF');

  console.log('\n=== getEstimates (baseToken -> resolverToken) ===');
  try {
    // Use 1 KTA = 10^9 base units (assuming 9 decimals like the official wallet screenshot)
    const amount = 1_000_000_000n;
    console.log(`[fx-resolver-test] Requesting estimate for amount: ${amount}`);
    const estimates = await fxClient.getEstimates({
      from: baseTokenAccount,
      to: resolverTokenAccount,
      amount,
      affinity: 'from',
    });
    console.log('[fx-resolver-test] getEstimates result:', estimates);
    if (estimates && estimates.length > 0) {
      for (const est of estimates) {
        console.log('[fx-resolver-test] Estimate convertedAmount:', est.estimate?.convertedAmount?.toString());
        console.log('[fx-resolver-test] Estimate expectedCost:', est.estimate?.expectedCost);
      }
    }
  } catch (error) {
    console.error('[fx-resolver-test] Error in getEstimates:', error);
  }

  console.log('\n=== getEstimates (KTA -> MURF, code-based) ===');
  try {
    const amount = 1n;
    const estimatesByCode = await fxClient.getEstimates({
      from: 'KTA',
      to: 'MURF',
      amount,
      affinity: 'from',
    });
    console.log('[fx-resolver-test] getEstimates (KTA->MURF) result:', estimatesByCode);
  } catch (error) {
    console.error('[fx-resolver-test] Error in getEstimates (KTA->MURF):', error);
  }

  console.log('\n[fx-resolver-test] Done.');
}

main().catch((error) => {
  console.error('[fx-resolver-test] Unexpected error:', error);
  process.exitCode = 1;
});
