
const Anchor = require('@keetanetwork/anchor');
const AssetMovement = require('@keetanetwork/anchor/services/asset-movement/common.js');
const KYC = require('@keetanetwork/anchor/services/kyc/client.js');
const Certificates = require('@keetanetwork/anchor/lib/certificates.js');

console.log('--- Anchor Exports ---');
console.log(Object.keys(Anchor));

console.log('\n--- Asset Movement Common Exports ---');
console.log(Object.keys(AssetMovement));

console.log('\n--- KYC Client Exports ---');
console.log(Object.keys(KYC));

console.log('\n--- Certificates Exports ---');
console.log(Object.keys(Certificates));
