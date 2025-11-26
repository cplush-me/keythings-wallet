# Popup Styles Architecture

This directory contains the CSS for the Keythings Wallet popup UI.

## Structure

```
src/popup/
├── styles.css               # Main entry point (imports only)
├── styles/
│   ├── base.css            # Global resets, typography
│   ├── surfaces.css        # Cards, containers, glassmorphism
│   └── forms.css           # Form-specific styles
├── components/
│   └── cards.css           # Token/Activity card components
├── pages/
│   └── (page-specific styles to be added)
└── *.css                   # Legacy: page-specific styles (to be migrated)
```

## Current State (In Progress)

We are migrating from a monolithic `styles.css` (10k+ lines) to a modular structure.

### ✅ Modularized
- `components/cards.css` - Token cards, activity cards, storage cards
- `styles/surfaces.css` - Card surface definitions
- `styles/base.css` - Typography, global styles
- `styles/forms.css` - Form elements
- `swap-styles.css` - Swap page styles

### 🚧 To Be Migrated (in main styles.css)
- Dashboard-specific styles
- Send flow styles  
- Settings page styles
- Profile page styles
- Developer tools styles
- Connection approval styles
- Journey/onboarding styles

## Contributing

When adding new styles:

1. **Component styles** → `components/[component-name].css`
2. **Page-specific styles** → `pages/[page-name].css`  
3. **Global utilities** → Keep in main `styles.css`

### How to Add a New Module

1. Create the CSS file:
   ```bash
   # For components
   touch src/popup/components/my-component.css
   
   # For pages
   touch src/popup/pages/my-page.css
   ```

2. Add import to `styles.css`:
   ```css
   @import './components/my-component.css';
   @import './pages/my-page.css';
   ```

3. Organize imports by category (see main styles.css for order)

## File Naming Conventions

- **kebab-case** for file names (`token-cards.css`, not `TokenCards.css`)
- **Component files** describe what they style (`buttons.css`, `modals.css`)
- **Page files** match the page/route name (`dashboard.css`, `send.css`)

## Import Order (in styles.css)

1. Tokens/variables
2. Base/resets
3. Surfaces/layouts
4. Components (alphabetically)
5. Pages (alphabetically)
6. Tailwind utilities (last)

## Goals

- ✅ **Easier for contributors** - Find styles quickly
- ✅ **Fewer merge conflicts** - Work on separate files
- ✅ **Better code review** - Smaller, focused changes
- ✅ **Scalable** - Grows gracefully as app expands

## Migration Checklist

- [x] Create directory structure
- [x] Document architecture
- [ ] Extract dashboard styles
- [ ] Extract send flow styles
- [ ] Extract settings styles
- [ ] Extract profile styles
- [ ] Extract developer tools styles
- [ ] Extract connection approval styles
- [ ] Extract journey/onboarding styles
- [ ] Update main styles.css to imports only

## Notes

- The main `styles.css` currently still contains ~10k lines
- This is being migrated incrementally to avoid breaking changes
- See Git history for migration progress
