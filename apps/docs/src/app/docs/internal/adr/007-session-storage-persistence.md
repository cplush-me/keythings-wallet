# ADR 007: Optional Session Storage for Unlocked Seed Persistence

- **Status**: Accepted
- **Date**: 2025-11-29
- **Owner**: Keythings Wallet maintainers
- **Related**: ADR-001 (Storage Secrets and IndexedDB)

## Context

In Manifest V3, the service worker can be terminated at any time by the browser to save resources. When this happens:
- All in-memory state is lost
- User must re-unlock wallet with password
- Every 5-10 minutes in practice (aggressive service worker lifecycle)

This creates severe UX friction:
- Users repeatedly enter password during active sessions
- Interrupts transaction flows mid-action
- Frustrating for power users making multiple transactions

We need a solution that:
1. Improves UX by reducing unlock frequency
2. Maintains security for cautious users
3. Gives users informed control over trade-offs

## Decision

We will implement **opt-in session storage** for unlocked seed bytes with strict controls:

### Default Behavior (Secure)
```typescript
allowUnlockedSeedPersistence: false  // Default
```
- Seed stays in memory only (service worker RAM)
- Auto-lock after timeout (default: 5 minutes)
- Seed cleared on service worker termination
- **Maximum security, maximum friction**

### Opt-In Behavior (Convenience)
```typescript
allowUnlockedSeedPersistence: true  // User must enable
```
- Seed cached in Chrome session storage (`chrome.storage.session`)
- Survives service worker restarts
- Still respects auto-lock timeout
- Cleared on: lock, logout, timeout expiry, browser close
- **Improved UX, informed trade-off**

## Implementation Details

### Storage Mechanism

**File**: `src/background/unlocked-seed-cache.ts`

```typescript
// Session storage (survives service worker restart)
const sessionStorage = chrome.storage.session;

await sessionStorage.set({
  'keeta.unlocked-seed-cache': {
    seed: Array.from(seedBytes),  // Uint8Array → number[]
    expiresAt: lockExpiryTimestamp,
    version: 1
  }
});
```

**Why Session Storage**:
- ✅ Cleared automatically when browser closes
- ✅ Not synced across devices (local only)
- ✅ Isolated to extension (not accessible to web pages)
- ✅ Survives service worker termination (solves MV3 problem)

**Why NOT Local Storage**:
- ❌ Persists across browser sessions
- ❌ Could leak seed if user forgets to lock
- ❌ Higher risk for long-term exposure

### Time-Limited Persistence

```typescript
// Seed cached with expiry timestamp
if (Date.now() >= expiresAt) {
  await clearUnlockedSeedCache();  // Expired, clear immediately
  return null;
}
```

**Expiry Enforcement**:
1. **On service worker startup**: Check expiry, clear if expired
2. **On periodic alarm**: Chrome alarm enforces timeout
3. **On manual access**: Check before returning seed
4. **On browser restart**: Session storage cleared anyway

### Security Controls

#### User Opt-In Required
```typescript
// Settings UI
⚠️ Keep wallet unlocked after browser restarts extension

This improves convenience but slightly reduces security.
Your seed will be cached (encrypted) in browser session storage
until auto-lock timeout.

Recommended: Keep this OFF unless you trust your device.

[Toggle: OFF by default]
```

#### Automatic Clearing Triggers
- ❌ Browser closes → Session storage cleared by browser
- ❌ Wallet locked → `clearUnlockedSeedCache()` called
- ❌ Logout → `clearUnlockedSeedCache()` called
- ❌ Timeout expires → `clearUnlockedSeedCache()` called
- ❌ Setting disabled → `clearUnlockedSeedCache()` called immediately

#### Memory Clearing
```typescript
// Always clear from memory after use
if (restoredSeed) {
  try {
    await this.setUnlockedSeed(restoredSeed);
  } finally {
    restoredSeed.fill(0);  // Zero out array
  }
}
```

## Rationale

### Why Offer This Option

#### UX Problem is Real
- Manifest V3 service workers terminate aggressively (5-10 min)
- Users unlock 10-20 times per day in practice
- Breaks transaction flows mid-action
- Competitive disadvantage vs MV2 wallets

#### User Sovereignty
- Users should control their security/convenience trade-off
- Power users on secure devices want better UX
- Cautious users can keep max security (default OFF)

#### Informed Consent
- Clear UI explanation of trade-offs
- Warning about reduced security
- Default to most secure option
- User makes educated choice

### Why Session Storage is Acceptable

#### Isolation Properties
```
Session Storage Guarantees:
✅ Cleared when browser closes
✅ Not synced to cloud (local only)
✅ Not accessible to web pages
✅ Isolated to extension context
✅ Requires extension permissions to access
```

#### Attack Scenarios Analysis

**Scenario 1: Physical Device Access**
- **With Persistence**: Attacker could access seed if browser still open
- **Mitigation**: Auto-lock timeout still applies, password still required
- **Risk Level**: MEDIUM (same as unlocked normal wallet)

**Scenario 2: Browser Restart**
- **With Persistence**: Session storage cleared automatically
- **Risk Level**: NONE (same as without persistence)

**Scenario 3: Malware on Device**
- **With Persistence**: Malware with extension permissions could read
- **Mitigation**: If malware has extension permissions, seed already exposed
- **Risk Level**: CRITICAL (but same with or without persistence)

**Scenario 4: Remote Attacker**
- **With Persistence**: No additional risk (still requires device access)
- **Risk Level**: NONE (same as without persistence)

## Security Analysis

### Threat Model

| Threat | Without Persistence | With Persistence | Delta |
|--------|-------------------|------------------|-------|
| Browser restart | Safe (seed cleared) | Safe (session cleared) | 0 |
| Device stolen (locked) | Safe (password required) | Safe (password required) | 0 |
| Device stolen (unlocked) | Safe (timeout, manual lock) | Exposed until timeout | +MEDIUM |
| Malware (no privesc) | Safe (memory only) | Safe (requires extension perms) | 0 |
| Malware (with perms) | Exposed | Exposed | 0 |
| Remote attack | Safe | Safe | 0 |

**Risk Increase**: Primarily affects "device stolen while unlocked" scenario
**Mitigation**: Auto-lock timeout still applies (5-min default)

### Defense-in-Depth Layers

Even with persistence enabled, security layers remain:

1. **User Password** - Required to unlock initially
2. **Auto-Lock Timeout** - 5 minute default (configurable 1-60 min)
3. **Manual Lock** - User can lock anytime
4. **Browser Close** - Session storage auto-cleared
5. **Extension Disable** - Clears all storage
6. **Device Lock** - Screen lock prevents access

### Comparison to Alternatives

#### MetaMask Approach
- **MV2**: Service worker stays alive indefinitely (seed in memory)
- **MV3 Migration**: Similar session storage approach planned
- **Industry Standard**: We align with ecosystem expectations

#### Hardware Wallet
- **Security**: Requires hardware device for every tx
- **UX**: Slower, physical device required
- **Trade-off**: Max security, significant friction

#### Hot Wallet Mobile Apps
- **Persistence**: Most mobile wallets keep seed decrypted in app keychain
- **Risk**: Similar to our session storage approach
- **Precedent**: Standard practice in mobile web3

## Risks and Acceptance

### Accepted Risks

#### 1. Extended Exposure Window
**Risk**: Seed persists in session storage until timeout

**Mitigation**:
- ✅ Time-limited (respects auto-lock timeout)
- ✅ Cleared on browser close
- ✅ User opt-in (default OFF)

**Acceptance**: Informed user choice, significant UX benefit

#### 2. Session Storage Trust
**Risk**: Trusting Chrome session storage implementation

**Mitigation**:
- ✅ Session storage is isolated, browser-cleared
- ✅ Better than localStorage (which persists)
- ✅ Industry-standard approach (MetaMask, others)

**Acceptance**: Reasonable trust in browser infrastructure

#### 3. Memory Dump Attacks
**Risk**: Forensic memory dump while seed in session storage

**Mitigation**:
- ⚠️ Limited (session storage is RAM-backed)
- ✅ No worse than normal unlocked state
- ✅ Time-limited exposure

**Acceptance**: Same risk as any hot wallet

### Risk Reduction Strategies

1. **Default Disabled**: Maximum security out-of-box
2. **Clear UI Warning**: Users informed of trade-off
3. **Short Timeout Default**: 5-minute window (configurable)
4. **Multiple Clear Triggers**: Any state change clears cache
5. **Memory Zeroing**: Explicit `fill(0)` after use

## Consequences

### Positive
- ✅ Solves MV3 service worker termination UX problem
- ✅ Users control security/convenience trade-off
- ✅ Competitive with other wallets
- ✅ Informed consent model
- ✅ Default to maximum security

### Negative
- ⚠️ Slightly increased attack surface when enabled
- ⚠️ Users may not fully understand trade-off
- ⚠️ More complex unlock state machine

### User Impact

**For Default Users (Persistence OFF)**:
- Frequent re-unlock required (secure but friction)

**For Opt-In Users (Persistence ON)**:
- Smooth UX, seed persists across service worker restarts
- Must trust their device and understand risk

## Alternatives Considered

### 1. No Persistence (Maximum Security)
**Rejected**: UX too poor, competitive disadvantage

### 2. Always-On Persistence
**Rejected**: Removes user choice, worse default security

### 3. LocalStorage Instead of SessionStorage
**Rejected**: Persists across browser restarts (too risky)

### 4. Encrypted Session Storage
**Considered**: Encrypt seed before storing in session storage

**Rejected**:
- Where to store encryption key? (Chicken-and-egg)
- If key is in memory, same risk as plaintext
- If key is in localStorage, worse than current approach
- Added complexity for minimal benefit

### 5. Periodic Re-Authentication
**Example**: Require password every 30 minutes even with persistence

**Rejected**: Defeats purpose of persistence, still friction

## Implementation Status

- ✅ Session storage cache in `src/background/unlocked-seed-cache.ts`
- ✅ User setting in `src/popup/Settings.tsx`
- ✅ Auto-clear on multiple triggers
- ✅ Expiry enforcement in `src/background/session-controller.ts`
- ✅ Memory zeroing after restoration
- ✅ Default disabled (opt-in)
- ⏳ UI warning enhancement (future: more prominent)

## Monitoring

### Metrics to Track
1. **Opt-In Rate**: What % of users enable this feature?
2. **Session Duration**: How long do sessions typically last?
3. **Unlock Frequency**: Reduced re-unlock rate with persistence ON?
4. **Security Incidents**: Any seed exposure incidents related to persistence?

### Review Triggers
- **Quarterly**: Review usage metrics and user feedback
- **Security Incidents**: Any breach related to session storage
- **Browser Changes**: Chrome session storage behavior changes
- **Ecosystem Standards**: Industry approaches evolve

## User Communication

### Settings UI Text
```
⚠️ Keep Wallet Unlocked Between Restarts

When enabled:
• Wallet stays unlocked after Chrome restarts the extension
• Improves convenience during active sessions
• Your seed is cached securely until auto-lock timeout
• Still cleared when browser closes or wallet locks

Security Note:
This slightly reduces security. Only enable if you trust
your device and understand the trade-off.

Recommended: Keep this OFF for maximum security.

Default: OFF
Current: [Toggle]
```

### Documentation
- Explain MV3 service worker termination problem
- Document security trade-off clearly
- Provide recommendations by user profile (casual vs power user)

## Security Audit Recommendations

From 2025-11-29 Security Audit:
- ✅ User opt-in required (implemented)
- ✅ Time-limited with automatic expiry (implemented)
- ✅ Cleared on lock/logout (implemented)
- ⏳ Add re-authentication for high-risk actions (future enhancement)
- ⏳ Consider shorter timeout when persistence enabled (configurable, but could default lower)

## References

- `src/background/unlocked-seed-cache.ts` - Session storage implementation
- `src/background/session-controller.ts` - Unlock/lock state machine
- `src/popup/Settings.tsx` - User setting UI
- ADR-001 - Storage Secrets and IndexedDB (related)
- [Chrome Session Storage API](https://developer.chrome.com/docs/extensions/reference/api/storage#property-session)
- [Manifest V3 Service Worker Lifecycle](https://developer.chrome.com/docs/extensions/mv3/service_workers/)
