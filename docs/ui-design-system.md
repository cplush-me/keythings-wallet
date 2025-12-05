# Keythings UI Design System (React + Tailwind)

This document defines how to build UI in the wallet using **React + Tailwind** on top of the shared primitives in `src/components/ui`.

The goals are:

- **Consistency**: all screens feel like one product.
- **Reusability**: primitives are extended, not copied.
- **Accessibility**: ARIA and keyboard behavior are handled by primitives.

---

## 1. Architecture Overview

- **Primitives location**: `src/components/ui`
- **Barrel import**: always import from the index:

```ts
import {
  Button,
  IconButton,
  Input,
  Textarea,
  Select,
  Checkbox,
  Radio,
  TabsList,
  TabTrigger,
  TabPanel,
  Modal,
  Drawer,
  Banner,
  Badge,
  Spinner,
  Skeleton,
  Card,
  InputMessage,
  BackButton,
  SwapCard,
  Toggle,
} from '~/components/ui';
```

- **Styling entrypoint**: `src/components/ui/styles.css` imports:
  - `../../styles/tokens.css`
  - `../../styles/base.css`
  - `../../styles/ui-primitives.css`

These CSS files define the **visual language** (colors, radii, typography, glass surfaces). React components provide the **behavior and semantics**.

---

## 2. Tailwind vs. `keeta-*` Classes

- **Use Tailwind for**:
  - **Layout**: `flex`, `grid`, `items-center`, `justify-between`, `gap-*`.
  - **Spacing / sizing**: `mt-sm`, `px-md`, `space-y-sm`, `w-full`, `max-w-md`.
  - **Alignment tweaks**: text alignment, container width, responsive layout.

- **Do NOT use Tailwind for**:
  - Overriding component identity: colors, shadows, radii that conflict with `keeta-*` classes.
  - Replacing existing primitives with `div + Tailwind` when a proper component exists.

- **Class merging**:
  - All primitives accept `className` and merge with `cn` from `~/lib/utils`.
  - Only add **layout/positioning** via `className` (e.g. `mt-md`, `w-full`, `flex`), not full restyles.

Example:

```tsx
<Card className="mt-md space-y-sm">
  <h2 className="text-sm font-medium">Title</h2>
  <p className="text-xs text-muted-foreground">Description</p>
</Card>
```

---

## 3. Buttons & Clickable Controls

### 3.1 `Button`

Source: `src/components/ui/button.tsx`

- **Variants**: `primary | surface | ghost | danger` (default: `surface`).
- **Sizes**: `default | compact`.
- **Props**:
  - `fullWidth?: boolean` → use for narrow/mobile flows.
  - `leadingIcon?: React.ReactNode`
  - `trailingIcon?: React.ReactNode`
  - `loading?: boolean` (disables button, shows spinner, sets `aria-busy`).

**Usage rules**:

- **Primary**: one main CTA per view (e.g. "Confirm", "Continue").
- **Surface**: secondary actions or neutral CTAs ("Back", "Cancel").
- **Ghost**: low-emphasis or inline actions ("View details").
- **Danger**: destructive actions only ("Delete", "Revoke").
- Prefer `fullWidth` over ad-hoc `w-full` when the design intends a full-width CTA.

```tsx
<Button variant="primary" fullWidth loading={isSubmitting}>
  Save changes
</Button>
```

### 3.2 `IconButton`

Source: `src/components/ui/icon-button.tsx`

- **Variants**: `surface | ghost | primary | danger` (default: `surface`).
- **Sizes**: `sm | md` (default: `md`).
- Use for **icon-only actions** (close, settings, copy, refresh), not main CTAs.

```tsx
<IconButton variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
  <XIcon />
</IconButton>
```

### 3.3 `BackButton`

Source: `src/components/ui/back-button.tsx`

- Chip-style back control with optional icon.
- Use in headers/navigation instead of custom back buttons.

```tsx
<BackButton onClick={onBack} icon={<ArrowLeftIcon />}>Back</BackButton>
```

---

## 4. Form Fields

### 4.1 `Input`

Source: `src/components/ui/input.tsx`

- Props: extends `InputHTMLAttributes` with:
  - `invalid?: boolean`
  - `descriptionId?: string`
  - `errorId?: string`

- The component:
  - Applies `keeta-input` and conditional `border-danger`.
  - Composes `aria-describedby` from provided IDs.
  - Sets `aria-invalid` when `invalid`.

**Rules**:

- Use `invalid` and `InputMessage`/error text instead of custom error markup.
- Always wire description/error IDs into `descriptionId` / `errorId`.

```tsx
const descriptionId = useId();
const errorId = useId();

<Input
  value={value}
  onChange={onChange}
  invalid={!!error}
  descriptionId={descriptionId}
  errorId={errorId}
/>
<InputMessage id={error ? errorId : descriptionId} tone={error ? 'danger' : 'info'}>
  {error ?? 'Enter a valid value'}
</InputMessage>
```

### 4.2 `Textarea`

Source: `src/components/ui/textarea.tsx`

- Same accessibility pattern as `Input`.
- Props: `invalid`, `descriptionId`, `errorId`, `rows` (default: `3`).

Use it for multi-line text and follow the same `InputMessage` pattern.

### 4.3 `Select`

Source: `src/components/ui/select.tsx`

- Props: `invalid`, `descriptionId`, `errorId`.
- Styled with `keeta-input keeta-select` and optional `border-danger`.

Use for standard HTML `<select>` dropdowns. For token pickers or custom lists, consider domain-specific components like `SwapCard` or a dedicated selector.

### 4.4 `InputMessage`

Source: `src/components/ui/input-message.tsx`

- Props: `tone?: 'info' | 'danger'` (default: `info`).

**Rules**:

- `tone="info"` → helper or hint text.
- `tone="danger"` → validation error message.
- Connect via `id` to `descriptionId` / `errorId` on the field.

### 4.5 `Checkbox` & `Radio`

Source: `src/components/ui/checkbox.tsx`, `src/components/ui/radio.tsx`

- Controlled components:
  - `checked: boolean`
  - `onCheckedChange: (checked: boolean) => void`
- Support `label`, `description`, `error` and handle IDs / `aria-*` internally.

**Rules**:

- Do **not** wrap them in an external `<label>`; each component already renders a `<label>`.
- Use `error` instead of inline red text.
- For groups of radios, manage selection state in the parent and pass `checked` appropriately.

```tsx
<Checkbox
  checked={accepted}
  onCheckedChange={setAccepted}
  label="I understand the risks"
  error={!accepted && showErrors ? 'You must accept before continuing' : undefined}
/>
```

---

## 5. Status, Feedback & Informational UI

### 5.1 `Banner`

Source: `src/components/ui/banner.tsx`

- Variants: `info | success | warning | danger`.
- Props: `title`, `description`, `onClose`.
- ARIA role:
  - `alert` for `danger` and `warning`.
  - `status` otherwise (default).

Use for **page-level or flow-level** status messages (e.g. network issues, KYC results, security alerts).

### 5.2 `Badge`

Source: `src/components/ui/badge.tsx`

- Variants: `neutral | success | warning | danger`.
- Use as small labels next to text to indicate status or category.

```tsx
<Badge variant="success">Connected</Badge>
```

### 5.3 `Spinner`

Source: `src/components/ui/spinner.tsx`

- Props: `size?: 'sm' | 'md'`, `'aria-label'?: string`.
- Renders a visually-hidden label for screen readers with `role="status"`.

Use for inline loading indicators (inside buttons, cells, cards).

### 5.4 `Skeleton`

Source: `src/components/ui/skeleton.tsx`

- Props: `rounded?: boolean` (default: `true`).
- Purely visual placeholder with `aria-hidden="true"`.

Use skeletons for loading states of cards, lists, and key text blocks.

```tsx
<div className="space-y-sm">
  <Skeleton className="h-4 w-28" />
  <Skeleton className="h-4 w-full" />
</div>
```

---

## 6. Layout & Structure

### 6.1 `Card`

Source: `src/components/ui/card.tsx`

- Props: `padded?: boolean` (default: `true`).
- Styling: `rounded-md border border-glass-border bg-glass-surface shadow-sm backdrop-blur-md` + optional padding.

**Rules**:

- Use `Card` as the standard surface container for sections and panels.
- For custom padding, set `padded={false}` and apply your own Tailwind spacing to the content.

```tsx
<Card padded={false} className="p-md space-y-sm">
  ...
</Card>
```

### 6.2 Tabs

Source: `src/components/ui/tabs.tsx`

- `TabsList`: outer container (typically rendered as `<nav role="tablist">`).
- `TabTrigger`:
  - Props: `isActive`, `tabId?`, `panelId?`, plus button attributes.
  - Applies `modern-tab`, `modern-tab--active`, `modern-tab--disabled`.
- `TabPanel`:
  - Props: `isActive`, `tabId?`, `panelId?`.
  - Handles `role="tabpanel"`, `hidden`, and `aria-labelledby`.

**Rules**:

- Keep tab state in the parent; pass `isActive` explicitly.
- Use `tabId` / `panelId` to wire up ARIA when needed; otherwise, rely on defaults.
- Avoid mixing third-party tab libraries with these primitives in the same UI.

```tsx
<TabsList className="gap-sm">
  {tabs.map((tab) => (
    <TabTrigger
      key={tab.id}
      isActive={activeTab === tab.id}
      tabId={tab.id}
      panelId={`${tab.id}-panel`}
      onClick={() => setActiveTab(tab.id)}
    >
      {tab.label}
    </TabTrigger>
  ))}
</TabsList>

{tabs.map((tab) => (
  <TabPanel
    key={tab.id}
    isActive={activeTab === tab.id}
    tabId={tab.id}
    panelId={`${tab.id}-panel`}
  >
    {tab.content}
  </TabPanel>
))}
```

---

## 7. Overlays: Modal & Drawer

### 7.1 `Modal`

Source: `src/components/ui/modal.tsx`

- Props:
  - `open: boolean`
  - `onClose?: () => void`
  - `title?: string`
  - `description?: string`
  - `className?`, `dialogClassName?`
  - `role?: 'dialog' | 'alertdialog'` (default: `dialog`)

Behavior:

- Handles Escape key to close when `onClose` is provided.
- Closes on overlay click.
- Manages `aria-modal`, `aria-labelledby`, `aria-describedby` correctly.

**Rules**:

- Treat `open` + `onClose` as the single source of truth; don’t conditionally render the component outside of that.
- Use `role="alertdialog"` for destructive confirmations or critical warnings.
- Put the main actionable content inside `.keeta-modal__body` (i.e. regular children).

### 7.2 `Drawer`

Source: `src/components/ui/drawer.tsx`

- Props:
  - `open: boolean`
  - `onClose?: () => void`
  - `side?: 'left' | 'right' | 'bottom'` (default: `right`)
  - `title?: string`
  - `className?`, `panelClassName?`

Behavior:

- Same Escape-key and click-outside closing as `Modal`.
- Uses ARIA `role="dialog"` and `aria-modal="true"`.

**Usage**:

- Use for contextual panels (details, secondary flows) that slide from a screen edge.
- Prefer `Drawer` over ad-hoc `position: fixed` panels.

---

## 8. Domain-Specific Components

### 8.1 `SwapCard`

Source: `src/components/ui/swap-card.tsx`

- Props include:
  - `label`, `token`, `balance`, `isInput`, `amount`, `amountLoading`, `placeholder`, `secondaryText`, `onTokenClick`, `onAmountChange`, `onMaxClick`, `renderTokenIcon`.
- Encapsulates the standard swap input/output visual pattern.

**Rules**:

- Use `SwapCard` for swap-related token amount inputs/outputs.
- Extend it via props rather than copying its markup for similar flows.

---

## 9. Creating New UI Primitives

When a new reusable UI element is needed:

1. **Check first** if an existing primitive can be extended via props.
2. If not, create a new file in `src/components/ui` and follow these rules:

- **Implementation pattern**:
  - Import `React` and `cn`.
  - Use `React.forwardRef` when rendering an element that may need refs.
  - Extend the appropriate `React.*HTMLAttributes` type.

- **Naming & CSS**:
  - Use `keeta-<component>` base class.
  - Use modifiers like `keeta-<component>--<variant>`.
  - Use elements like `keeta-<component>__<part>`.
  - Add visual styles in `ui-primitives.css` (or a related CSS file imported by `styles.css`), not inline.

- **Accessibility**:
  - Follow patterns used by `Input`, `Checkbox`, `Modal`, etc. for `aria-*`, `role`, `id` wiring.
  - Always consider focus management and keyboard interactions.

- **Exports**:
  - Export from the component file.
  - Re-export it from `src/components/ui/index.ts`.

---

## Token Icon Metadata Contract

- **Limit**: Base64-encoded token metadata must be ≤ 5,464 characters; measure with `metadata-budget.ts` helpers and drop the icon instead of failing creation.
- **Schema**: Use `TokenMetadataV2` (`v: '2'`, `ticker`, numeric `decimalPlaces`, `accessMode`, optional `name`).
- **Icon keys**: Prefer `iconSvg` (raw SVG string). Raster fallback uses `icon` (base64 payload only, no `data:` prefix) + `iconType` (e.g., `image/webp`).
- **Pipeline**: Run uploads through `convertImageSmart` (SVG-first, WebP fallback) with deterministic size tiers and metadata budget checks; preview with `getIconUrlFromResult`.
- **Fallback**: If an icon still cannot fit, omit it and rely on the generated letter/avatar badge rather than blocking token creation.

---

## 10. Do & Don’t Summary

- **Do**
  - **Do** favor primitives from `src/components/ui` over custom HTML.
  - **Do** use Tailwind for layout, spacing, and composition around primitives.
  - **Do** use `invalid`, `error`, and `InputMessage` for validation states.
  - **Do** rely on built-in ARIA handling instead of rewriting accessibility from scratch.

- **Don’t**
  - **Don’t** restyle primitives with conflicting `bg-*`, `text-*`, `border-*` Tailwind classes.
  - **Don’t** reimplement patterns already covered by `Banner`, `Button`, `Modal`, etc.
  - **Don’t** bypass the shared CSS tokens with hard-coded colors or radii.

By following these rules, new UI work stays visually consistent, accessible, and easy to maintain across the wallet.
