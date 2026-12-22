# Fluid Motion Implementation Plan

**Goal:** Five signature animations from the spec. **Spec:** `docs/superpowers/specs/2026-12-22-fluid-motion-design.md`

**Architecture:** Pure geometry lives in `src/lib/fluid.ts` (tested by `npm test`); each effect is one small component; shared CSS in `src/motion.css`.

## Global Constraints
- No new dependencies; total JS ≤ 320 kB gzip.
- «Reduce motion»: nothing moves. Colours only from DESIGN.md.
- Do not touch `stable-runtime/` (CI builds it).

## Review Focus
- Rotation or resize while a tab is active: the drop snaps to the tab, no flight.
- Cancelling the cash dialog: no wave, no roll.
- Scrolling Рекорди with a thumb on a plaque: scroll wins, plaque returns flat.
- Warm screens: no reveal.
- No WebGL, lost context, hidden tab: the login form works over a still background.

## Tasks
- [x] 1. `dropClip`, `tilt` in `fluid.ts` with `scripts/fluid-motion.test.ts` (fail first).
- [x] 2. `NavDrop` replaces `NavPill` in `AppShell`.
- [x] 3. `CashWave` and `CountUp` `hold` in `CashPage`.
- [x] 4. `TiltCard` around the plaques in `RecordsPage`.
- [x] 5. `useDevelop` on Home, Графік, Каса, Меню, Резерви, Персонал, Навчання.
- [x] 6. `GoldFlow` on `LoginPage`.
- [x] 7. DESIGN.md, PRODUCT.md; lint, typecheck, tests, build, budget; browser check at 390 and 1280, with and without «reduce motion».
