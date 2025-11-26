# Changelog

## 0.5.0 (2025-11-26)

### Features
- Add KYC certificate management with SDK integration and dynamic provider/region fetching
- Add Asset Movement Anchor support for cross-chain bridging from Base to Keeta
- Add Buy action button to dashboard with refactored action row grid layout
- Add wallet limit enforcement and improved unlock wallet selection UI
- Add language and font family preferences with dropdown selectors
- Add `allowUnlockedSeedPersistence` setting to control session cache behavior

### UI/UX Improvements
- Refactor theme system to use scoped CSS classes
- Extract network-selector-compact styles to ui-primitives
- Migrate components to native CSS primitives (removed shadcn/ui and Magic UI dependencies)

### Refactors
- Replace hardcoded color values with CSS custom properties throughout codebase
- Refactor color values and improve wallet locked screen layout
- Improve receive modal layout
- Refine journey section layout and action button hover states
- Update Zustand state management documentation
- Remove 'brutalist' theme option

### Chores
- Add styling guidelines to documentation and enforce via ESLint rules
- Remove dev mode and reorganize settings styles
- Clean up repository artifacts and documentation files
- Improve CI security scan workflow

---

## 0.4.0 (2025-11-24)

- Prepared OSS readiness: pinned dependencies, added security scan hardening, and generated SBOM publishing step.
- Introduced shared UI primitives library and documented component usage for contributors.
- Added account menu spacing and divider styles for the popup side panel.
- Cleaned repository artifacts and ensured reproducible builds from source-only tree.
