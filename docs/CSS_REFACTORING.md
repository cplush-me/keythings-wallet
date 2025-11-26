# CSS Refactoring Guide

## Overview

The Keythings Wallet CSS has been restructured for better maintainability and OSS collaboration.

## New Structure

```
src/popup/
├── styles.css                    # Main entry (imports + TODO sections)
├── styles/
│   ├── README.md                 # Architecture documentation  
│   ├── base.css                  # Global resets, typography
│   ├── surfaces.css              # Cards, containers
│   └── forms.css                 # Form elements
├── components/
│   ├── README.md                 # Component guidelines
│   └── cards.css                 # Token/Activity/Storage cards
└── pages/
    └── README.md                 # Page-specific guidelines
```

## What Changed

### ✅ Completed

1. **Created modular structure**
   - `components/` folder for reusable UI components
   - `pages/` folder for page-specific styles
   - Clear README documentation in each folder

2. **Organized imports**
   - Added clear section markers
   - Documented import order
   - Moved cards to `components/cards.css`

3. **Documentation**
   - `src/popup/styles/README.md` - Main architecture doc
   - `src/popup/components/README.md` - Component guidelines
   - `src/popup/pages/README.md` - Page-specific guidelines
   - This migration guide

### 🚧 In Progress

The main `styles.css` still contains ~10k lines that need to be extracted to:
- `pages/dashboard.css`
- `pages/send.css`
- `pages/settings.css`
- `pages/profile.css`
- `pages/developer.css`
- `components/buttons.css`
- `components/modals.css`
- `components/forms.css`

## Benefits for OSS Contributors

### Before
- One 10k+ line file
- Hard to find where to edit
- Frequent merge conflicts
- Difficult code review

### After
- Modular, organized files
- Clear file structure
- Multiple contributors work simultaneously
- Easier code review

## Migration Workflow

### For Contributors

When you encounter styles that should be in a module:

1. **Identify the section** - Look for TODO comments in `styles.css`

2. **Create the new file**:
   ```bash
   # For components
   touch src/popup/components/my-component.css
   
   # For pages
   touch src/popup/pages/my-page.css
   ```

3. **Move the CSS**:
   - Cut the relevant CSS from `styles.css`
   - Paste into the new file
   - Keep styles scoped to the component/page

4. **Add import to styles.css**:
   ```css
   /* In the appropriate section */
   @import './components/my-component.css';
   or
   @import './pages/my-page.css';
   ```

5. **Test the build**:
   ```bash
   bun run build
   bun run check:bundle
   ```

6. **Submit PR** with:
   - The new modular CSS file
   - Updated `styles.css` (removed styles + new import)
   - Description of what was extracted

### Example PR

**Title**: `refactor(css): Extract dashboard styles to pages/dashboard.css`

**Description**:
```
Extracted dashboard-specific CSS from main styles.css into pages/dashboard.css

- Moved ~500 lines of dashboard styles
- Reduced main styles.css size
- Improved code organization
- Build passes ✅
```

## Import Order (Critical!)

Imports MUST follow this order in `styles.css`:

```css
/* 1. Base/Tokens */
@import './styles/base.css';
@import './styles/surfaces.css';
@import './styles/forms.css';

/* 2. Components (alphabetically) */
@import './components/buttons.css';
@import './components/cards.css';
@import './components/modals.css';

/* 3. Pages (alphabetically) */
@import './pages/dashboard.css';
@import './pages/send.css';
@import './pages/settings.css';

/* 4. Tailwind (MUST be last) */
@tailwind base;
@tailwind components;
@tailwind utilities;
```

## Naming Conventions

- **Files**: `kebab-case.css`
- **Components**: Scoped class names (`.component-name__element--modifier`)
- **Pages**: Page-prefixed classes (`.page-name-container`)

## Testing

Before submitting CSS changes:

```bash
# Build
bun run build

# Check bundle size
bun run check:bundle

# Lint
bun run lint
```

## Questions?

See the READMEs in:
- `src/popup/styles/README.md`
- `src/popup/components/README.md`
- `src/popup/pages/README.md`

Or ask in GitHub Discussions!
