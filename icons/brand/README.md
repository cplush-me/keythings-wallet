# Keythings Wallet — brand animation assets

Build animation for the Keythings Wallet logo: ghost silhouette → key
ignition → K + wallet grow-out → wallet click pulse → glow sweep → wordmark
reveal → hold. ~3s of motion on a 6s loop. The resting frame is the untouched
source image, so it stays pixel-identical to `icons/keythings-logo.png`
(351x320, transparent background) — verified by canvas diff at 0 differing
pixels.

## Files

- `keythings-logo-animation.html` — self-contained demo (logo embedded as a
  data URI). **Generated** from the extension's `animated-logo.css`; do not
  hand-edit, change the stylesheet and regenerate so the demo and the app
  cannot drift.
- `keythings-logo.lottie.json` — Lottie export (60fps, 360-frame loop,
  351x320 comp). Uses embedded raster layers cropped from the source PNG, so
  it renders identically in lottie-web, dotLottie, lottie-ios/android, and
  Flutter's lottie package. Markers: `build` (0-180), `hold` (180-360).

## In-repo consumers (keep in sync)

- `apps/extension/src/popup/components/AnimatedKeythingsLogo.tsx` +
  `apps/extension/src/popup/styles/components/animated-logo.css` — the CSS
  implementation used by the extension popup (locked / loading / error
  screens, the landing avatar, and the TransactionOverlay processing state).
  The extension renders CSS rather than the Lottie to avoid shipping a player
  runtime; if you change the timeline here, change it there too.

## Layer geometry

All boundaries are measured from the source alpha channel, not eyeballed —
the animation tears visible edges open if they are even one column off.

| region          | x        | y       |
| --------------- | -------- | ------- |
| key pill        | 83-162   | 6-196   |
| K + wallet      | 163-267  | 32-196  |
| wallet button   | 209-266  | 129-168 |
| "Keythings"     | 5-345    | 220-290 |
| WALLET + rules  | 5-343    | 298-314 |

Three properties of the artwork drive the whole design:

1. **The pill and the K are flush at x=162/163 with no gap.** Every cut sits
   exactly on that seam, and the K's transform origin is pinned to it so the
   piece grows out from *behind* the pill. Moving the K right of the seam
   tears a hard vertical edge open, which is why it never does.
2. **The key silhouette is a knockout** (transparent, not painted dark), so
   anything drawn behind the pill would show through it. Nothing is.
3. **The wallet button is an island ringed by transparent background** — its
   "dark outline" is see-through. The wallet layer is clipped with a polygon
   running down the middle of that ring, because no rectangle can separate it:
   the K's arm reaches x=217 at the top while the wallet starts at x=215 in
   the middle rows.

The K and wallet also always move as one piece — the artwork has no "K
without wallet" pixels, so splitting them produces a chopped edge.

## Regenerating

Crops are cut from the source PNG (the wallet crop is polygon-clipped), then
the Lottie JSON and the demo HTML are built from those crops and from
`animated-logo.css`. See the generator in the session scratchpad
(`gen-lottie.ts`) — it documents the crop rectangles and the frame timings.
