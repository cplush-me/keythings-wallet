# Changelog

## v1.0.0 (2026-07-31)

First stable release, and the first release with published source. The source is
**source available** under the Keeta Token Network Community License, not open
source — see the README for what that permits.

Leaving beta means the feature set and the extension APIs are stable. It does
not mean the code has been independently reviewed; no third-party audit has been
completed.

### Added

- **Always-on encrypted messaging, with an auto-send toggle.** With auto-send
  off, every message is confirmed like a transaction, including the wallet
  password when password-per-transaction is enabled.
- The message limit rose from 44 to 600 bytes, and the composer grows to fit
  multi-line messages.
- `TransactionOverlay`, one processing-and-result screen shared by every flow.
- An animated Keythings logo and the accompanying brand assets.

### Fixed

- **Send reported success before the network had accepted it.** The internal
  Keeta path resolved in the same tick it dispatched the request and left the
  promise detached, so a later failure showed a success check beside a
  contradicting error toast — or vanished entirely if the popup had closed —
  and left a phantom pending row plus an inflated unseen badge. Sends now await
  `publishBuilder`, which resolves only after permanent votes and representative
  acceptance.
- **The transaction hash was never captured.** All three payout paths probed for
  keys absent from the SDK's return shape, so the hash was always null and the
  optimistic row could never be reconciled against the settled one. They now
  read `voteStaple.blocksHash`.
- **The service worker normalised history with a stale copy.** `background/`
  imported `lib/history-normalization` while the popup used the `features/`
  copy. The two had diverged since January, so background-synced history missed
  every fix in between — including one that let deduplication discard real
  transactions.
- Swap reported "Swap Complete" for failed swaps: `submitSwap` swallowed its own
  error and never rethrew.
- A rejected dApp request left `transactionProcessingState` set, so the next
  request opened straight onto the processing screen.
- Toasts rendered as a full-bleed bar across the navbar. The popup is 360px
  wide, so the old `max-width: 400px` breakpoint always applied; they now form a
  bottom-centre stack that dedupes repeats and caps its own length.
- The selected wallet name was unreadable on the unlock and Add Contact screens.
  The control is a `<button>`, which does not inherit colour, and it set a dark
  background without ever setting a text colour.
- The send-confirmation dialog was sized for a full page inside a 360px popup,
  so its title ran underneath the close button.
- `bun run typecheck` failed from a cold cache: a hand-written `hkdf` shim
  declared a required `salt`, and ambient declarations are global, so three
  valid calls were rejected. Types only — key derivation is unchanged.
- **`quoteOperationFee` could never reject a missing token.** The guard used an
  always-true predicate, so `if (!isTokenAddress(x)) throw` was unreachable and
  an absent token was passed to the transaction builder.
- **Certificate polling sent `undefined` to the KYC API.** `requestId` and
  `providerId` are optional on the incoming message and required by the API. The
  early returns meant to catch that used the same always-true predicate, so
  neither ever fired. The region code is now validated against the ISO country
  list and the account address is validated by round-tripping through the SDK.
- **Wallet popup detection and the standalone-window fallback never worked.**
  Both resolved `src/popup/index.html`, which the build does not emit, so popup
  reuse always reported nothing open and the fallback opened a dead page. The
  path now comes from the same constant as the manifest.
- `SessionController` dereferenced `chrome` from async paths that can outlive
  the extension context, producing unhandled rejections during teardown.
- The profile footer showed a hardcoded, two-versions-stale version string.
- The documentation site served `http://localhost:3000` as its canonical and
  OpenGraph URL in production.

### Security

- Migrated to `keetanet-client` 0.18.4 and `anchor` 0.0.94. Account info and ACL
  rows are now discriminated unions, so reading `defaultPermission`, `supply` or
  a principal address off the wrong account variant no longer compiles. All
  call sites narrow explicitly instead of asserting.
- Open Dependabot alerts went from 59 to 1. The remaining one affects `uuid`
  `v3`/`v5`/`v6` with an explicit `buf`, a path this codebase does not use.
- Audit suppressions reduced from 8 to 3, each documented with a justification
  in `SECURITY.md`.
- **`web_accessible_resources` narrowed to the verified import closure** of the
  two page-facing entry points. The `assets/*.js` and `vendor/*.js` wildcards
  are gone, and the in-page provider no longer pulls the shared vendor chunk, so
  the UI bundle and icon set are no longer fetchable by arbitrary origins.
- Added CodeQL, gitleaks and dependency-review workflows; declared least
  privilege `permissions` on all workflows.
- Removed a vendored copy of a restricted-access package that carried a
  committed registry credential.

### Changed

- **Settled on a feature-first architecture.** Domain logic lives in
  `features/*/model` and is context-agnostic, so both the popup and the service
  worker may import it; infrastructure stays in `lib/`, UI in `popup/`. Nine
  modules that existed as two diverged copies are now single-sourced.
- Four import boundaries are enforced by ESLint, so a violation fails
  `bun run lint` rather than review: nothing outside `popup/` may import it;
  `background/`, `content-scripts/` and `inpage/` stay React-free, including
  indirectly through React-dependent `lib/` modules; `features/` never imports
  `popup/` or `widgets/`; feature models and `entities/` stay free of UI code.
- React hooks moved out of `token-service`, closing a transitive React import
  into the service-worker bundle.
- Build moved to Vite 8, `@crxjs/vite-plugin` 2.7 and `@vitejs/plugin-react` 6.
- Adopted `typescript-eslint` 8.65 and fixed the 84 always-true "type guards"
  its new checks surfaced.
- `bun run typecheck` is now enforced in CI. It previously never ran there,
  which is how 42 type errors accumulated.
- The manifest validator now verifies that every page it declares was actually
  emitted; Chrome reports a missing page as a blank popup rather than an error.
- Governance documentation rewritten for a public repository.

### Removed

- `apps/mobile` and `packages/mobile-ui` — an unstarted Expo scaffold.
- `packages/asn1-napi-rs` — vendored, unused by first-party code, and broken on
  a fresh clone.
- The offscreen document, which was never wired up: `chrome.offscreen.createDocument`
  appears in no commit in the project's history, and the message branch feeding
  it always fell through. It was an unreachable second copy of seed encryption.
- The bundle-size budget. Correctness and robustness take priority over payload
  size for this project.
- Twelve unreferenced `lib/` modules, and the duplicated blocks and stale paths
  they had accumulated in the ESLint config.
- Quote reply and emoji reactions from the messenger.

## v0.8.0-beta (2026-01-26)

### New Features
- **Effect RPC Architecture:** Implemented `@effect/rpc` architecture for robust background-frontend communication.

### Bug Fixes
- **CI Stability:** Resolved hanging tests in CI environment by surgically disabling background timers during testing.
- **Integration Tests:** Fixed circular dependencies in test setup ensuring reliable integration testing.
- **Merge Conflicts:** Resolved conflicts in `vitest.setup.ts` preserving critical test fixes.

### Refactoring & Architecture
- **ESLint Config:** Updated and standardized ESLint configuration.

### UI/UX Improvements
- **Storage UI:** Standardized the "Create Storage" button styling and improved checkbox alignment.

## v0.7.0-beta (2026-01-15)

### Security
- **Exploit & Vulnerability Mitigation:** Resolved all project-wide security bypasses and type safety risks.
- **Provider Security:** Hardened `wallet-provider-handler` and improved action-button security for DApp interactions.
- **Audit Compliance:** Unblocked CI by explicitly ignoring the unpatched `elliptic` vulnerability (GHSA-848j-6mx2-7j84) after impact assessment.
- **Transaction Processing:** Fixed vulnerabilities in transaction processing and preserved account context in batched permission updates.

### New Features
- **Keeta Support:** Implemented `keeta_signBlock` RPC method for advanced signing capabilities.
- **DApp Connectivity:** Added comprehensive `wallet-provider-handler` to background scripts for robust DApp interactions.
- **ASN1 Napi RS:** Introduced a high-performance Rust-based ASN.1 library (`packages/asn1-napi-rs`) with extensive benchmarking and test suites.
- **E2E Testing:** Integrated end-to-end testing scripts into the core workflow.

### Refactoring & Architecture
- **State Management:** Migrated Token Swap page and data fetching to TanStack Query and Effect TS.
- **Swap Improvements:** Refactored Swap component and resolved duplicate history entries.
- **Wallet Core:** Resolved SDK type inconsistencies across `wallet-core` and background synchronization services.
- **Provider Handler:** Enhanced `updateAccounts` support and improved send operation handling.

### UI/UX Improvements
- **Trusted CAs:** Fixed connectivity issues with trusted CAs for custom resolvers.
- **Contact Info:** Updated official contact email to `info@keythings.xyz`.
- **Formatting:** Cleaned up `CHANGELOG.md` by removing emojis from headings and standardizing structure.

### Infrastructure & Bug Fixes
- **Dependencies:** Updated Keeta Network SDKs to the latest versions.
- **CI/CD Reliability:** Fixed CI installation and dependency resolution issues.
- **Testing:** Consolidated ASN.1 tests and benchmarks into a unified `bun run test` flow.
- **Type Safety:** Overhauled type definitions to eliminate `any` type constituents in benchmarks and core logic.

---

## v0.6.0-beta (2025-12-31)

### New Features

#### Messaging System
- **ECIES Encrypted Messaging:** End-to-end encrypted P2P messaging with X25519 key exchange.
- **Chat UI:** Full conversation list, chat view, and compose screen with timestamps, date separators, sending states, encryption icons, and character counter.
- **UX Enhancements:** Scroll-to-bottom button, copy toast, context menu, accessibility improvements, and empty state handling.
- **Background Sync:** Inbox security audit, background sync, and ciphertext-based message deduplication.
- **Settings Toggle:** Enable/disable messaging toggle in wallet settings.

#### Token Swap
- **Swap Feature:** New token swap functionality with dedicated UI and form store.
- **Unit Tests:** Comprehensive test coverage for swap-form-store.

#### On-Ramp & Bridge
- **Bank Transfer & Bridge:** Implement on-ramp flow with Anchor SDK integration.
- **Dynamic Rail Selection:** Simplified on-ramp with dynamic rail and token selection from provider capabilities.

#### Session & Security
- **Session Management:** Auto-lock, seed caching, and improved extension popup UI.
- **Origin Permissions Caching:** Messaging cache lifecycle management.
- **Zod Validation:** Runtime message validation with RPC method allowlist.
- **Sender Validation:** Strengthened sender validation with secure-store direct message routing.

### Refactoring & Architecture

#### Effect TS Migration (Phases 1-4)
- Core utilities, cache layer, background services, and message orchestration migrated to Effect TS.
- Hooks and state aligned with Effect patterns.

#### TanStack Query & Zustand
- Extension state management and activity streams refactored to TanStack Query.
- SendFlow store and StorageAccounts query optimized.
- UI state aligned with TanStack Query and Zustand.

#### Code Quality
- Removed ESLint suppressions and improved type safety across messaging and crypto modules.
- Enforced Zod validation for runtime messages.
- Centralized network icons and asset URLs.
- Removed debug logging infrastructure and development-only code.
- Streamlined AGENTS.md to focus on security-first principles.
- Removed redundant shadcn components.

#### Wallet Core
- Migrated wallet-core to ESM.
- Moved JSON parsing utilities from wallet-core to extension.
- Fixed Dexie addons initialization.

### UI/UX Improvements
- **Dashboard:** New indicator for transaction badge count.
- **Send Flow:** Progress indicator, PayoutMethodStep, FromSelector, shared Input/Textarea components.
- **Profile:** Base64 encoding for metadata, avatar budget calculation, profile view page.
- **Contacts:** Profile caching, compact contact card styling.
- **Navigation:** SlideUpPanel for network menu, progress tracking for Swap and CreateToken flows.
- **Styling:** Semantic theme tokens, Tailwind CSS v4 syntax, removed light theme option.
- **Storage:** Improved skeleton size and withdraw styling.

### Bug Fixes
- **History:** Robust deduplication for pending vs. committed transactions, stable keys, stale entry cleanup.
- **Token Creation:** Fixed operation type mismatch (`CREATE_IDENTIFIER`), decimal places handling.
- **Messaging:** Fixed seed passing for ECIES decryption, blank page on conversation navigation.
- **Wallet Core:** Fixed decryption failure due to key derivation mismatch.
- **Extension:** Fixed UserClient import, correct theming and overlay styles.
- **Lint:** Resolved 149+ lint errors with explicit types.

### Testing & Infrastructure
- **Bundle Validation:** Automated bundle size validation script.
- **Test Mocks:** Added mocks for useHistoryUnseenQuery, enforceActionButtonSecurity, AssetMovement.
- **E2E Tests:** Updated selectors for profile/storage navigation.
- **Git Hooks:** Fixed hooks and test environment.

### Chores
- Bumped version to 0.6.0.
- Cleaned temp files, logs, and debug tools for CWS release.
- Consolidated test scripts and updated README.
- Purged v4/v5/v6 messaging implementations.
- Removed currency-info shim, unused CSS imports, and Base bridge option.


## 0.5.0 (2025-12-11)

### Features
- Add KYC certificate management with SDK integration and dynamic provider/region fetching
- Add Asset Movement Anchor support for cross-chain bridging from Base to Keeta
- Add Buy action button to dashboard with refactored action row grid layout
- Add wallet limit enforcement and improved unlock wallet selection UI
- Add language and font family preferences with dropdown selectors
- Add `allowUnlockedSeedPersistence` setting to control session cache behavior
- Add storage admin management functionality with improved UI flows

### UI/UX Improvements
- Refactor theme system to use scoped CSS classes
- Extract network-selector-compact styles to ui-primitives
- Migrate components to native CSS primitives (removed shadcn/ui and Magic UI dependencies)
- Standardize slide-up panel styling and positioning across Send, Storage, and Token flows
- Fix scrolling behavior in Storage Details and fixed-height popup shells
- Polish "Add Admin" panel styling to mirror Send flow contacts selection

### Bug Fixes
- Fix auto-lock timeout dropdown in wallet settings so selected durations persist and propagate correctly to the session manager.
- Resolve JSX structure regression in Send flow and clean up payout method selector imports flagged by ESLint.
- Fix infinite loading state in Receive address flow for Base chain assets
- Fix TypeScript typecheck errors in Button component (missing `icon` size variant)
- Remove deprecated `keeta_getKtaPrice` RPC call to prevent request failures
- Resolve CI failures related to `simple-git-hooks` and `zod` dependency paths

### Refactors
- Replace hardcoded color values with CSS custom properties throughout codebase
- Refactor color values and improve wallet locked screen layout
- Improve receive modal layout
- Refine journey section layout and action button hover states
- Update Zustand state management documentation
- Remove 'brutalist' theme option

### Testing & Security
- Harden runtime messaging helper to avoid `chrome` reference errors in Node/Vitest integration tests while preserving extension behavior.
- Tune chaos engineering memory pressure thresholds to reduce false positives while still detecting significant leaks.
- Adjust `dist/popup.css` bundle budget to accommodate recent style updates (increased to 310KB).

### Chores
- Add styling guidelines to documentation and enforce via ESLint rules
- Remove dev mode and reorganize settings styles
- Clean up repository artifacts and documentation files
- Improve CI security scan workflow
- Consolidate temporary build/test artifacts into root `temp/` directory

---

## 0.4.0 (2025-11-24)

- Prepared OSS readiness: pinned dependencies, added security scan hardening, and generated SBOM publishing step.
- Introduced shared UI primitives library and documented component usage for contributors.
- Added account menu spacing and divider styles for the popup side panel.
- Cleaned repository artifacts and ensured reproducible builds from source-only tree.
