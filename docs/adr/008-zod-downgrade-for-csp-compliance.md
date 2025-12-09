# 8. Downgrade Zod to v3 for CSP Compliance

Date: 2025-12-10

## Status

Superseded by ADR-009 (Upgrade Zod to v4 - CSP Compliance Resolved)

## Context

The browser extension environment enforces a strict Content Security Policy (CSP), specifically prohibiting `unsafe-eval` in Manifest V3.

Our project was using `zod` v4 (specifically v4.1.12), which utilizes `new Function` and `eval`-like mechanisms under the hood to compile schemas into highly optimized JavaScript code for performance. This optimization technique triggers CSP violations in the extension environment, causing the extension to fail validation or execution in strict environments.

The error observed was:
`Refused to evaluate a string as JavaScript because 'unsafe-eval' is not an allowed source of script in the following Content Security Policy directive...`

## Decision

We have decided to downgrade `zod` from v4.x to v3.x (specifically `^3.23.8`).

Zod v3 uses standard iteration and recursion for schema validation instead of dynamic code generation. This implementation is fully compliant with strict CSP environments and does not require `unsafe-eval`.

## Consequences

### Positive
*   **CSP Compliance:** The extension is now compliant with Manifest V3 security requirements regarding `unsafe-eval`.
*   **Security:** Eliminates the use of dynamic code execution for validation, reducing the attack surface.
*   **Store Approval:** Removes a potential blocker for publishing to the Chrome Web Store and other extension marketplaces.

### Negative
*   **Performance:** Zod v3 is generally slower than v4 due to the lack of compiled validators. However, for the scale of data handled in a typical wallet extension (user inputs, transaction parameters), this performance difference is negligible and unnoticeable to the user.
*   **Syntactic Sugar Loss:** We lose access to some convenience methods introduced in v4 (or newer v3 builds targeting v4 parity):
    *   `z.looseObject(...)` is not available. We must use `z.object(...).passthrough()` instead.
    *   `z.treeifyError(...)` is not available. We must use `error.format()` for error logging.
*   **Migration Effort:** Required refactoring existing schemas to replace `looseObject` and `treeifyError`.

### Risks
*   **Type Inference:** Zod v4 has improved TypeScript inference capabilities. Downgrading might theoretically degrade inference performance for extremely complex or deep recursive types, though no such issues have been observed in our current codebase.

## References

*   Zod Issue regarding CSP: https://github.com/colinhacks/zod/issues/132
*   Manifest V3 CSP documentation: https://developer.chrome.com/docs/extensions/mv3/csp/
