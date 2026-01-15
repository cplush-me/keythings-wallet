# ADR 005: Permissive Host Permissions for Custom Endpoints

- **Status**: Accepted
- **Date**: 2025-11-29
- **Owner**: Keythings Wallet maintainers
- **Related**: ADR-002 (Network Provider Selection)

## Context

The Keeta blockchain uses a flexible architecture where users can configure custom resolver and anchor endpoints. These endpoints can be:
- User-operated nodes
- Community-operated infrastructure
- Third-party RPC providers
- Regional mirrors for performance

Browser extensions using Manifest V3 must declare `host_permissions` upfront for any external network requests. We face a choice:
1. Request broad permissions (`https://*/*`, `wss://*/*`)
2. Request narrow permissions and require extension updates for new endpoints

## Decision

We will declare **broad host permissions** to support arbitrary user-configured endpoints:

```javascript
host_permissions: ['https://*/*', 'wss://*/*']
```

This allows users to configure any HTTPS or WSS endpoint without requiring extension updates.

## Rationale

### Why Broad Permissions

#### 1. Decentralization Philosophy
Keeta is a decentralized network. Restricting users to a hardcoded list of endpoints contradicts:
- **Self-sovereignty**: Users should control their infrastructure
- **Censorship resistance**: No single entity controls endpoint access
- **Network resilience**: Users can failover to any compatible node

#### 2. User Experience
Without broad permissions:
- Users cannot add custom endpoints without extension updates
- Regional users cannot optimize for local infrastructure
- Power users cannot run their own nodes
- Emergency failover impossible during provider outages

#### 3. Network Evolution
The Keeta ecosystem is rapidly evolving:
- New RPC providers launch frequently
- Regional infrastructure varies by geography
- Enterprise users deploy private nodes
- Development/staging endpoints change regularly

Narrow permissions would create a **deployment bottleneck** where every endpoint addition requires:
1. Extension update submission
2. Chrome Web Store review (days/weeks)
3. User update installation
4. High-friction process for simple configuration change

#### 4. Technical Precedent
Major blockchain wallets use similar broad permissions:
- **MetaMask**: `https://*/*` for arbitrary RPC endpoints
- **Phantom**: Broad permissions for Solana RPC flexibility
- **Coinbase Wallet**: Wide network access for multi-chain support

## Security Mitigations

### Layer 1: User Configuration Required
Broad permission ≠ automatic usage. The extension only connects to:
- **Default endpoints**: Hardcoded, audited official resolvers
- **User-added endpoints**: Explicitly configured by user

```typescript
// No automatic connections to arbitrary hosts
// User must explicitly add endpoint in Settings > Network
```

### Layer 2: HTTPS/WSS Only
```javascript
host_permissions: [
  'https://*/*',  // TLS encrypted only
  'wss://*/*'     // Secure WebSocket only
]
// No http:// or ws:// (prevents MITM)
```

### Layer 3: CSP Network Restrictions
Extension pages have strict CSP limiting actual network access:

```javascript
connect-src 'self' https://* wss://*
```

While broad, this still prevents:
- `http://` insecure connections
- `ws://` unencrypted WebSocket
- `file://` local file access
- `data:` URI exfiltration vectors

### Layer 4: Request Validation
All network requests go through validated RPC client:
- Input sanitization on all RPC parameters
- Response validation against schemas
- Timeout and rate limiting
- Error handling prevents data leakage

### Layer 5: User Awareness
Settings UI explicitly warns when adding custom endpoints:

```typescript
⚠️ WARNING: Only add endpoints you trust.
Custom endpoints can see your:
- Public addresses
- Transaction details  
- RPC request patterns

Never add endpoints from untrusted sources.
```

### Layer 6: Network Isolation
Each network configuration is isolated:
- Separate resolver/anchor per network (testnet/mainnet)
- No cross-network data leakage
- Permission state is per-network

## Risks and Acceptance

### Accepted Risks

#### 1. Permission Scope Concern
**Risk**: Users may be alarmed by "access all websites" permission warning

**Mitigation**:
- In-app explanation during onboarding
- Help documentation explaining necessity
- Comparison to other wallets (industry standard)

**Acceptance**: Necessary trade-off for flexibility

#### 2. Potential for Misconfiguration
**Risk**: User adds malicious endpoint that logs their activity

**Mitigation**:
- Warning UI when adding custom endpoints
- Documentation on choosing trusted providers
- Default to official endpoints (opt-in for custom)

**Acceptance**: User sovereignty includes responsibility

#### 3. Broader Attack Surface
**Risk**: More network destinations = more attack vectors

**Mitigation**:
- Only user-configured endpoints are contacted
- All connections use TLS (HTTPS/WSS only)
- Request/response validation
- Network error handling prevents leakage

**Acceptance**: Controlled by user configuration

### Risk Reduction Strategies

1. **Default Safety**: Ship with secure, audited endpoints
2. **User Education**: Clear documentation on endpoint selection
3. **Endpoint Verification**: Optional endpoint health checks
4. **Usage Monitoring**: Track which endpoints are commonly used
5. **Incident Response**: Ability to publish endpoint blocklist if needed

## Consequences

### Positive
- ✅ Users can configure any compatible endpoint
- ✅ Supports decentralization and self-sovereignty
- ✅ No deployment bottleneck for endpoint updates
- ✅ Regional optimization and private node support
- ✅ Emergency failover capabilities

### Negative
- ⚠️ Potentially alarming permission warning during installation
- ⚠️ Users may add malicious endpoints (informed consent)
- ⚠️ Broader attack surface than narrow allowlist

### User Experience Impact
- **Positive**: Flexibility, no waiting for extension updates
- **Negative**: Requires understanding of custom endpoint risks

## Alternatives Considered

### 1. Hardcoded Endpoint List
**Rejected**: Creates centralized control, undermines decentralization

### 2. Dynamic Permissions API (MV3)
**Considered**: Request permissions at runtime per endpoint

**Rejected**: 
- Creates modal permission prompts (poor UX)
- Still requires user approval per endpoint
- More complex implementation
- Doesn't reduce actual permission scope

### 3. Subdomain Wildcard Permissions
**Example**: `https://*.keeta.network/*`

**Rejected**:
- Still centralized (keeta.network domain)
- Doesn't support user nodes on other domains
- Doesn't solve regional provider problem

### 4. Proxy Service
**Concept**: All requests through keythings.xyz proxy

**Rejected**:
- Creates single point of failure
- Centralized control (anti-decentralization)
- Privacy concerns (proxy sees all requests)
- Defeats purpose of custom endpoints

## Implementation Status

- ✅ Host permissions declared in `src/manifest-data.ts`
- ✅ Default endpoints in `src/lib/network-utils.ts`
- ✅ Custom endpoint UI in `src/popup/Settings.tsx`
- ✅ Warning messages for custom endpoints
- ✅ TLS-only enforcement
- ✅ Request validation in RPC client

## Monitoring and Governance

### Usage Tracking
- Monitor which endpoints users configure (anonymized)
- Track endpoint health and response times
- Identify potentially malicious endpoints

### Governance Model
- **Endpoint Recommendations**: Publish list of trusted providers
- **Blocklist Capability**: Can warn against known-bad endpoints
- **Community Reporting**: Users can report suspicious endpoints

### Review Triggers
This decision will be reviewed if:
- Alternative technical solution emerges (e.g., better MV3 APIs)
- Significant security incident related to custom endpoints
- User complaints about permission scope
- Ecosystem standards evolve

## User Communication

### Installation Prompt
"Keythings Wallet needs access to all websites to let you configure custom blockchain endpoints. This is standard for web3 wallets."

### Settings Documentation
```
Why does Keythings need access to all websites?

The wallet allows you to configure custom resolver and 
anchor endpoints. To connect to your chosen infrastructure, 
the extension needs permission to make network requests.

By default, we only connect to official Keeta endpoints.
Custom endpoints are optional and require your explicit
configuration.

This permission model is used by MetaMask, Phantom, and
other major wallets for the same reason.
```

## References

- `src/manifest-data.ts` - Permission configuration
- `src/lib/network-utils.ts` - Network configuration
- `src/popup/Settings.tsx` - Custom endpoint UI
- [Chrome Extension Host Permissions](https://developer.chrome.com/docs/extensions/mv3/declare_permissions/)
- [Keeta Node Setup Guide](https://docs.keeta.network/nodes/)
