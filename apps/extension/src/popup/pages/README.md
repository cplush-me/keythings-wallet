# Page Styles

This directory contains styles specific to individual pages/routes.

## Structure

Each page gets its own CSS file with page-scoped styles:

```
pages/
├── dashboard.css      # Dashboard/home page
├── send.css           # Send token flow
├── swap.css           # Swap/exchange page
├── settings.css       # Settings page
├── profile.css        # Profile/account page
└── developer.css      # Developer tools
```

## Adding New Page Styles

1. Create: `src/popup/pages/my-page.css`
2. Import in `src/popup/styles.css`:
   ```css
   @import './pages/my-page.css';
   ```
3. Scope all styles to the page:
   ```css
   .my-page-container { }
   .my-page-header { }
   .my-page-content { }
   ```

## Guidelines

- **Page-specific only** - Don't add global utilities here
- **Scoped classes** - Prefix with page name to avoid conflicts
- **Component reuse** - If styles apply to multiple pages, move to `/components`

## Migration Status

🚧 **In Progress**: Page-specific styles are currently in main `styles.css` and being migrated incrementally.
