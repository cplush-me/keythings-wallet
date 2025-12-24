# Keythings Wallet Extension

## Secure Messaging Architecture
The extension implements a secure, end-to-end encrypted (E2EE) messaging system using **ECIES** (Elliptic Curve Integrated Encryption Scheme). This ensures that message content is opaque to all intermediaries, including the blockchain layer and relays.

### Cryptographic Primitives
- **Key Exchange**: `X25519` (Ephemeral-Static ECDH)
  - **Sender**: Generates a fresh ephemeral keypair for every message.
  - **Recipient**: Authenticates using a static X25519 public key derived deterministically from their Ed25519 wallet seed.
- **Encryption**: `XChaCha20-Poly1305`
  - Authenticated encryption with additional data (AEAD).
  - Uses a 24-byte random nonce for high collision resistance.
- **Key Derivation**: `HKDF-SHA256`
  - Derives the 32-byte symmetric encryption key from the ECDH shared secret.

### Security Model
1.  **End-to-End Confidentiality**: Encryption occurs locally on the client before transmission. Decryption occurs only on the recipient's client after key derivation.
2.  **Anonymous Sender Payload**: The encrypted payload itself does not contain sender identifiers. Sender authentication relies on the digital signature of the blockchain transaction that carries the memo.
3.  **No Forward Secrecy (PFS)**: The recipient's private decryption key is derived from their master wallet seed (`ed25519SeedToX25519Private`). This means if the wallet seed is compromised, historical messages can be retroactively decrypted. This is a trade-off to allow state recovery primarily solely from the seed phrase.

### Data Flow
1.  **Packing**: `messaging-crypto.ts` -> `packEncryptedMemo()`
    - Generates ephemeral key.
    - Computes shared secret.
    - Encrypts content.
    - Returns `v7m:<base64-payload>`.
2.  **Unpacking**: `messaging-crypto.ts` -> `unpackEncryptedMemo()`
    - Parses header (`v7m:`).
    - Extracts ephemeral public key.
    - Derives shared secret using recipient's private scalar.
    - Decrypts and authenticates content.
