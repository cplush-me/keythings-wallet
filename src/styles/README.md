# src/styles — Design System

This directory contains the Keythings Wallet design tokens and base styles.

## File Structure

| File | Purpose |
|------|---------|
| `tokens.css` | CSS custom properties (design tokens) for all themes |
| `base.css` | Base scaffolding, layouts, and animations |
| `ui-primitives.css` | Low-level UI component styles (buttons, inputs, etc.) |

## Theme System

The wallet supports multiple themes via `data-theme` attribute on `.keeta-theme`:

- **Default (dark)** — Dark theme with white accents
- **`light`** — Light theme with dark accents
- **`midnight`** — Deep blue theme with cyan/purple accents
- **`dawn`** — Warm sepia-toned light theme

### Usage

```tsx
// Theme is applied to the root container
<div className="keeta-theme" data-theme="light">
  {/* Components inherit theme tokens */}
</div>
```

## Token Categories

### Colors
- `--bg`, `--surface`, `--text` — Core backgrounds and text
- `--accent`, `--danger`, `--warning`, `--success` — Semantic colors
- `--glass-*` — Glassmorphism effects
- `--border-*` — Border variants (hairline, mid, strong, heavy)

### Spacing & Layout
- `--spacing-xs/sm/md/lg/xl` — Spacing scale (4px–32px)
- `--radius-xs/sm/md/pill` — Border radius (6px–999px)
- `--control-height` — Standard control height (40px)

### Typography
- `--font-sans`, `--font-mono` — Font stacks
- `--font-size-xs/sm/md/lg` — Size scale
- `--line-height-tight/normal` — Line heights

### Effects
- `--shadow-*` — Shadow variants (soft, card, panel, hero)
- `--anim-short/medium/long` — Animation durations
- `--focus-ring` — Focus indicator styles

## Guidelines

1. **Always use tokens** — Avoid hardcoded colors like `#ff6b6b`
2. **Use semantic names** — Prefer `var(--danger)` over `var(--red-500)`
3. **Add theme variants** — New tokens need light/midnight/dawn values
4. **Prefer classes** — Use utility classes over inline `style={{}}` props

## Known Technical Debt

Some components still use inline hardcoded colors. These should be migrated to CSS variables:
- `Certificates.tsx` — Status colors
- `Dashboard.tsx` — Error text colors  
- `Swap.tsx` — Fallback icon colors
- `styles.css` — Various permission tags and status indicators

When fixing, add new tokens to `tokens.css` with all theme variants.
