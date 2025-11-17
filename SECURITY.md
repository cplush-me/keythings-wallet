# Security Policy

We take the security of the Keeta ecosystem seriously. This repository contains the Keythings Wallet browser extension and the reusable `@keetanetwork/wallet-core` library. Both are intended to be used in security‑sensitive contexts, including key management and transaction signing.

## Reporting a Vulnerability

If you believe you have found a security vulnerability in this project, **do not open a public GitHub issue**.

Instead, please:

1. **Email the Keythings Wallet team** at `mow@keythings.xyz` with the subject line `Keythings Wallet Security Report`.
2. Include the following details whenever possible:
   - A description of the issue and the components affected (browser extension, `@keetanetwork/wallet-core`, or both).
   - Steps to reproduce the issue.
   - Any relevant logs, proof‑of‑concept code, or screenshots.
   - The potential impact (e.g. key/seed exposure, transaction tampering, account takeover, privacy leak).
3. If the issue involves a third‑party dependency, please include the dependency name and version.

You can optionally encrypt your report using PGP if the security contact provides a public key; if so, include a link or fingerprint in your report request.

## Scope

This security policy covers:

- The Keythings Wallet browser extension contained in this repository.
- The `@keetanetwork/wallet-core` package under `packages/wallet-core`.

Other Keeta products and services (node software, hosted APIs, SDKs in other languages, etc.) may have their own security policies and reporting channels. When in doubt, refer to the official Keeta documentation.

## Vulnerability Handling Process

When a vulnerability report is received, we will:

1. Acknowledge receipt as quickly as possible.
2. Investigate and verify the issue.
3. Determine the affected versions and impact.
4. Develop and test a fix.
5. Coordinate a release of patched versions.
6. Publish security notes or advisories as appropriate.

We aim to keep reporters informed of progress at key points in the investigation and remediation process.

## Safe Harbor

We ask researchers to:

- Avoid accessing, modifying, or destroying user data.
- Avoid impacting the availability of the Keeta Network or related services.
- Respect applicable laws and regulations.

In return, we will not pursue legal action against good‑faith security research that follows this policy, and we will work with you to understand and remediate the issue.

## Best Practices for Integrators

If you are building on top of this repository:

- Treat mnemonics, private keys, and other secrets as highly sensitive.
- Do not log secrets, seed phrases, or raw signing material.
- Use secure storage mechanisms appropriate for the host platform.
- Validate all untrusted input and network responses.
- Keep your dependencies up to date and monitor for advisories.

For additional architectural and security guidance, refer to the official Keeta documentation and security sections in the Keeta knowledge base.
