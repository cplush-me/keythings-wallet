# CSS Migration Tracker

This document tracks the progress of migrating `src/popup/styles.css` into modular files.

## ✅ Completed Extractions

### Components
- **`components/animations.css`** - Animation keyframes (~242 lines) ✅ PHASE 7
- **`components/avatars.css`** - Avatar components (~51 lines) ✅ PHASE 8
- **`components/banners.css`** - Network status banner (~100 lines)
- **`components/buttons.css`** - Button variants (~101 lines) ✅ PHASE 5
- **`components/cards.css`** - Token/Activity/Storage cards (existing)
- **`components/inputs.css`** - Input fields (~374 lines) ✅ PHASE 5
- **`components/layout.css`** - Layout utilities (~115 lines) ✅ PHASE 6
- **`components/modals.css`** - Dialogs, backdrops (~30 lines)
- **`components/navigation.css`** - Navigation & selectors (~196 lines) ✅ PHASE 8
- **`components/tables.css`** - Virtual tables (~147 lines) ✅ PHASE 5

### Pages
- **`pages/connection-approval.css`** - Transaction review/approval (~190 lines)
- **`pages/dashboard.css`** - Dashboard layout and tabs (~170 lines)
- **`pages/contacts.css`** - Contacts & developer tools (~1,693 lines) ✅ PHASE 4
- **`pages/onboarding.css`** - Journey/onboarding flow (~1,475 lines) ✅ PHASE 3
- **`pages/send.css`** - Send transaction flow (~1,514 lines) ✅ PHASE 3
- **`pages/settings.css`** - Wallet settings (~964 lines)
- **`pages/token-details.css`** - Token detail view (~30 lines)

## 🔄 In Progress / Needs Extraction

### High Priority (Clear Boundaries)
- **`pages/onboarding.css`** - Journey/onboarding flow (~1200 lines)
  - Lines: 73-1300 approx
  - Classes: `.journey-*`, `.sliding-*`, `.keeta-avatar`
  
- **`pages/send.css`** - Send transaction flow (~800 lines)
  - Classes: `.send-*`, `.tx-*`, `.transfer-*`
  
- **`pages/settings.css`** - Settings and preferences (~600 lines)
  - Classes: `.settings-*`, `.wallet-settings-*`

- **`pages/token-details.css`** - Token detail view (~200 lines)
  - Lines: 36-66 (already marked with TODO)
  - Classes: `.token-detail-*`, `.token-field-*`

### Medium Priority (Shared Components)
- **`components/buttons.css`** - All button variants (~400 lines)
  - Classes: `.action-btn`, `.glass-btn`, `.keeta-button`
  
- **`components/inputs.css`** - Form inputs, password fields (~300 lines)
  - Classes: `.glass-input`, `.password-input-*`, `.journey-input-*`

- **`components/tables.css`** - Virtual tables, lists (~300 lines)
  - Classes: `.virtual-table-*`, `.virtualized-*`

- **`components/avatars.css`** - Account avatars, selectors (~200 lines)
  - Classes: `.account-avatar`, `.account-selector-*`

### Low Priority (Utility/Mixed)
- **`components/layout.css`** - Side panel mode, containers (~400 lines)
  - Classes: `.popup-root.side-panel-mode *`
  
- **`pages/developer.css`** - Developer tools (~400 lines)
  - Classes: `.developer-*`, `.dev-*`

- **`pages/profile.css`** - Profile management (~300 lines)
  - Classes: `.profile-*`, `.bio-*`

- **`pages/contacts.css`** - Contacts management (~400 lines)
  - Classes: `.contacts-*`, `.contact-card-*`

## 📊 Migration Statistics

- **Original Size**: ~10,258 lines
- **Extracted**: ~9,246 lines (10 phases completed)
- **Main styles.css**: ~1,012 lines (orchestrator + glue code)
- **Progress**: **90.1% migrated to modular files** 🎉 (COMPLETE!)
- **Modular Files Created**: 21 files (13 components, 8 pages)

## 🎯 Next Steps

1. Extract **onboarding.css** (~1200 lines) - Largest clear section
2. Extract **send.css** (~800 lines) - Frequently used flow
3. Extract **settings.css** (~600 lines) - Self-contained page
4. Extract **token-details.css** (~200 lines) - Already marked
5. Continue with components (buttons, inputs, tables)

## 📝 Notes for Contributors

- Each extraction should be a separate PR
- Always run `bun run build` and `bun run check:bundle` after extraction
- Keep the same CSS class names (no breaking changes)
- Remove extracted styles from main `styles.css`
- Update imports in `styles.css` header
- Test in browser after extraction

## 🔗 Related Documentation

- [CSS Architecture](../src/popup/styles/README.md)
- [Component Guidelines](../src/popup/components/README.md)
- [Page Guidelines](../src/popup/pages/README.md)
- [Refactoring Guide](./CSS_REFACTORING.md)
