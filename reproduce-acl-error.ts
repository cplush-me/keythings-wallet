
const { Client, lib } = require('@keetanetwork/keetanet-client');
const { Account } = lib;

const run = async () => {
    // Use the URL from the error message
    const client = new Client('https://rep2.test.network.api.keeta.com');

    // Use the account from the error message
    const accountStr = 'keeta_aabsrdwxse6eg6kqtifx7we6ldkzbgrws3lnurk6wuvtvr2nj4pjvfstzndll3a';

    try {
        const account = Account.fromPublicKeyString(accountStr);
        console.log('Fetching ACLs for:', accountStr);

        // Attempt to list ACLs
        const acls = await client.listACLsByPrincipal([account]);
        console.log('ACLs result:', JSON.stringify(acls, null, 2));
    } catch (err) {
        console.error('Error fetching ACLs:');
        if (err instanceof Error) {
            console.error(err.message);
            console.error(err.stack);
        } else {
            console.error(err);
        }
    }
};

run().catch(console.error);
