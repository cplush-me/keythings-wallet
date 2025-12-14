# Test Coverage 90% Achievement Plan

## Current Status
- **Current Coverage**: ~30%
- **Target Coverage**: 90%
- **Gap**: 60 percentage points
- **Estimated Tests Needed**: 500-800 additional tests

## Phase 1: Critical Security & Core (Priority: CRITICAL)
Target: Bring to 90%+ coverage

### Security Modules
- [ ] `lib/secure-store.ts` - Encryption/decryption (currently ~25%)
- [ ] `lib/session-manager.ts` - Session management (currently ~22%)
- [ ] `lib/origin-policy.ts` - Origin validation (currently ~24%)
- [ ] `lib/keeta-crypto.ts` - Cryptographic operations
- [ ] `background/security-events.ts` - Security event handling
- [ ] `lib/security-monitor.ts` - Security monitoring
- [ ] `lib/safe-json.ts` - Safe JSON parsing

### Core Wallet Operations
- [ ] `lib/keeta-provider.tsx` - Main provider logic
- [ ] `lib/keeta-store.ts` - State management
- [ ] `lib/wallet-store.ts` - Wallet persistence
- [ ] `lib/wallet-info.ts` - Wallet metadata
- [ ] `background/session-controller.ts` - Session lifecycle

## Phase 2: Business Logic (Priority: HIGH)
Target: Bring to 80%+ coverage

### Token Operations
- [ ] `lib/token-service.ts` - Token management
- [ ] `lib/keeta-amount-utils.ts` - Amount formatting/parsing
- [ ] `lib/use-token-balance.ts` - Balance hooks
- [ ] `lib/use-token-operation-fee-quote.ts` - Fee calculation

### Transaction & History
- [ ] `lib/history-normalization.ts` - History processing
- [ ] `lib/history-types.ts` - Type definitions
- [ ] `lib/db.ts` - Database operations

### Contacts & Profiles
- [ ] `lib/contacts.ts` - Contact management
- [ ] `lib/profile-update.ts` - Profile operations
- [ ] `popup/ProfilePage.tsx` - NEW: Profile page with auto-add

## Phase 3: UI Components (Priority: MEDIUM)
Target: Bring to 70%+ coverage

### Major Components
- [ ] `popup/Dashboard.tsx` - Main dashboard
- [ ] `popup/SendFlow.tsx` - Send token flow
- [ ] `popup/LoginJourney.tsx` - NEW: Wallet selector UI
- [ ] `popup/Swap.tsx` - Token swapping
- [ ] `popup/ReceiveFlow.tsx` - Receive tokens
- [ ] `popup/Settings.tsx` - Settings panel
- [ ] `popup/Certificates.tsx` - Certificate management
- [ ] `popup/ManageTokens.tsx` - Token management UI
- [ ] `popup/ManageStorage.tsx` - Storage management
- [ ] `popup/CreateToken.tsx` - Token creation
- [ ] `popup/CreateStorage.tsx` - Storage creation

### Shared Components
- [ ] `popup/components/PopupShellAction.tsx` - NEW: Added noPadding prop
- [ ] `popup/components/ActionButton.tsx`
- [ ] `popup/components/PopupPageHeader.tsx`
- [ ] `popup/components/FromSelector.tsx`
- [ ] `popup/components/PayoutMethodStep.tsx`

## Phase 4: Utilities & Helpers (Priority: MEDIUM)
Target: Bring to 80%+ coverage

### Validation & Security
- [ ] `lib/input-validation.ts` - Input validation
- [ ] `lib/ui-security.ts` - UI security helpers
- [ ] `lib/sanitize-user-input.ts` - Input sanitization

### Network & Caching
- [ ] `lib/network-error-handler.ts` - Error handling
- [ ] `lib/cache/lru-cache.ts` - LRU cache
- [ ] `lib/cache/rpc-cache.ts` - RPC cache
- [ ] `lib/network-fee-cache.ts` - Fee caching
- [ ] `lib/circuit-breaker.ts` - Circuit breaker pattern

### Utilities
- [ ] `lib/clipboard.ts` - Clipboard operations
- [ ] `lib/base64.ts` - Base64 encoding/decoding
- [ ] `lib/image-to-svg.ts` - Image conversion
- [ ] `lib/keeta-utils.ts` - General utilities
- [ ] `lib/wallet-name-utils.ts` - Wallet naming

## Phase 5: Background Scripts (Priority: HIGH)
Target: Bring to 85%+ coverage

- [ ] `background/wallet-provider-handler.ts` - Provider communication
- [ ] `background/user-client-registry.ts` - Client registry
- [ ] `background/unlocked-seed-cache.ts` - Seed caching

## Implementation Strategy

### Test Types to Add
1. **Unit Tests**: Isolated function/class testing
2. **Integration Tests**: Multi-module interactions
3. **Component Tests**: React component rendering & interaction
4. **Edge Case Tests**: Error handling, boundary conditions
5. **Security Tests**: Attack vectors, validation bypasses

### Test Patterns to Follow
1. **AAA Pattern**: Arrange, Act, Assert
2. **BDD Style**: Given-When-Then for complex scenarios
3. **Mock External Dependencies**: Network, storage, crypto
4. **Test Error Paths**: Not just happy paths
5. **Snapshot Tests**: For UI components (sparingly)

### Coverage Milestones
- [ ] Milestone 1: 40% coverage (Security modules complete)
- [ ] Milestone 2: 55% coverage (Core wallet operations complete)
- [ ] Milestone 3: 70% coverage (Business logic complete)
- [ ] Milestone 4: 85% coverage (UI components complete)
- [ ] Milestone 5: 90% coverage (All phases complete)

## Estimated Timeline
- **Phase 1**: 8-12 hours (critical security)
- **Phase 2**: 6-10 hours (business logic)
- **Phase 3**: 12-16 hours (UI components - largest)
- **Phase 4**: 4-6 hours (utilities)
- **Phase 5**: 4-6 hours (background)
- **Total**: 34-50 hours continuous work

## Next Steps
1. Start with Phase 1 (Security modules)
2. Write tests incrementally, validating coverage after each module
3. Run `bun run test:coverage` after each phase
4. Adjust thresholds progressively: 40% → 55% → 70% → 85% → 90%
