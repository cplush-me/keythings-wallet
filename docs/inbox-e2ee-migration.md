# Inbox E2EE Migration (Authenticated Compact V4)

## Purpose
Replace the legacy, unauthenticated inbox E2EE pipeline with a security-first design that prevents replay attacks and impersonation while remaining entirely on-chain.

## Decision Summary
- **Architecture**: On-chain "Memo-only" payloads (No off-chain storage).
- **Format**: Binary-packed `Compact V4` format encoded as Base64.
- **Capacity**: ~77 bytes max PLAINTEXT length.
- **Security**: Authenticated Encryption (Encrypt-then-Sign with recipient binding) using the sender account's key algorithm.
- **Legacy**: Reject non-V4 payloads outright.

## Security Model
1.  **Authenticated Origin**: Sender signs the payload hash with their account key. Verifier checks against sender address from transaction metadata (never from memo fields).
2.  **Recipient Binding**: Signed data includes the recipient address/public key and chain ID from transaction metadata to prevent memo replay across recipients or chains.
3.  **Replay Resistance**:
    -   Payload includes an 8-byte Timestamp.
    -   Receiver validates timestamp against transaction block time (or inclusion time), rejecting if timestamp is too far in the future (e.g., > 5 minutes skew).
    -   Receiver deduplicates using `txHash` and optionally caches `msgId` (signature) to flag copied memos across transactions.
4.  **Integrity**: ChaCha20-Poly1305 AEAD ensures ciphertext hasn't been tampered with.

## Data Specification: Compact V4

The memo field is a **Standard Base64** string.
Decoded bytes layout (Total ~192 bytes max):

```text
[Prefix (3b) ] [Timestamp (8b)] [Signature (64b)] [Nonce (24b)] [Ciphertext (N bytes)] [Tag (16b)]
```

### Field Definitions

| Field | Length | Description |
| :--- | :--- | :--- |
| **Prefix** | 3 bytes | Identification magic bytes. ASCII `v4d` (version 4 direct). |
| **Timestamp** | 8 bytes | Int64 Big Endian. Unix milliseconds. Used for replay window. |
| **Signature** | 64 bytes | Account-key signature of `SHA256(Prefix || Timestamp || Nonce || Ciphertext || Tag || Recipient || ChainId)`. <br/>Uses ECDSA secp256k1 for standard Keeta accounts, or Ed25519 for Ed25519 accounts. |
| **Nonce** | 24 bytes | XChaCha20 nonce (random). |
| **Ciphertext** | N bytes | `XChaCha20(Plaintext)` |
| **Tag** | 16 bytes | Poly1305 Authentication Tag (appended by encryption lib). |

### Capacity Calculation
- **Max Memo (Base64)**: 256 chars
- **Max Binary**: $256 * 3 / 4 = 192$ bytes.
- **Fixed Overhead**: $3 + 8 + 64 + 24 + 16 = 115$ bytes.
- **Max Plaintext**: $192 - 115 = 77$ bytes.
> **Note on UTF-8**: The 77-byte limit applies to the *byte length* of the text. ASCII characters are 1 byte, but emojis and special characters can be up to 4 bytes each. The UI must enforce a UTF-8 byte count, not just a character count.

## cryptographic Specifications

### 1. Key Derivation (ECDH-HKDF)
Before encryption/decryption, the shared symmetric key is derived as follows:
```
If the sender/recipient keys are **secp256k1** (default Keeta accounts):
```
SharedSecret = secp256k1.getSharedSecret(SenderPrivateKey, RecipientPublicKey) // drop leading format byte
Salt = "" (empty string)
Info = "keythings-messaging-v4"
Key = HKDF-SHA256(SharedSecret, Salt, Info, Length=32)
```

If the sender/recipient keys are **Ed25519**:
```
SharedSecret = X25519(SenderPrivateKey, RecipientPublicKey)
Salt = "" (empty string)
Info = "keythings-messaging-v4"
Key = HKDF-SHA256(SharedSecret, Salt, Info, Length=32)
```
```

### 2. ChainID Encoding
for the `ChainIdBytes` signature input:
- **Format**: UTF-8 String bytes.
- **Values**: "main", "test".

## Canonicalization & Signing

### 1. Construction
1.  Generate `Nonce` (24 bytes).
2.  Derive Key (see above).
3.  Encrypt: `[Ciphertext, Tag] = XChaCha20Poly1305_Encrypt(Key, Nonce, Plaintext)`.
4.  Get `Timestamp` (current millis).
5.  Construct `SignedData = SHA256(Prefix || Timestamp || Nonce || Ciphertext || Tag || RecipientAddressBytes || ChainIdBytes)`.
6.  Sign: `Signature = Sign(SenderPrivateKey, SignedData)` using the sender account key algorithm.
7.  Pack: `Bytes = Prefix || Timestamp || Signature || Nonce || Ciphertext || Tag`.
8.  Encode: `Memo = Base64(Bytes)`.

### 2. Verification
1.  Decode Base64.
2.  Check `Prefix` == `v4d`.
3.  Parse `Timestamp`. **Reject** if `Timestamp > (TxBlockTime + 5 minutes)`; optionally enforce a max age window if needed for UI hygiene.
4.  Extract `Signature`.
5.  Derive Key (using Sender Public Key from Tx and Recipient Private Key).
6.  Reconstruct `SignedData` using:
    - Payload fields (Prefix, Timestamp, Nonce, Ciphertext, Tag)
    - `RecipientAddressBytes` (from Transaction Metadata)
    - `ChainIdBytes` (UTF-8 "mainnet" or "testnet")
7.  **Verify**: `Verify(Signature, SignedData, SenderPublicKeyFromTx)` using the sender account key algorithm. **Reject** if invalid.
8.  Check `txHash` against Dedup Cache; optionally check `Signature` to flag memo copies. **Reject** if found.
9.  Decrypt: `Plaintext = XChaCha20Poly1305_Decrypt(Key, Nonce, Ciphertext, Tag)`.

## Implementation Tasks

### Phase 1: Wallet-Core (Crypto)
- [x] Add `AuthenticatedEnvelopeV4` class to `wallet-core/src/messaging/`.
- [x] Implement `pack()` and `unpack()` methods following the byte layout above.
- [x] Unit tests for boundary conditions (max length, replay window).

### Phase 2: Send Flow (Extension)
- [x] Update `ComposeMessage.tsx` input validation to hard limit at 77 bytes (UTF-8 length).
- [x] Switch `sendMessage` intent to use `AuthenticatedEnvelopeV4`.

### Phase 3: Receive Flow (Extension)
- [x] Update `MessagingService` sync logic.
- [x] If `v4d` prefix detected -> Verify Signature & Timestamp.
- [x] If verification fails -> Mark as `integrity-failure` (Red Warning in UI).
- [x] Reject legacy payloads (non-V4).
