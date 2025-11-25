# Extension UI Primitives

This extension uses a small internal design system based on Tailwind + CSS variables. All new popup UI should use the primitives in `src/components/ui` instead of raw HTML + class strings.

## Styles

- Tokens live in `src/styles/tokens.css`; base layout in `src/styles/base.css`; primitive hooks in `src/styles/ui-primitives.css`.
- Popup styling is scoped and modular: `src/popup/styles.css` imports tokens plus `src/popup/styles/{base,surfaces,layout,forms}.css` and applies the `.keeta-theme` wrapper on `#root`. Use the same pattern in any host page that consumes the popup bundle.
- Import the shared bundle once near your popup entry so primitives get tokens and reset styles:

```ts
import '~/components/ui/styles.css';
```

- For page/feature-only selectors, co-locate CSS next to the component (e.g., `./components/contacts-row.css`) instead of appending to `src/popup/styles.css`.
- Keep popup CSS additions under `.keeta-theme` to avoid host bleed; do not mutate `html/body`—the theme wrapper sits on `#root` and `body` uses the lightweight `.keeta-theme-shell` reset.
- Tailwind is wired to the tokens, so prefer utilities like `bg-surface`, `text-text`, `rounded-md`, `p-md` over inline `var(--*)` strings.
- Light mode (and additional) tokens live under `[data-theme='...']` in `tokens.css`; set `data-theme` on the `.keeta-theme` element to flip themes without touching component code. Available themes: `dark`, `light`, `midnight`, `dawn`, `brutalist`.

## Importing

```ts
import {
  BackButton,
  Button,
  Card,
  Input,
  TabsList,
  TabPanel,
  TabTrigger,
  Toggle,
} from '~/components/ui';
import ActionButton from '~/popup/components/ActionButton';
```

Other available exports: `Textarea`, `Select`, `Checkbox`, `Radio`, `IconButton`, `Badge`, `Spinner`, `Skeleton`, `Banner`, `Modal`, `Drawer`, `InputMessage`.

## Core primitives

### Button

Use `Button` for most clickable actions (CTAs, dialog actions, inline buttons).

Props:

- `variant`: `"primary" | "surface" | "ghost" | "danger"` (defaults to `"surface"`)
- `size`: `"default" | "compact"` (defaults to `"default"`)
- `fullWidth?: boolean` stretches to 100% width when `true`
- All standard `button` props (`disabled`, `onClick`, etc.)

Example:

```tsx
<Button variant="primary" onClick={handleSubmit}>
  Save
</Button>

<Button variant="ghost" size="compact" onClick={onCancel}>
  Cancel
</Button>
```

### BackButton

Use `BackButton` for back navigation in popup navbars instead of a raw `button` with `back-chip` classes.

It wraps the existing `.back-chip` styling but gives a consistent API:

```tsx
<BackButton onClick={handleBack} icon={<ArrowLeft size={14} />}>
  Back
</BackButton>
```

This is used in:

- `LoginJourney` navbar
- `SendFlow` navbar
- `CreateToken` navbar
- `ManageTokens` navbar

### Card

Use `Card` for glass surfaces / panels that sit on the popup background.

Props:

- `padded?: boolean` adds default internal padding (defaults to `true`)
- Standard `div` props

Example:

```tsx
<Card>
  <h2 className="text-base font-semibold">Section title</h2>
  <p className="text-sm text-muted">Body content...</p>
</Card>
```

### Input

Use `Input` when you need the shared `keeta-input` styling. For popup-specific inputs that already use CSS classes like `glass-input`, you can keep those until migrated.

Props:

- `invalid?: boolean` adds danger border and `aria-invalid`
- `descriptionId?: string` wire helper text to `aria-describedby`
- `errorId?: string` wire error text to `aria-describedby` (combined only when `invalid` is true)
- Standard `input` props (you can also pass `aria-describedby` directly)

Example:

```tsx
<Input
  placeholder="Search"
  value={query}
  onChange={(event) => setQuery(event.target.value)}
/>
```

### Tabs

Tabs are unopinionated about state; wire up active tab in your parent component.

Components:

- `TabsList` renders the tablist container with `role="tablist"`
- `TabTrigger` renders each tab button; it auto-sets `aria-selected`, `aria-controls`, focusable tabIndex, and applies disabled styling when `disabled` is set
- `TabPanel` renders the content area with `role="tabpanel"`; it is hidden when `isActive` is false

Usage:

```tsx
<TabsList>
  <TabTrigger
    tabId="assets-tab"
    panelId="assets-panel"
    isActive={activeTab === 'assets'}
    onClick={() => setActiveTab('assets')}
  >
    Assets
  </TabTrigger>
  <TabTrigger
    tabId="activity-tab"
    panelId="activity-panel"
    isActive={activeTab === 'activity'}
    onClick={() => setActiveTab('activity')}
  >
    Activity
  </TabTrigger>
</TabsList>
<TabPanel tabId="assets-tab" panelId="assets-panel" isActive={activeTab === 'assets'}>
  {/* assets content */}
</TabPanel>
<TabPanel tabId="activity-tab" panelId="activity-panel" isActive={activeTab === 'activity'}>
  {/* activity content */}
</TabPanel>
```

### Toggle

`Toggle` is a switch-style checkbox with proper `role="switch"` semantics.

Props:

- `checked: boolean`
- `onCheckedChange: (checked: boolean) => void`
- `disabled?: boolean`
- `aria-label?` / `aria-labelledby?` / `aria-describedby?`
- Standard checkbox props (except `type`, `checked`, `onChange` which are handled internally)

Example:

```tsx
<Toggle
  id="biometrics"
  aria-label="Enable biometrics"
  checked={biometricsEnabled}
  onCheckedChange={setBiometricsEnabled}
/>
```

### Textarea

`Textarea` matches the `keeta-input` look but supports multiline text and accessibility wiring.

Props:

- `invalid?: boolean` adds danger border and `aria-invalid`
- `descriptionId?: string`/`errorId?: string` feed into `aria-describedby`
- Standard `textarea` props

### Select

`Select` wraps a native `<select>` with shared styling and the same `invalid`/`descriptionId`/`errorId` hooks as `Input`.

### Checkbox

`Checkbox` offers label, description, and error slots with proper `aria-describedby` wiring.

Props:

- `checked: boolean`
- `onCheckedChange: (checked: boolean) => void`
- `label?: React.ReactNode`
- `description?: React.ReactNode`
- `error?: React.ReactNode`
- Standard checkbox props (except `type`, `onChange`, `checked`)

### Radio

`Radio` mirrors `Checkbox` but for grouped selections; pass the same `name` for grouping.

### IconButton

Square icon-only button for toolbars and toasts.

Props:

- `variant?: 'surface' | 'ghost' | 'primary' | 'danger'` (defaults to `surface`)
- `size?: 'sm' | 'md'` (defaults to `md`)
- Standard `button` props

### Badge

Small pill for status chips.

- `variant?: 'neutral' | 'success' | 'warning' | 'danger'`

### Spinner / Skeleton

- `Spinner` has `size?: 'sm' | 'md'` and a customizable `aria-label`.
- `Skeleton` accepts `rounded?: boolean` plus standard `div` props; set `style` for width/height.

### Banner

Inline alert/toast banner.

- `variant?: 'info' | 'success' | 'warning' | 'danger'`
- `title?: string`
- `description?: string`
- `onClose?: () => void` (renders dismiss button)

### Modal

Lightweight overlay dialog.

- `open: boolean`
- `onClose?: () => void` (also closes on `Escape`)
- `title?: string`
- `description?: string`
- `role?: 'dialog' | 'alertdialog'` (defaults to `dialog`)

### Drawer

Sliding panel for settings/menus.

- `open: boolean`
- `onClose?: () => void` (also closes on `Escape`)
- `side?: 'left' | 'right' | 'bottom'` (defaults to `right`)
- `title?: string`

## High-level components

### ActionButton

`ActionButton` is a higher-level component used for large, descriptive action tiles in the popup (e.g. Login Journey, Dashboard actions, SendFlow footers).

It composes `Button` internally and adds layout + security hooks:

Props:

- `label: string`
- `description?: string`
- `icon?: React.ReactNode`
- `variant?: 'primary' | 'surface' | 'ghost' | 'danger'`
- `fullWidth?: boolean`
- `align?: 'center' | 'start'`
- `size?: 'default' | 'compact'`
- Standard `button` props

Example:

```tsx
<ActionButton
  label="Send"
  icon={<SendIcon size={16} />}
  variant="primary"
  fullWidth
  onClick={handleOpenSend}
/>
```

## Usage rules

- Prefer `Button`/`BackButton`/`ActionButton` over raw `<button>` elements for new code.
- Use `ActionButton` for big primary actions in the popup (e.g. wizards, footers, dashboard actions).
- Use `BackButton` for navbar back actions instead of manually styling `back-chip`.
- Use `TabsList` + `TabTrigger` + `TabPanel` for tabbed content and keep tab state in the parent.
- Use `Toggle` for switch-like preferences; keep `aria-label` or `aria-labelledby` present.
- Keep layout classes (grid, flex, spacing) in the screen components; keep visual tokens inside the primitives.

Over time, more popup controls can be lifted into `src/components/ui`, but the above is the stable starting set for OSS contributors.

## Patterns and recipes

- **Form field**: wrap `Input`/`Textarea` with a label, pair `InputMessage` (tone `info`) for helper text and `InputMessage` (tone `danger`) for errors; pass their `id`s into `descriptionId`/`errorId`.
- **Toolbar**: use `IconButton` for compact actions and `Badge` for counts/state; group actions with `gap: var(--spacing-sm)`.
- **Feedback**: prefer `Banner` inside the flow for inline status; reserve `Modal`/`Drawer` for disruptive confirmations or multi-step settings.
- **Loading**: swap buttons into `loading` state (keeps width) and show `Spinner` inline for secondary content; use `Skeleton` for larger placeholders.
