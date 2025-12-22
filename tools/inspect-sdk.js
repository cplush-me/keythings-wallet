/* eslint-disable no-console */
const KeetaNet = require('@keetanetwork/keetanet-client');
const util = require('util');

async function inspectSDK() {
	const seed = new Uint8Array(32).fill(1);
	const account = KeetaNet.lib.Account.fromSeed(seed.buffer, 0);

	console.log('--- Account Object Inspection ---');
	console.log('Direct keys:', Object.keys(account));
	console.log('Prototype keys:', Object.getOwnPropertyNames(Object.getPrototypeOf(account)));

	// Check deep prototype chain
	let proto = Object.getPrototypeOf(account);
	while (proto && proto !== Object.prototype) {
		console.log('Proto:', proto.constructor.name);
		console.log('  Methods:', Object.getOwnPropertyNames(proto));
		proto = Object.getPrototypeOf(proto);
	}

	// Check specific methods of interest
	const interesting = ['sign', 'verify', 'encrypt', 'decrypt', 'derive', 'shared', 'secret', 'diffie', 'ecdh'];
	console.log('\n--- Searching for methods ---');

	const findMethods = (obj) => {
		let props = new Set();
		let p = obj;
		while (p && p !== Object.prototype) {
			Object.getOwnPropertyNames(p).forEach(n => props.add(n));
			p = Object.getPrototypeOf(p);
		}
		return Array.from(props).filter(n => interesting.some(i => n.toLowerCase().includes(i)));
	};

	console.log('Found methods:', findMethods(account));

	// Inspect KeetaNet.lib.Utils
	console.log('\n--- KeetaNet.lib.Utils ---');
	if (KeetaNet.lib.Utils) {
		console.log(findMethods(KeetaNet.lib.Utils));
		console.log('Keys:', Object.keys(KeetaNet.lib.Utils));
	}
}

inspectSDK().catch(console.error);
