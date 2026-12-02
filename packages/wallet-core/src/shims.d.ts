// Shims for @noble packages to bypass TS resolution issues in this repository
// These packages are ESM and installed, but tsc config is struggling to resolve their exports.

declare module '@noble/curves/ed25519.js' {
	export const x25519: {
		getPublicKey: (secretKey: Uint8Array) => Uint8Array;
		getSharedSecret: (secretKeyA: Uint8Array, publicKeyB: Uint8Array) => Uint8Array;
		scalarMult: (scalar: Uint8Array, u: Uint8Array) => Uint8Array;
		scalarMultBase: (scalar: Uint8Array) => Uint8Array;
		keygen: (seed?: Uint8Array) => { secretKey: Uint8Array; publicKey: Uint8Array };
		utils: {
			randomSecretKey: () => Uint8Array;
		};
		GuBytes: Uint8Array;
		lengths: { n: number; p: number };
	};
	export const ed25519: {
		getPublicKey: (privateKey: Uint8Array) => Uint8Array;
		sign: (message: Uint8Array, privateKey: Uint8Array) => Uint8Array;
		verify: (signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array) => boolean;
		utils: {
			randomPrivateKey: () => Uint8Array;
		};
	};
}

declare module '@noble/curves/secp256k1.js' {
	export const secp256k1: {
		getSharedSecret: (
			privateKey: Uint8Array,
			publicKey: Uint8Array,
			isCompressed?: boolean
		) => Uint8Array;
		getPublicKey: (privateKey: Uint8Array, isCompressed?: boolean) => Uint8Array;
		sign: (
			message: Uint8Array,
			privateKey: Uint8Array,
			options?: { prehash?: boolean }
		) => { toCompactRawBytes: () => Uint8Array };
		verify: (
			signature: Uint8Array,
			message: Uint8Array,
			publicKey: Uint8Array,
			options?: { prehash?: boolean }
		) => boolean;
		utils: {
			randomSecretKey: () => Uint8Array;
		};
	};
}

declare module '@noble/ciphers/chacha.js' {
	export const xchacha20poly1305: (key: Uint8Array, nonce: Uint8Array) => {
		encrypt: (data: Uint8Array) => Uint8Array;
		decrypt: (data: Uint8Array) => Uint8Array;
	};
}

declare module '@noble/hashes/hkdf.js' {
	// salt and info are optional per RFC 5869; the published types declare them
	// as `Uint8Array | undefined`. This ambient shim is global, so narrowing them
	// here would reject valid calls anywhere in the program.
	export const hkdf: (
		hash: (msg: Uint8Array) => Uint8Array,
		ikm: Uint8Array,
		salt: Uint8Array | undefined,
		info: Uint8Array | undefined,
		length: number
	) => Uint8Array;
}

declare module '@noble/hashes/sha2.js' {
	export const sha256: (msg: Uint8Array) => Uint8Array;
	export const sha512: (msg: Uint8Array) => Uint8Array;
}

declare module '@scure/base' {
	export const base64: {
		encode: (data: Uint8Array) => string;
		decode: (str: string) => Uint8Array;
	};
}
