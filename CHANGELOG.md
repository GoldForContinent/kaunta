# Kaunta — Changelog (UI/UX overhaul)

## Unreleased

### Design system (`public/ui.css`, new)
- Extracted all design tokens and component styles from the inline `<style>` block in `kaunta.html` into a shared `public/ui.css`.
- Tokens: `--ink` `#0d0f0c`, `--coal` `#191c14`, `--paper` `#f4ead6`, `--dim` `#8c806a`, `--gold` `#e9b95c`, `--gold2` `#ffd98a`, `--mpesa` `#3fae5a`, `--ember` `#ff5c38`, `--serif` Fraunces, `--sans` Inter.
- Components: Card, SectionHeader, Hero KPI, Stat, Delta chip, SplitBar, List Row, Chip, Banner, Bottom Sheet, Confirm/Form/Report Sheet, Toast, Skeleton, EmptyState, Gauge, Sticky action bar, IconButton 44px, TabBar.
- Removed: animated grain (`body::after`), radial background gradients, `backdrop-filter`/`blur`, `filter: drop-shadow()`, and `--glow` stat halos. Kept brand gradients on buttons/marks/flash.

### Fonts (self-hosted)
- Downloaded Inter (400/600/700/800) and Fraunces (700/900) as TTF into `public/fonts/`.
- Added `@font-face` blocks to `ui.css` and a `<link rel=preload>` for `Inter-400.ttf`.
- Removed Google Fonts `preconnect` + `css2` link from `kaunta.html`.

### `kaunta.html` head
- Replaced inline `<style>` block (lines ~22-421) with `<link rel="stylesheet" href="ui.css">`.
- Fixed viewport meta: removed `maximum-scale=1.0, user-scalable=no` (a11y).
- Removed Google Fonts links.

### Service worker (`public/sw.js`, v12 → v13)
- Bumped `VERSION` to `v13`.
- Added `ui.css` + all 6 self-hosted font files to `ASSETS`.
- Navigations: cache-first with ~3s network timeout, offline fallback to `kaunta.html` (was network-first with no timeout).
- Cross-origin requests still skipped (fonts now same-origin and cached).

### Sheets replacing native dialogs (owner + till)
- Added Promise-based helpers `confirmSheet`, `alertSheet`, `formSheet` (with `type` support for date inputs) and `reportSheet`, built on the existing `#sheet` bottom sheet.
- Replaced 14 `alert`/`confirm`/`prompt` calls with sheet helpers:
  - Owner: `doOp` error alert, `saveTake` note, `delDrink`, `empAdd`, `empEdit`, `empDel`, `payDebt` amount, `writeOffDebt`, `voidSale`, `copyReport` clipboard fallback, `pickRange` dates.
  - Till: `clearDeni`, `returnSale`, `delDrink`, `newDay`, `wipeAll`.
- Made the containing functions `async` where needed.

### Verification
- QA harness (`qa/shot.js`) re-run across 7 owner states × 4 viewports + till × 4 viewports: 32 screenshots, zero JS errors (only expected API 500s for the `error` state).
- `node --check` passes on `sw.js`; all 3 inline `kaunta.html` scripts pass `node --check`.
- Fonts downloaded (Inter-400/600/700/800, Fraunces-700/900) into `public/fonts/`.

### Known / out of scope this session
- Horizontal overflow on mobile (`scrollWidth` > viewport) pre-exists; flagged in audit, not resolved here.
- `admin.html` still has its own copy-paste inline CSS + Google Fonts; a separate desktop layout, so linking `ui.css` would break it. Admin console unification left as a follow-up.
- Cached last-summary instant paint and owner polling rules not yet implemented.
