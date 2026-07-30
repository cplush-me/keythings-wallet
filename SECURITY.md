# Security Policy

We take the security of the Keeta ecosystem seriously. This repository contains the Keythings Wallet browser extension and the reusable `@keetanetwork/wallet-core` library. Both are intended to be used in security-sensitive contexts, including key management and transaction signing.

## Reporting a Vulnerability

If you believe you have found a security vulnerability in this project, **do not open a public GitHub issue**.

Instead, please:

1. **Email the Keythings Wallet team** at `info@keythings.xyz` with the subject line `Keythings Wallet Security Report`.
2. Include the following details whenever possible:
   - A description of the issue and the components affected (browser extension, `@keetanetwork/wallet-core`, or both).
   - Steps to reproduce the issue.
   - Any relevant logs, proof-of-concept code, or screenshots.
   - The potential impact (e.g. key/seed exposure, transaction tampering, account takeover, privacy leak).
3. If the issue involves a third-party dependency, please include the dependency name and version.

If you would prefer to report through GitHub, use [private vulnerability reporting](https://github.com/moww20/keythings-wallet-monorepo/security/advisories/new) on this repository. Reports filed that way stay private between you and the maintainers.

We do not currently publish a PGP key. If you need an encrypted channel before sending details, say so in an initial email and we will arrange one.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.8.x-beta` | Yes — current development line |
| `0.7.x-beta` | Yes — current Chrome Web Store release |
| `< 0.7.0` | No |

Because the project is pre-1.0, security fixes are generally released as a new minor version rather than backported.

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

## Incident Response Runbook

This section documents how the maintainers handle confirmed or highly likely vulnerabilities.

1. **Triage & classification**
   - Confirm the report is in scope for this repository.
   - Assign a severity using CVSS v3.1 (High/Critical issues are prioritised).
   - Identify whether user funds, keys, or privacy could be impacted.
2. **Reproduction & scoping**
   - Reproduce the issue in a controlled environment.
   - Determine which components are affected (extension, `wallet-core`, build tooling, tests).
   - Assess whether the issue is exploitable on current stable releases only or also on prereleases.
3. **Mitigation planning**
   - Design the smallest viable fix that fully removes or neutralises the vulnerability.
   - Where feasible, add regression tests (unit, integration, or security suites) that would have caught the issue.
   - Evaluate whether temporary mitigations (for example, disabling a feature flag) are warranted while a full fix is prepared.
4. **Implementation & validation**
   - Implement the fix on a private branch.
   - Run the standard quality gates from the monorepo README:
     - `bun run lint`
     - `bun run build` (once; re-run only if fixing build issues)
     - `bun run check:bundle`
     - `bun tests/validation/validate-manifest.js`
     - `bun run test:unit`, `bun run test:integration`, `bun run test:e2e`
     - `bun run security:all` for the security-focused suites
     - `bun audit`
   - Ensure new or updated tests clearly exercise the vulnerability and its fix.
5. **Release & advisory**
   - Prepare a patch release of the extension and/or `@keetanetwork/wallet-core`.
   - Document the issue, impact, and mitigation steps in a security advisory or changelog entry.
   - Where appropriate, notify integrators via the usual channels (for example, release notes or mailing lists).
6. **Post-incident review**
   - Capture lessons learned and update tests, tooling, or documentation.
   - Review whether similar issues could exist elsewhere in the codebase and schedule follow-up work if needed.

## Reporter Expectations & Timelines

While exact timelines may vary depending on severity and complexity, our target service levels are:

- **Acknowledgement**: initial response to the reporter within **24 hours** of receiving the report.
- **Triage update**: initial triage outcome (reproduced, in scope, out of scope, or needs more information) within **72 hours**.
- **Fix timeline**:
  - Critical/High severity: fix and coordinated release as quickly as reasonably possible, typically within **7-14 days**.
  - Medium severity: fix targeted for the next regular release.
  - Low/Informational: addressed as part of ongoing maintenance.

If you require stricter timelines (for example, due to contractual obligations), please mention this in your initial report so we can factor it into triage.

## Safe Harbor

We ask researchers to:

- Avoid accessing, modifying, or destroying user data.
- Avoid impacting the availability of the Keeta Network or related services.
- Respect applicable laws and regulations.

In return, we will not pursue legal action against good-faith security research that follows this policy, and we will work with you to understand and remediate the issue.

## Suppressed Dependency Advisories

`bun run audit` runs in CI and must pass. A small number of advisories are
explicitly suppressed via `--ignore` in the `audit` script. Every one is listed
here with its justification — if an advisory is suppressed and not documented in
this table, that is a bug, so please report it.

| Advisory | Package | Severity | Why it is suppressed |
| --- | --- | --- | --- |
| [GHSA-848j-6mx2-7j84](https://github.com/advisories/GHSA-848j-6mx2-7j84) | elliptic | Low | No patched release exists. Reached only through a transitive SDK path; the wallet's own signing uses `@noble/curves`, not `elliptic`. |
| [GHSA-v2wj-q39q-566r](https://github.com/advisories/GHSA-v2wj-q39q-566r) | vite | High | All five Vite advisories affect the **development server** (`server.fs.deny` bypasses, dev-server WebSocket file read, dev-time editor launch). Vite is a build-time dependency and no dev server is ever exposed by the shipped extension. Fixed in Vite 8, which requires migrating `@crxjs/vite-plugin` and `@vitejs/plugin-react`; tracked as a follow-up. |
| [GHSA-p9ff-h696-f583](https://github.com/advisories/GHSA-p9ff-h696-f583) | vite | High | As above. |
| [GHSA-fx2h-pf6j-xcff](https://github.com/advisories/GHSA-fx2h-pf6j-xcff) | vite | High | As above. |
| [GHSA-4w7w-66w2-5vf9](https://github.com/advisories/GHSA-4w7w-66w2-5vf9) | vite | Medium | As above. |
| [GHSA-v6wh-96g9-6wx3](https://github.com/advisories/GHSA-v6wh-96g9-6wx3) | vite | Medium | As above. |
| [GHSA-mh99-v99m-4gvg](https://github.com/advisories/GHSA-mh99-v99m-4gvg) | brace-expansion | High | Denial of service, reached only through ESLint's `minimatch@3.x`, which is development tooling and never ships. The fix is in `brace-expansion@5`, whose export shape is incompatible with `minimatch@3.x` — forcing it breaks lint outright. Resolves when the ESLint dependency chain drops `minimatch@3.x`. |
| [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) | uuid | Medium | The missing bounds check applies to `v3`, `v5`, and `v6` when an explicit `buf` argument is passed. This codebase uses `v4` and never passes `buf`. The vulnerable copies are transitive (`retire`, the KeetaNet SDK); forcing the fixed major across them risks breaking the SDK for a path the wallet does not exercise. |

Suppressions are reviewed whenever dependencies are updated. Three previous
suppressions (two `tar`, one `lodash`) were removed once those packages were
actually upgraded.

## Best Practices for Integrators

If you are building on top of this repository:

- Treat mnemonics, private keys, and other secrets as highly sensitive.
- Do not log secrets, seed phrases, or raw signing material.
- Use secure storage mechanisms appropriate for the host platform.
- Validate all untrusted input and network responses.
- Keep your dependencies up to date and monitor for advisories.

For additional architectural and security guidance, refer to the official Keeta documentation and security sections in the Keeta knowledge base.
