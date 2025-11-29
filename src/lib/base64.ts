import * as KeetaNet from '@keetanetwork/keetanet-client';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function encodeBase64(str: string): string {
  const bytes = textEncoder.encode(str);
  return(KeetaNet.lib.Utils.Buffer.EncodeBase64(bytes.buffer));
}

export function decodeBase64(str: string): string {
  const decoded = new Uint8Array(KeetaNet.lib.Utils.Buffer.DecodeBase64(str));
  return(textDecoder.decode(decoded));
}
