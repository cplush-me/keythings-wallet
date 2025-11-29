# ADR 006: Permissive Content Security Policy for External Endpoints

- **Status**: Accepted
- **Date**: 2025-11-29
- **Owner**: Keythings Wallet maintainers
- **Related**: ADR-005 (Permissive Host Permissions)

## Context

Content Security Policy (CSP) provides defense-in-depth against XSS and data exfiltration attacks by restricting network connections, script sources, and resource loading within extension pages.

For extension pages, we must balance:
- **Security**: Strict CSP to prevent XSS and malicious resource loading
- **Flexibility**: Allow connections to user-configured blockchain endpoints

Our CSP must permit network connections to arbitrary HTTPS/WSS endpoints while maintaining strong protections against common attack vectors.

## Decision

We will use a **strict CSP with permissive network connectivity**:

```javascript
content_security_policy: {
  extension_pages:
    "default-src 'self'; " +
    "script-src 'self'; " +
    "style-src 'self'; " +
    "object-src 'none'; " +
    "img-src 'self' data:; " +
    "connect-src 'self' https://* wss://*; " +  // Permissive for custom endpoints
    "font-src 'self'; " +
    "frame-src 'none'"
}
```

## Rationale

### Why Permissive connect-src

#### Design Requirement
Users must be able to configure custom resolver and anchor endpoints (see ADR-005). These endpoints are:
- User-operated nodes (any domain)
- Third-party RPC providers (various domains)
- Regional infrastructure (geographically distributed)

**Without** `connect-src 'self' https://* wss://*`:
- Users locked to hardcoded endpoints only
- Cannot add custom nodes without extension update
- Contradicts decentralization philosophy

#### Technical Alternative Analysis

**Option 1: Enumerate All Possible Endpoints**
```javascript
connect-src 'self'
  https://resolver1.keeta.network
  https://resolver2.keeta.network
  // ... hundreds of possible endpoints
```

**Rejected**:
- Impossible to enumerate all user nodes
- Requires extension update for new endpoints
- Defeats purpose of custom endpoint support

**Option 2: Use `connect-src *` (All Protocols)**
**Rejected**:
- Too permissive (allows `http://`, `ws://`, `file://`)
- Enables insecure connections
- No improvement over HTTPS/WSS-only approach

**Option 3: Dynamic CSP Updates**
**Rejected**:
- MV3 doesn't support runtime CSP modification
- Would require manifest reload per endpoint change
- Complex and poor UX

### Why Strict Everywhere Else

While `connect-src` is permissive, all other directives are **maximally restrictive**:

#### script-src 'self'
```javascript
script-src 'self'  // NO unsafe-inline, NO unsafe-eval, NO CDNs
```

**Prevents**:
- Inline script injection (XSS)
- `eval()` and `new Function()` (code injection)
- Third-party script loading (supply chain attacks)

**Impact**: Complete protection against script-based XSS

#### style-src 'self'
```javascript
style-src 'self'  // NO inline styles, NO external stylesheets
```

**Prevents**:
- CSS-based data exfiltration
- Inline style injection attacks

#### object-src 'none'
```javascript
object-src 'none'  // NO plugins
```

**Prevents**:
- Flash/Java/ActiveX plugin exploitation
- Legacy plugin-based attacks

#### frame-src 'none'
```javascript
frame-src 'none'  // NO iframes
```

**Prevents**:
- Clickjacking attacks
- Malicious iframe injection
- UI redressing

#### img-src 'self' data:
```javascript
img-src 'self' data:  // Local images + data URIs only
```

**Allows**:
- Extension bundled images (`'self'`)
- Base64-encoded images (`data:` - for token icons)

**Prevents**:
- External image tracking pixels
- Image-based data exfiltration
- Third-party hosted content

## Security Analysis

### CSP Strength Assessment

| Directive | Setting | Security Level | Justification |
|-----------|---------|----------------|---------------|
| `default-src` | `'self'` | ✅ Maximal | Deny-by-default |
| `script-src` | `'self'` | ✅ Maximal | No inline, no eval, no CDN |
| `style-src` | `'self'` | ✅ Maximal | No inline, no external |
| `object-src` | `'none'` | ✅ Maximal | Complete plugin block |
| `frame-src` | `'none'` | ✅ Maximal | Complete iframe block |
| `font-src` | `'self'` | ✅ Maximal | Bundled fonts only |
| `connect-src` | `https://* wss://*` | ⚠️ Permissive | **Intentional trade-off** |
| `img-src` | `'self' data:` | ✅ Strong | Local + data URIs |

**Overall Assessment**: **Strong CSP with single intentional exception**

### Threat Model Coverage

#### ✅ Fully Mitigated Threats

1. **XSS via Script Injection**
   - `script-src 'self'` prevents all inline and external scripts
   - No `unsafe-inline`, no `unsafe-eval`

2. **UI Clickjacking**
   - `frame-src 'none'` prevents iframe embedding
   - No UI redressing possible

3. **Plugin Exploitation**
   - `object-src 'none'` blocks all plugin content

4. **CSS Data Exfiltration**
   - `style-src 'self'` prevents inline styles with background-image URLs

5. **Third-party Resource Loading**
   - All directives except `connect-src` locked to `'self'`

#### ⚠️ Partially Mitigated Threats

6. **Network Data Exfiltration**
   - **Threat**: Compromised code could send data to attacker endpoint
   - **Mitigation**: `connect-src https://* wss://*` limits to TLS
   - **Acceptance**: 
     - No `http://` or `ws://` (prevents MITM)
     - No `file://` or `data:` (prevents local data access)
     - User controls which endpoints are added
     - Request validation at application layer

### Defense-in-Depth Layers

Even with permissive `connect-src`, multiple security layers remain:

1. **Layer 1: CSP** - Prevents most XSS and injection
2. **Layer 2: Input Sanitization** - All user input sanitized ([`ui-security.ts`](file:///d:/keythings-monorepo/src/lib/ui-security.ts))
3. **Layer 3: Request Validation** - RPC requests validated before sending
4. **Layer 4: Response Validation** - All endpoint responses validated
5. **Layer 5: User Configuration** - Only user-added endpoints contacted
6. **Layer 6: TLS Enforcement** - All connections encrypted (HTTPS/WSS)

## Risks and Acceptance

### Accepted Risks

#### 1. Data Exfiltration if Code Compromised
**Scenario**: Attacker achieves code execution (e.g., supply chain attack)

**Risk**: Could send data to attacker-controlled HTTPS endpoint

**Mitigation**:
- Dependency pinning and audit (`package.json` overrides)
- Regular security audits
- Subresource Integrity (SRI) for vendor scripts
- Code review for all changes

**Why Acceptable**:
- If attacker achieves code execution, game is already over
- CSP prevents *injection* attacks, not supply chain
- Same risk exists with any non-trivial `connect-src`
- Defense-in-depth still applies (input validation, etc.)

#### 2. User-Configured Malicious Endpoint
**Scenario**: User adds malicious endpoint that logs activity

**Risk**: Endpoint sees user's public addresses and transaction patterns

**Mitigation**:
- Warning UI when adding custom endpoints
- Documentation on endpoint trust
- Default to official endpoints only

**Why Acceptable**:
- User sovereignty includes responsibility
- Same risk exists regardless of CSP (user still types endpoint URL)
- Privacy implications disclosed in UI

### Risk Reduction Strategies

1. **CSP Violation Reporting** (Future)
   ```javascript
   report-uri /csp-violation-report
   ```
   Monitor for unexpected network attempts

2. **Endpoint Health Checks**
   - Optional: verify endpoint before saving
   - Warn if endpoint behaves suspiciously

3. **Network Request Auditing**
   - Log all network requests (in debug mode)
   - Detect unusual patterns

4. **Regular Security Reviews**
   - Quarterly CSP audit
   - Review for tightening opportunities

## Consequences

### Positive
- ✅ Supports custom blockchain endpoints (user sovereignty)
- ✅ Strong XSS protection (`script-src 'self'`)
- ✅ Clickjacking prevention (`frame-src 'none'`)
- ✅ Plugin attack prevention (`object-src 'none'`)
- ✅ TLS-only enforcement (no insecure protocols)

### Negative
- ⚠️ Permissive network connectivity (intentional trade-off)
- ⚠️ Data exfiltration possible if code compromised (mitigated by other layers)

### Trade-off Analysis
**Security**: 9/10 (excellent except intentional `connect-src` exception)  
**Flexibility**: 10/10 (supports all legitimate use cases)  
**Balance**: Optimal for wallet requirements

## Alternatives Considered

### 1. Strict connect-src with Proxy Service
**Concept**: All requests through keythings.xyz proxy, strict CSP

**Rejected**:
- Centralized (contradicts decentralization)
- Single point of failure
- Privacy issues (proxy sees all requests)

### 2. No CSP (Fully Permissive)
**Rejected**:
- Eliminates XSS protections
- No defense-in-depth
- Industry anti-pattern

### 3. Report-Only CSP for Testing
**Rejected**:
- Not applicable (this is production CSP)
- Report-only doesn't enforce protections

## Implementation Status

- ✅ CSP configured in `src/manifest-data.ts`
- ✅ All extension pages use strict CSP
- ✅ No `unsafe-inline` or `unsafe-eval` anywhere in codebase
- ✅ Input sanitization in `src/lib/ui-security.ts`
- ✅ Request validation in RPC client
- ⏳ CSP violation reporting (future enhancement)

## Monitoring

### Metrics to Track
1. **CSP Violations**: Monitor for unexpected network attempts
2. **Custom Endpoint Usage**: Track how many users configure custom endpoints
3. **Endpoint Health**: Monitor configured endpoint reliability
4. **Security Incidents**: Any CSP-related security reports

### Review Triggers
- **Quarterly**: Regular security audit
- **Incidents**: CSP bypass attempts discovered
- **Technology Changes**: New MV3 CSP capabilities
- **Standards Evolution**: Web3 wallet CSP best practices evolve

## User Communication

### Why This CSP?
"Keythings uses a strict Content Security Policy to protect against attacks, while allowing you to configure custom blockchain endpoints for full decentralization support."

### Documentation
- Explain CSP in Security documentation
- Link to custom endpoint configuration guide
- Warn users about endpoint trust requirements

## References

- `src/manifest-data.ts` - CSP configuration
- [CSP Level 3 Specification](https://www.w3.org/TR/CSP3/)
- [Chrome Extension CSP](https://developer.chrome.com/docs/extensions/mv3/manifest/content_security_policy/)
- ADR-005 - Permissive Host Permissions (related decision)
- [OWASP CSP Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html)
