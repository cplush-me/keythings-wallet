# Component Styles

This directory contains styles for reusable UI components.

## Current Components

- `cards.css` - Token cards, activity cards, history cards, storage cards

## Adding New Component Styles

1. Create a new CSS file: `my-component.css`
2. Add import to `src/popup/styles.css`:
   ```css
   @import './components/my-component.css';
   ```
3. Use BEM or component-scoped naming:
   ```css
   .my-component { }
   .my-component__element { }
   .my-component--modifier { }
   ```

## Naming Guidelines

- File names: `kebab-case.css`
- Class names: Component-scoped (`.token-card`, `.activity-card`)
- Avoid global utilities - use Tailwind or main styles.css
