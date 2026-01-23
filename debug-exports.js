
const KeetaNet = require('@keetanetwork/keetanet-client');

console.log('Exports:', Object.keys(KeetaNet));
if (KeetaNet.lib) {
    console.log('KeetaNet.lib keys:', Object.keys(KeetaNet.lib));
}
