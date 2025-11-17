---
name: Bug report
about: Report a reproducible problem in the Keythings Wallet or @keetanetwork/wallet-core
labels: bug
---

## Summary

Describe the bug and which part of the project is affected:

- [ ] Browser extension (Keythings Wallet)
- [ ] `@keetanetwork/wallet-core`
- [ ] Tests / tooling

## Steps to Reproduce

1. 
2. 
3. 

## Expected Behavior

What did you expect to happen?

## Actual Behavior

What actually happened? Include any error messages.

## Environment

- OS: (e.g. Windows 11, macOS 15, Ubuntu 22.04)
- Browser & version (if extension-related):
- Node.js version: `node --version`
- Bun version: `bun --version`
- Commit hash / branch:

## Logs & Screenshots

> Do **not** include mnemonics, private keys, access tokens, or other secrets.

Paste relevant logs, stack traces, or screenshots here.

## Security Impact

Does this bug have any security implications (key exposure, transaction tampering, account takeover, privacy leak, etc.)?

- [ ] No known security impact
- [ ] Potential security impact (describe below)

If you believe this is a security vulnerability, **do not** share exploit details here. Instead, follow the process in `SECURITY.md`.

## Validation Checklist

Before submitting, please run (where applicable):

- [ ] `bun run lint`
- [ ] `bun run build` (once)
- [ ] `bun run test` or targeted test commands
- [ ] `bun audit`

List any failures or warnings you encountered while running these commands.
