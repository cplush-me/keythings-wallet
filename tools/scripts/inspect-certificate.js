const { Certificate } = require('@keetanetwork/anchor/lib/certificates');
const { KYC } = require('@keetanetwork/anchor');

console.log('--- Certificate Prototype ---');
try {
    console.log(Object.getOwnPropertyNames(Certificate.prototype));
} catch (e) {
    console.log('Error inspecting Certificate prototype:', e.message);
}

console.log('\n--- KYC.Client Prototype ---');
try {
    // Mock UserClient
    const mockClient = {
        account: { publicKeyString: 'mock' },
        network: 'test',
        signer: { sign: () => { } }
    };
    const kycClient = new KYC.Client(mockClient);
    console.log(Object.getOwnPropertyNames(Object.getPrototypeOf(kycClient)));

    if (kycClient.getCertificates) {
        console.log('getCertificates length:', kycClient.getCertificates.length);
        console.log('getCertificates toString:', kycClient.getCertificates.toString().slice(0, 100));
    } else {
        console.log('getCertificates not found on instance');
    }
} catch (e) {
    console.log('Error inspecting KYC.Client:', e.message);
}
