# @keythings/brand

Colour, typography and logo assets for every Keythings surface: the marketing
site, the documentation site, and the Chrome Web Store artwork. Defined once
here so they cannot drift apart.

## Using it

In CSS (Next.js apps, `globals.css`):

```css
@import "@keythings/brand/tokens.css";
```

Then reference the variables — `var(--kt-teal)`, `var(--kt-text)`,
`var(--kt-font-sans)` — or the two helper classes, `.kt-gradient-text` for the
wordmark gradient and `.kt-rule` for the accent bar under headings.

In JavaScript (canvas, OpenGraph images, store asset generators):

```js
import { colors, gradient, typography } from '@keythings/brand';
```

`tokens.js` and `tokens.css` hold the same values. Change one, change the other.

## The palette

| Token | Value | Where it is used |
| --- | --- | --- |
| `--kt-teal` | `#2ED3B7` | First gradient stop; trust and finance |
| `--kt-blue` | `#3FA9F5` | Middle stop; security and technology |
| `--kt-indigo` | `#4A6CF7` | Between blue and purple, for longer sweeps |
| `--kt-purple` | `#7B5CFF` | Last stop; crypto and innovation |
| `--kt-bg` | `#0B0F14` | Page background |
| `--kt-surface` | `#121826` | Cards and raised panels |
| `--kt-text` | `#EDEDED` | Primary text, and the "things" half of the wordmark |
| `--kt-text-muted` | `#A0A0A0` | Secondary text, eyebrows, the WALLET subtitle |

The gradient runs left to right in that order — it is the mark's own gradient,
so anything using it lines up with the logo beside it.

## Typography

**Roboto**, matching the extension's `--font-sans`, so the site and the product
read as one thing. Display headings are 900 weight with `-0.025em` tracking;
eyebrows are 500 weight, uppercase, `0.15em` tracking.

## The wordmark

"Key" takes the gradient, "things" takes `--kt-text`. Never put a space between
them, and never set the wordmark as two separate flex children — a `gap` will
open a space that should not exist. Prefer the logo asset over recreating the
lockup in markup.

## Assets

`assets/keythings-logo.png` is the full lockup (mark above the wordmark) — use
it wherever the brand needs to introduce itself, at 150px wide or more, since
the subtitle stops being legible below that.

`assets/keythings-mark.png` is the mark alone on a 128px canvas, for favicons,
avatars and app icons. Chrome Web Store wants the artwork at 96×96 inside that
canvas with transparent padding.
