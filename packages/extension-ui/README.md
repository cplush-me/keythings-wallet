# @keythings/extension-ui

Shared React UI components for the Keythings Extension.

## Usage

This package exports raw React components that use Tailwind CSS classes. It does **not** bundle its own CSS. The consuming application is responsible for processing the Tailwind classes.

### Tailwind Configuration Required

For styles to appear correctly, the consuming application (e.g., `apps/extension`) **must** include this package's source files in its Tailwind content configuration.

**If using `tailwind.config.js`:**
```javascript
module.exports = {
  content: [
    "./src/**/*.{ts,tsx}",
    "../../packages/extension-ui/src/**/*.{ts,tsx}" // <--- CRITICAL
  ],
  // ...
}
```

**If using Tailwind v4 CSS `@source`:**
```css
@source "../../../../packages/extension-ui/src/**/*.{ts,tsx}";
```

## Developing

1. Make changes to components in `src/`.
2. If you add new Tailwind classes, ensure the consuming app's build process is running (e.g., `bun run dev`) to regenerate the CSS.
