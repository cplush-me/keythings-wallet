/**
 * Base64 Encoding/Decoding Utilities
 * Uses @keetanetwork/keetanet-client's buffer utilities for consistency
 */

import * as KeetaNet from '@keetanetwork/keetanet-client';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Encode a string to base64
 *
 * @param str - String to encode
 * @returns Base64 encoded string
 */
export function encodeBase64(str: string): string {
	const bytes = textEncoder.encode(str);
	// Create a copy to ensure we have a proper ArrayBuffer
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	return (KeetaNet.lib.Utils.Buffer.EncodeBase64(buffer));
}

/**
 * Decode a base64 string
 *
 * @param str - Base64 encoded string
 * @returns Decoded string
 */
export function decodeBase64(str: string): string {
	const decoded = new Uint8Array(KeetaNet.lib.Utils.Buffer.DecodeBase64(str));
	return (textDecoder.decode(decoded));
}

/**
 * Encode bytes to base64 string
 *
 * @param bytes - Uint8Array to encode
 * @returns Base64 encoded string
 */
export function bytesToBase64(bytes: Uint8Array): string {
	// Create a copy to ensure we have a proper ArrayBuffer
	// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
	const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
	return (KeetaNet.lib.Utils.Buffer.EncodeBase64(buffer));
}

/**
 * Decode base64 string to bytes
 *
 * @param str - Base64 encoded string
 * @returns Decoded Uint8Array
 */
export function base64ToBytes(str: string): Uint8Array {
	return (new Uint8Array(KeetaNet.lib.Utils.Buffer.DecodeBase64(str)));
}
