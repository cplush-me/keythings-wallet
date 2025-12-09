# 9. Upgrade Zod to v4 - CSP Compliance Resolved

Date: 2025-12-10

## Status

Accepted (Supersedes ADR-008)

## Context

ADR-008 documented the decision to downgrade from Zod v4.1.12 to v3.x due to CSP violations. Zod v4.1.12 used `new Function` and `eval`-like mechanisms that triggered `unsafe-eval` CSP violations in Manifest V3 browser extensions.

Since that decision, the Zod maintainers have addressed the CSP compliance issues in subsequent v4 releases. Additionally, the missing dependency (`zod`) was causing widespread TypeScript type resolution failures in CI, resulting in 2700+ `@typescript-eslint/no-unsafe-*` lint errors.

Testing on Zod v4.1.13 confirms:
- No CSP violations during extension runtime
- Modern API support (`.loose()`, `JSON.stringify(error)`)
- Full TypeScript type inference working correctly
- Zero lint errors after migration

## Decision

We have decided to **upgrade** `zod` from v3.23.8 to v4.1.13.

**Rationale:**
1. **CSP Compliance Resolved:** Zod v4.1.13 does not trigger `unsafe-eval` violations
2. **Type Safety Required:** Missing `zod` dependency caused 2700+ type errors in strict CI environments
3. **API Modernization:** Zod v4 provides better APIs (`.loose()` vs `.passthrough()`, improved error handling)
4. **Performance:** Zod v4's optimizations are now CSP-compliant and provide better validation performance
5. **Ecosystem Alignment:** Dependencies like `zod-validation-error@3.4.0` require Zod v4 compatibility

## Consequences

### Positive
- **Type Safety Restored:** TypeScript can properly infer types from Zod schemas, eliminating unsafe type errors
- **CSP Compliance Maintained:** No `unsafe-eval` violations in Zod v4.1.13
- **Better DX:** Modern APIs like `.loose()` improve code readability
- **Performance:** Faster validation with CSP-compliant optimizations
- **Future-Proof:** Aligns with active Zod development (v3 is in maintenance mode)

### Negative
- **Migration Required:** Updated deprecated APIs across codebase:
  - `.passthrough()` → `.loose()` (25 occurrences)
  - `.format()` → `JSON.stringify()` for logging (2 occurrences)
- **Vigilance Needed:** Must monitor for CSP regressions in future Zod updates

### Migration Summary
**Files updated:**
- 8 source files in `apps/extension/src`
- 3 test files in `tests/security/runners`
- Total: 27 API replacements

**API Changes:**
```typescript
// Before (Zod v3)
z.object({...}).passthrough()
parsed.error.format()

// After (Zod v4)
z.object({...}).loose()
JSON.stringify(parsed.error)
```

## Verification

**CSP Compliance Testing:**
- ✅ Extension builds without CSP violations
- ✅ Extension runs in Chrome without `unsafe-eval` errors
- ✅ All validation schemas execute successfully

**Lint Verification:**
- ✅ Reduced from 2700+ errors to 0
- ✅ All deprecated API warnings resolved
- ✅ TypeScript type inference working correctly

## References

- ADR-008 (superseded): Downgrade Zod to v3 for CSP Compliance
- Zod CSP Issue: https://github.com/colinhacks/zod/issues/132
- Zod v4 Release Notes: https://github.com/colinhacks/zod/releases
- Package: `zod@4.1.13`
- Override: `zod-validation-error@3.4.0` (requires Zod v4 compatibility)
