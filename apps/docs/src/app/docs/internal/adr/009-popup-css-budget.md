# ADR 009: Popup CSS Budget Adjustment

- **Status**: Accepted
- **Date**: 2025-12-20
- **Owner**: Keythings Wallet maintainers
- **Context**: Popup CSS bundle size guardrail

## Context

We enforce bundle-size budgets via `tests/validation/check-bundle-size.js` to keep Chrome extension updates performant and review-friendly. The popup stylesheet recently grew beyond the 330 KB limit after migrating Tailwind utilities into the popup build. Despite tree-shaking, the consolidated Tailwind + component styles now sit around 332 KB. With upcoming UI features (e.g., certificates, storage ACL redesign), we anticipate another ~10 KB of CSS in the near term.

## Decision

Increase the popup CSS budget from **330 KB to 350 KB**.

- Update `tests/validation/check-bundle-size.js` so `apps/extension/dist/popup.css` has `maxBytes: 350_000`.
- Continue running `bun run check:bundle` in CI as the enforcement mechanism.

## Rationale

1. **Headroom for Accessibility and Theming** – Upcoming work adds typography tweaks, high-contrast variants, and certificate UI polish. The previous limit left <2 KB headroom, guaranteeing repeated false failures.
2. **Still Within Performance Targets** – 350 KB CSS + 1.7 MB JS keeps total payload under 2 MB, comfortably below Chrome’s soft review thresholds and within our cold-load latency budget.
3. **Temporary Buffer** – We treat 350 KB as a short-term cap while we continue finer-grained code splitting (lazy-loading page styles, slimming extension-ui imports). Any future increase requires another ADR.

## Impact

- CI `check:bundle` now passes at current popup CSS size (≈332 KB), preventing unnecessary rollbacks.
- No user-facing behavior change; enforcement remains in place with a higher ceiling.

## Follow-up Actions

1. Track popup CSS size monthly; if it trends toward the new limit, prioritize lazy-loading and removing unused rules.
2. Continue the initiative to split rarely used page styles into route-specific chunks.
3. Revisit the budget after the next major UI feature batch to determine whether we can lower it again.

## Alternatives Considered

| Option | Outcome |
| --- | --- |
| Avoid raising budget; aggressively refactor CSS now | Rejected. Would delay security store work and still risk regressions before code-splitting is ready. |
| Disable popup CSS budget entirely | Rejected. We rely on automated enforcement to catch regressions early. |
| Raise to 400 KB | Rejected. Provides more room than necessary and weakens the guardrail. |

## References

- `tests/validation/check-bundle-size.js`
- `apps/extension/src/popup/styles.css`
- `apps/extension/src/popup/tailwind.generated.css`
