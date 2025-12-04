# shadcn/ui Migration Guide

## Overview

This guide provides step-by-step instructions for migrating from our custom component library to shadcn/ui. The migration follows a **3-phase approach** to minimize risk and ensure smooth transition.

> **Note:** As of the v0.5.x wallet releases, the extension UI uses first-party primitives and native CSS tokens rather than shadcn/ui. This document is kept for historical context and for teams who want to experiment with shadcn locally.
>
> The root `components.json` file remains as an optional generator configuration for the shadcn CLI. It is **not** required for normal development and does not imply that shadcn is an active runtime dependency of the wallet.

## Migration Phases

### ✅ Phase 1: Foundation (COMPLETE)
- [x] Added `components.json` configuration
- [x] Set up `@/` path aliases in TypeScript and Vite
- [x] Installed dependencies (`clsx`, `class-variance-authority`)
- [x] Created migration documentation

  **Current config:** `components.json` is wired to `apps/extension/src/popup/styles.css` as the Tailwind entry used by shadcn's CLI.

### ✅ Phase 2: Component Standardization (COMPLETE)
All core primitives in `apps/extension/src/components/ui` follow shadcn-style patterns (e.g. `React.forwardRef`, `displayName`, `cn`, and `cva` where appropriate) without changing functionality.

### ⏳ Phase 3: Final Migration (NOT STARTED)
Replace custom components with shadcn, migrate CSS token system.

---

## Component Mapping Table

| Current Component | shadcn Equivalent | Status | Notes |
|-------------------|-------------------|--------|-------|
| `<Button>` | `@/components/ui/button` | ⏳ Not Started | Custom variants need mapping |
| `<Input>` | `@/components/ui/input` | ⏳ Not Started | Has `invalid` prop for error states |
| `<Card>` | `@/components/ui/card` | ⏳ Not Started | Simple mapping |
| `<Tabs>` | `@/components/ui/tabs` | ⏳ Not Started | Has TabsList, TabTrigger, TabPanel |
| `<Select>` | `@/components/ui/select` | ⏳ Not Started | Uses native select element |
| `<Badge>` | `@/components/ui/badge` | ⏳ Not Started | Has variant system |
| `<Banner>` | `@/components/ui/alert` | ⏳ Not Started | Map to Alert component |
| `<Checkbox>` | `@/components/ui/checkbox` | ⏳ Not Started | Custom implementation |
| `<Radio>` | `@/components/ui/radio-group` | ⏳ Not Started | Custom implementation |
| `<Modal>` | `@/components/ui/dialog` | ⏳ Not Started | Map to Dialog |
| `<Drawer>` | `@/components/ui/sheet` | ⏳ Not Started | Map to Sheet |
| `<Spinner>` | Custom | ⏳ Not Started | Keep custom or use lucide-react |
| `<Skeleton>` | `@/components/ui/skeleton` | ⏳ Not Started | Simple mapping |
| `<Toggle>` | `@/components/ui/switch` | ⏳ Not Started | Map to Switch |
| `<Textarea>` | `@/components/ui/textarea` | ⏳ Not Started | Simple mapping |
| `<IconButton>` | `<Button>` variant | ⏳ Not Started | Use Button with icon variant |
| `<SwapCard>` | Custom | ⏳ Not Started | Composite component, keep custom |
| `<BackButton>` | `<Button>` variant | ⏳ Not Started | Use Button with ghost variant |
| `<InputMessage>` | Form description | ⏳ Not Started | Use form primitives |

---

## CSS Token Migration Strategy

### Current Tokens → shadcn Variables

Our current CSS token system uses custom naming. The migration will convert to shadcn's convention:

| Current Token | shadcn Variable | Notes |
|---------------|-----------------|-------|
| `--bg` | `--background` | Main background |
| `--surface` | `--card` | Surface color |
| `--text` | `--foreground` | Text color |
| `--text-muted` | `--muted-foreground` | Muted text |
| `--accent` | `--primary` | Primary accent |
| `--danger` | `--destructive` | Destructive actions |
| `--border` | `--border` | Border color |
| `--radius-sm` | `--radius` | Border radius |

### Theme System Migration

**Current:** 4 themes (dark, light, midnight, dawn) using `data-theme` attribute  
**Target:** shadcn theming with `dark` class + custom themes

```css
/* Before */
.keeta-theme[data-theme='midnight'] { ... }

/* After */
[data-theme='midnight'] {
  /* Use shadcn variable names */
  --background: ...;
  --foreground: ...;
}
```

---

## Testing Checklist

Use this checklist when migrating each component:

### Visual Testing
- [ ] Component renders correctly in all themes
- [ ] All variants display properly
- [ ] Hover/focus states work
- [ ] Responsive behavior intact
- [ ] Icons and graphics render

### Functional Testing
- [ ] All props work as expected
- [ ] Form validation functions
- [ ] Click handlers trigger
- [ ] Keyboard navigation works
- [ ] Screen readers announce correctly

### Integration Testing
- [ ] Component works in actual pages
- [ ] No console errors
- [ ] No type errors
- [ ] Tests pass
- [ ] Bundle size acceptable

---

## Migration Process (Phase 3)

### Per-Component Migration Steps

1. **Install shadcn component**
   ```bash
   npx shadcn@latest add <component-name>
   ```

2. **Create adapter** (if custom props needed)
   ```typescript
   // apps/extension/src/components/ui/button.tsx
   import { Button as ShadcnButton } from "@/components/ui/shadcn/button"
   
   export const Button = ShadcnButton
   // Add custom wrappers if needed
   ```

3. **Update imports** (automated script)
   ```bash
   bun scripts/update-imports.ts <component-name>
   ```

4. **Test thoroughly** (see checklist above)

5. **Move old implementation to `_legacy/`**
   ```bash
   mv apps/extension/src/components/ui/button.tsx apps/extension/src/components/ui/_legacy/button.tsx
   ```

6. **Update documentation**

### Migration Order

Follow this order to respect component dependencies:

1. **Base primitives:** Button, Input, Textarea
2. **Containers:** Card, Modal, Drawer
3. **Form controls:** Select, Checkbox, Radio
4. **Feedback:** Badge, Banner/Alert, Spinner, Skeleton
5. **Navigation:** Tabs
6. **Complex/Custom:** Swap Card, Icon Button, Back Button, Input Message, Toggle

---

## Rollback Plan

### Phase 1 & 2
Simple git revert since no breaking changes introduced.

### Phase 3
Requires restoring from backup branch:
```bash
git checkout -b migration-backup main
# Continue migration on main
# If issues: git reset --hard migration-backup
```

---

## FAQ

### Q: Can we migrate one component at a time during Phase 3?
**A:** Yes! Phase 3 is designed for incremental migration. Each component can be migrated, tested, and deployed independently.

### Q: What happens to our custom themes?
**A:** They will be recreated using shadcn's CSS variable convention. All 4 themes (dark, light, midnight, dawn) will be preserved.

### Q: Will there be visual changes?
**A:** Phases 1 & 2 have zero visual changes. Phase 3 may have subtle differences that should be caught in visual regression testing.

### Q: How long will migration take?
**A:** Estimated timeline:
- Phase 1: 1-2 days ✅ COMPLETE
- Phase 2: 1 week
- Phase 3: 2-3 weeks
- **Total: ~4-5 weeks**

### Q: Can we pause between phases?
**A:** Yes! Each phase is independently deployable (except Phase 3 which requires full QA).

---

## Resources

- [shadcn/ui Documentation](https://ui.shadcn.com)
- [Component Inventory](./component-inventory.md)
- [Implementation Plan](../../../.gemini/antigravity/brain/00ed279f-9ef7-4bd2-86ef-387a21e3897b/implementation_plan.md)
- [class-variance-authority](https://cva.style/docs)
- [Tailwind CSS](https://tailwindcss.com/docs)

---

## Migration Journal

Track progress and issues here:

### Components Migrated
- None yet

### Issues Encountered
- None yet

### Decisions Made
- Chose to replace CSS token system rather than create mapping layer
- Decided on 3-phase approach for reduced risk

### Breaking Changes
- None yet (Phase 1 & 2 complete)
