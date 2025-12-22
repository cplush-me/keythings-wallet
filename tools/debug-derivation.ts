const KeetaNet = require('../node_modules/@keetanetwork/keetanet-client/client/index.js');
console.log('KeetaNet exports:', Object.keys(KeetaNet));
const Account = KeetaNet.lib?.Account || KeetaNet.Account || KeetaNet.default?.lib?.Account;
import { sha3_256 } from '@noble/hashes/sha3.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex } from '@noble/hashes/utils.js';

async function main() {
    console.log('--- Key Derivation Diagnostic ---');

    // 1. Generate a random seed (32 bytes)
    const seed = new Uint8Array(32);
    crypto.getRandomValues(seed);
    const seedHex = bytesToHex(seed);
    console.log(`Seed: ${seedHex}`);

    // 2. Get the "Ground Truth" Account from SDK (Index 0)
    console.log('Deriving account from SDK (Account.fromSeed(seed, 0))...');
    const sdkAccount = Account.fromSeed(Buffer.from(seed), 0);
    const sdkPublicKey = sdkAccount.publicKey.toString(); // or hex
    console.log(`SDK Public Key: ${sdkPublicKey}`);

    // Helper to check hypothesis
    function check(name: string, privateKeyCandidate: Uint8Array) {
        try {
            const acc = Account.fromED25519PrivateKey(Buffer.from(privateKeyCandidate));
            const pub = acc.publicKey.toString();
            const match = pub === sdkPublicKey;
            console.log(`[${name}] Pub: ${pub} | Match: ${match ? '✅ YES' : '❌ NO'}`);
            if (match) {
                console.log(`\n🎉 FOUND MATCH! Method: ${name}`);
                process.exit(0);
            }
        } catch (e) {
            console.log(`[${name}] Error: ${e}`);
        }
    }

    // --- Hypotheses ---

    // H1: Raw Seed
    check('Raw Seed', seed);

    // H2: Clamped Seed (Standard Ed25519)
    const clamped = new Uint8Array(seed);
    clamped[0] &= 248;
    clamped[31] &= 127;
    clamped[31] |= 64;
    check('Clamped Seed', clamped);

    // H3: SHA256(seed)
    check('SHA256(seed)', sha256(seed));

    // H4: SHA3-256(seed)
    check('SHA3-256(seed)', sha3_256(seed));

    // H5: SHA512(seed).slice(0, 32)
    check('SHA512(seed).slice(0, 32)', sha512(seed).slice(0, 32));

    // H6: HKDF (SHA3-256) - SDK Internal Replication Attempt
    // PRK = HMAC-SHA3-256(seed, "0x00...00")? Or swap?
    // SDK uses HKDF with SHA3-256. 
    // Hypothesis: Simple extraction with empty salt?
    const emptySalt = new Uint8Array(0);
    const prk = hmac(sha3_256, emptySalt, seed); // salt is key, ikm is data

    // Expand with index 0
    const info = new Uint8Array(4); // [0,0,0,0]
    // Manual expand 1 step
    const mac = hmac.create(sha3_256, prk);
    mac.update(info);
    mac.update(new Uint8Array([1])); // counter
    const derivedHKDF = mac.digest();
    check('HKDF(SHA3-256, salt=empty, info=index0)', derivedHKDF);

    // H7: HKDF with swapped salt/ikm (common mistake)
    const prkSwapped = hmac(sha3_256, seed, emptySalt);
    const macSwapped = hmac.create(sha3_256, prkSwapped);
    macSwapped.update(info);
    macSwapped.update(new Uint8Array([1]));
    const derivedHKDFSwapped = macSwapped.digest();
    check('HKDF(SHA3-256, salt=seed, info=index0)', derivedHKDFSwapped);

    console.log('\n❌ No match found with tested hypotheses.');
}

main().catch(console.error);
