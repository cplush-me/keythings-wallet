# ADR 004: Broad Content Script Injection Scope

- **Status**: Accepted
- **Date**: 2025-11-29
- **Owner**: Keythings Wallet maintainers
- **Related**: ADR-003 (Permission and Capability Model)

## Context

Browser extension wallets must inject provider scripts into web pages to enable dApp connectivity. The wallet faces a design choice: inject selectively into a curated allowlist, or inject broadly and enforce runtime validation.

Industry-leading wallets (MetaMask, Coinbase Wallet, Phantom) inject into all HTTP/HTTPS pages via wildcard content script matches. This maximizes dApp compatibility but significantly increases the extension's attack surface, as wallet code executes in every browsing context.

Conservative alternatives (allowlist-only injection) reduce attack surface but create friction:
- dApp developers must request addition to the allowlist
- Users cannot connect to new/unlisted dApps without extension updates
- Breaks the open web3 philosophy of permissionless innovation

## Decision

We will use **broad content script injection** with **strict runtime validation**, matching the MetaMask-compatible pattern:

```javascript
content_scripts: [{
  matches: [
    'https://*/*',    // All HTTPS sites
    'http://*/*',     // All HTTP sites (for runtime filtering)
    // ... explicit dev origins
  ],
  js: ['inject-provider.js'],
  run_at: 'document_start',
  all_frames: true
}]
```

**Runtime enforcement** (`src/lib/origin-policy.ts`):
- **HTTPS origins**: Injection allowed, connection requires user approval
- **HTTP origins**: Only explicit dev allowlist (`localhost:3000`, etc.)
- **Other schemes**: Blocked (`file://`, `chrome-extension://`, etc.)

## Rationale

### Why Broad Injection
1. **dApp Compatibility**: Matches MetaMask behavior, ensuring ecosystem compatibility
2. **User Experience**: No friction for users discovering new dApps
3. **Open Innovation**: Permissionless - no centralized gatekeeping
4. **Industry Standard**: Aligns with all major wallet implementations

### Why Not Allowlist-Only
1. **Maintenance Burden**: Centralized curation becomes bottleneck
2. **User Friction**: Users blocked from emerging dApps
3. **Ecosystem Hostile**: Contradicts web3 permissionless ethos
4. **Competitive Disadvantage**: Users expect MetaMask-level compatibility

## Security Mitigations

### Layer 1: Content Script Isolation
- Content script has minimal privileges
- No direct access to wallet state or secrets
- Cannot initiate transactions without user approval

### Layer 2: Origin Policy Enforcement
```typescript
// src/lib/origin-policy.ts
export function isSupportedOrigin(origin: string, protocol: string): boolean {
  if (protocol === 'https:') return true;  // Allow with runtime checks
  if (protocol === 'http:') return DEV_ORIGINS.has(origin);  // Explicit allowlist
  return false;  // Reject file://, chrome-extension://, etc.
}
```

### Layer 3: User Approval Required
- First connection requires explicit user approval
- Per-origin permission grants
- Revocable at any time via Connected dApps UI

### Layer 4: Request Validation
- All RPC requests validated in background service worker
- Input sanitization on all user-facing data
- Transaction details displayed for confirmation

### Layer 5: CSP Protection
- Extension pages protected by strict CSP
- No `unsafe-inline` or `unsafe-eval`
- Prevents XSS even if content script compromised

## Risks and Acceptance

### Accepted Risks
1. **Code Execution Everywhere**: Wallet code runs on all web pages
   - **Mitigation**: Content script is minimal, heavily audited
   - **Acceptance**: Industry standard, necessary for compatibility

2. **Privacy Fingerprinting**: Wallet presence detectable on all sites
   - **Mitigation**: Content script doesn't expose user data
   - **Acceptance**: Non-unique (all wallets behave this way)

3. **Increased Attack Surface**: More code execution contexts
   - **Mitigation**: Defense-in-depth with runtime validation
   - **Acceptance**: Trade-off for usability and compatibility

### Risk Reduction Strategies
- **Minimize Content Script Logic**: Keep injectable code minimal
- **Regular Security Audits**: Quarterly review of content script
- **Bug Bounty Program**: Incentivize disclosure of vulnerabilities
- **Monitoring**: CSP violation reporting and error tracking

## Consequences

### Positive
- ✅ Full dApp ecosystem compatibility
- ✅ Zero-friction user experience for discovering dApps
- ✅ Matches user expectations from MetaMask experience
- ✅ Supports permissionless innovation

### Negative
- ⚠️ Larger attack surface than allowlist approach
- ⚠️ Content script executes in all browsing contexts
- ⚠️ Requires strong runtime validation discipline

### Monitoring
- Track CSP violations via error reporting
- Monitor for unusual injection patterns
- Audit content script quarterly
- Review user-reported security incidents

## Alternatives Considered

### 1. Curated Allowlist Only
**Rejected**: Creates centralized gatekeeping, poor UX, ecosystem incompatible

### 2. Opt-In Per-Site Injection
**Rejected**: Forces users to manually enable each dApp, high friction

### 3. Dynamic Content Script Registration (MV3 API)
**Rejected**: Doesn't solve the allowlist problem, adds complexity

### 4. Two-Tier Model (Allowlist + Manual Add)
**Rejected**: Complicated UX, still requires manual intervention

## Implementation Status

- ✅ Broad injection configured in `src/manifest-data.ts`
- ✅ Runtime origin policy enforced in `src/lib/origin-policy.ts`
- ✅ Content script isolation in `src/content-scripts/inject-provider.ts`
- ✅ User approval flow in `src/popup/ConnectionApproval.tsx`
- ✅ Security test coverage in `tests/security/`

## Review and Evolution

This decision will be reviewed:
- **Quarterly**: As part of security audit cycle
- **Major Incidents**: If vulnerabilities discovered in injection model
- **Ecosystem Changes**: If industry standards evolve
- **User Feedback**: If significant UX or security concerns emerge

## References

- `src/manifest-data.ts` - Content script configuration
- `src/lib/origin-policy.ts` - Runtime origin validation
- `src/content-scripts/inject-provider.ts` - Minimal content script
- MetaMask manifest.json - Industry reference implementation
- [Chrome Extension Security Best Practices](https://developer.chrome.com/docs/extensions/mv3/security/)
