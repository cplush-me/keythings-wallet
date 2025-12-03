# Component Inventory

## Overview

This document catalogs all 19 current UI components in `src/components/ui/`, documenting their APIs, usage patterns, and shadcn migration mapping.

---

## 1. Button

**File:** `src/components/ui/button.tsx`

**Current API:**
```typescript
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'surface' | 'ghost' | 'danger'
  size?: 'default' | 'compact'
  fullWidth?: boolean
  leadingIcon?: React.ReactNode
  trailingIcon?: React.ReactNode
  loading?: boolean
  loadingLabel?: string
}
```

**shadcn Equivalent:** `button`

**Migration Notes:**
- Map `variant` prop directly
- `leadingIcon`/`trailingIcon` → pass as children
- `loading` state → add custom loading variant
- `fullWidth` → add via className

**Usage Count:** ~150+ instances across codebase

---

## 2. Input

**File:** `src/components/ui/input.tsx`

**Current API:**
```typescript
interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean
  descriptionId?: string
  errorId?: string
}
```

**shadcn Equivalent:** `input`

**Migration Notes:**
- `invalid` prop → not in shadcn, add via custom wrapper
- ARIA attributes maintained
- Error states handled via form context

**Usage Count:** ~80+ instances

---

## 3. Card

**File:** `src/components/ui/card.tsx`

**Current API:**
```typescript
interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padded?: boolean
}
```

**shadcn Equivalent:** `card`

**Migration Notes:**
- Simple mapping
- `padded` prop → use CardContent component padding
- Glassmorphism styling → add via className

**Usage Count:** ~40+ instances

---

## 4. Tabs

**File:** `src/components/ui/tabs.tsx`

**Current API:**
```typescript
// TabsList
interface TabsListProps extends React.HTMLAttributes<HTMLElement> {}

// TabTrigger
interface TabTriggerProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  isActive: boolean
  tabId?: string
  panelId?: string
}

// TabPanel
interface TabPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  isActive: boolean
  tabId?: string
  panelId?: string
}
```

**shadcn Equivalent:** `tabs`

**Migration Notes:**
- Replace custom implementation with shadcn Tabs, TabsList, TabsTrigger, TabsContent
- Our implementation is stateless (parent manages state)
- shadcn Tabs is stateful - adjust usage

**Usage Count:** ~15 instances

---

## 5. Select

**File:** `src/components/ui/select.tsx`

**Current API:**
```typescript
interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean
  descriptionId?: string
  errorId?: string
}
```

**shadcn Equivalent:** `select`

**Migration Notes:**
- Our implementation uses native `<select>`
- shadcn uses Radix UI (custom dropdown)
- Significant API differences - plan carefully
- Consider keeping native select for accessibility

**Usage Count:** ~25 instances

---

## 6. Badge

**File:** `src/components/ui/badge.tsx`

**Current API:**
```typescript
interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'warning' | 'danger'
}
```

**shadcn Equivalent:** `badge`

**Migration Notes:**
- Direct variant mapping
- Similar API

**Usage Count:** ~30 instances

---

## 7. Banner

**File:** `src/components/ui/banner.tsx`

**Current API:**
```typescript
interface BannerProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'info' | 'success' | 'warning' | 'danger'
  title?: string
  children?: React.ReactNode
  onClose?: () => void
}
```

**shadcn Equivalent:** `alert`

**Migration Notes:**
- Map to Alert component
- `onClose` → add custom close button
- Variant names align well

**Usage Count:** ~10 instances

---

## 8. Checkbox

**File:** `src/components/ui/checkbox.tsx`

**Current API:**
```typescript
interface CheckboxProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  description?: React.ReactNode
  error?: string
  invalid?: boolean
}
```

**shadcn Equivalent:** `checkbox`

**Migration Notes:**
- shadcn Checkbox is custom (Radix UI)
- Need to integrate with form wrapper for label/description
- Error handling via form context

**Usage Count:** ~20 instances

---

## 9. Radio

**File:** `src/components/ui/radio.tsx`

**Current API:**
```typescript
interface RadioProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  description?: React.ReactNode
  error?: string
  invalid?: boolean
}
```

**shadcn Equivalent:** `radio-group`

**Migration Notes:**
- Map to RadioGroup + RadioGroupItem
- Label/description integration needed
- Similar to Checkbox migration

**Usage Count:** ~15 instances

---

## 10. Modal

**File:** `src/components/ui/modal.tsx`

**Current API:**
```typescript
interface ModalProps {
  isOpen: boolean
  onClose: () => void
  title?: string
  description?: string
  children: React.ReactNode
}
```

**shadcn Equivalent:** `dialog`

**Migration Notes:**
- Map to Dialog component
- API is similar (Radix UI based)
- Overlay and animations handled by shadcn

**Usage Count:** ~35 instances

---

## 11. Drawer

**File:** `src/components/ui/drawer.tsx`

**Current API:**
```typescript
interface DrawerProps {
  isOpen: boolean
  onClose: () => void
  position?: 'left' | 'right'
  children: React.ReactNode
}
```

**shadcn Equivalent:** `sheet`

**Migration Notes:**
- Map to Sheet component
- `position` → `side` prop in shadcn
- Similar Radix UI implementation

**Usage Count:** ~10 instances

---

## 12. Spinner

**File:** `src/components/ui/spinner.tsx`

**Current API:**
```typescript
interface SpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: 'sm' | 'md'
}
```

**shadcn Equivalent:** ❌ None (custom)

**Migration Notes:**
- No direct shadcn equivalent
- Options: Keep custom or use lucide-react `Loader2` icon
- Current implementation is simple CSS animation

**Usage Count:** ~45 instances

---

## 13. Skeleton

**File:** `src/components/ui/skeleton.tsx`

**Current API:**
```typescript
interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: boolean
}
```

**shadcn Equivalent:** `skeleton`

**Migration Notes:**
- Simple mapping
- `rounded` → add via className

**Usage Count:** ~20 instances

---

## 14. Toggle (Switch)

**File:** `src/components/ui/toggle.tsx`

**Current API:**
```typescript
interface ToggleProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label?: React.ReactNode
  disabled?: boolean
}
```

**shadcn Equivalent:** `switch`

**Migration Notes:**
- Map to Switch component
- Label integration via separate Label component
- Radix UI based

**Usage Count:** ~12 instances

---

## 15. Textarea

**File:** `src/components/ui/textarea.tsx`

**Current API:**
```typescript
interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean
  descriptionId?: string
  errorId?: string
}
```

**shadcn Equivalent:** `textarea`

**Migration Notes:**
- Simple mapping
- Similar to Input component migration
- `invalid` prop needs custom wrapper

**Usage Count:** ~15 instances

---

## 16. Icon Button

**File:** `src/components/ui/icon-button.tsx`

**Current API:**
```typescript
interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md'
  variant?: 'surface' | 'ghost' | 'primary' | 'danger'
  children: React.ReactNode
}
```

**shadcn Equivalent:** `button` (icon variant)

**Migration Notes:**
- Use shadcn Button with `size="icon"` variant
- Merge into Button component

**Usage Count:** ~60 instances

---

## 17. Swap Card

**File:** `src/components/ui/swap-card.tsx`

**Current API:** Complex composite component for swap interface

**shadcn Equivalent:** ❌ None (custom)

**Migration Notes:**
- Keep as custom component
- Potentially refactor to use shadcn primitives internally
- Domain-specific component

**Usage Count:** 1 (specialized use)

---

## 18. Back Button

**File:** `src/components/ui/back-button.tsx`

**Current API:**
```typescript
interface BackButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children?: React.ReactNode
}
```

**shadcn Equivalent:** `button` (ghost variant)

**Migration Notes:**
- Use shadcn Button with ghost variant + icon
- Simple mapping

**Usage Count:** ~25 instances

---

## 19. Input Message

**File:** `src/components/ui/input-message.tsx`

**Current API:**
```typescript
interface InputMessageProps extends React.HTMLAttributes<HTMLParagraphElement> {
  variant?: 'default' | 'danger'
}
```

**shadcn Equivalent:** Form description/message

**Migration Notes:**
- No direct component
- Use within form context
- Can be simple `<p>` with styling

**Usage Count:** ~30 instances

---

## Summary Statistics

- **Total Components:** 19
- **Direct shadcn Mapping:** 14
- **Custom/Keep:** 3 (Spinner, Swap Card, Input Message)
- **Composite Mapping:** 2 (Icon Button, Back Button)
- **Total Usage:** ~600+ instances

---

## Migration Priority

Based on usage count and dependencies:

### High Priority (100+ uses)
1. Button (150+)
2. Input (80+)
3. Spinner (45+)

### Medium Priority (20-60 uses)
4. Icon Button (60)
5. Card (40)
6. Modal (35)
7. Badge (30)
8. Input Message (30)
9. Select (25)
10. Back Button (25)

### Low Priority (<20 uses)
11. Checkbox (20)
12. Skeleton (20)
13. Tabs (15)
14. Radio (15)
15. Textarea (15)
16. Toggle (12)
17. Banner (10)
18. Drawer (10)
19. Swap Card (1)

---

## Custom Features Requiring Special Handling

### 1. Loading States (Button)
Current `loading` prop with spinner - need to add to shadcn Button

### 2. Invalid States (Input, Select, Textarea)
Current `invalid` prop - needs wrapper or form context integration

### 3. Glassmorphism Styling
Current components use glass effect - maintain via Tailwind classes

### 4. Custom Themes
4 themes need to work with migrated components

### 5. Icon Integration
Heavy use of lucide-react icons - ensure compatibility

---

## Notes

- All components use `React.forwardRef` ✓
- All components have TypeScript types ✓
- Components already use `cn()` utility ✓
- Ready for Phase 2 refactoring
