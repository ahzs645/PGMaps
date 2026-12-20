# Agent rules: Mobile app

> Rules for agents working on the phone app in `apps/mobile` (PGMaps Field), moved word for word from the root `AGENTS.md` on 11 December 2026. The root `AGENTS.md` holds here too.

## Mobile app

- `apps/mobile` (PGMaps Field, Expo) is the road designer's field review on a phone; `apps/mobile/README.md` is its contract. It is installed on its own (`npm --prefix apps/mobile install`), never a root workspace, and imports the designer's DOM-free modules from `src/` through Metro (`apps/mobile/src/shared/roadDesigner.ts`) rather than copying them. Its round-trip test holds the app's export to `fieldReview.ts`'s own import: a change to how the designer writes a pack or reads observations runs `npm --prefix apps/mobile test` too.
- Its controls are the platform's own (`apps/mobile/README.md`, **The native look**): screens are written once with `@expo/ui`'s shared layer, and what differs between iOS and Android is a component in `apps/mobile/src/components/native/` with an `X.tsx` (iOS), an `X.android.tsx` and an `X.types.ts`, or a value in `theme.ts`, never a `Platform.OS` check in a screen or a control drawn by hand. Android has not been built: say so until it has.
- The app takes over-the-air updates through `expo-updates`, keyed to the native fingerprint (`apps/mobile/README.md`, **Updates**): a change to anything native needs a new build, and `npm --prefix apps/mobile run native:fingerprint -- --check` says whether a recorded build would still take an update. Updates stay off until `EAS_PROJECT_ID` is set, the app never restarts itself into an update, and publishing stays by hand: no workflow runs it.
- The cable-layout module is the browser's `cable_layout.wasm` translated to C by wasm2c (wabt 1.0.42, pinned), compiled by Xcode and the NDK; it needs no Rust, and its committed C must match the `.wasm` (`npm --prefix apps/mobile run native:cable-c:check`).

## Field data, recording and offline areas

- `field-track.db` grows by side tables (`route_options`, `fix_extra`), never by columns on `route` or `fixes`: an older build, or an update rolled back to the built-in bundle, writes those by position. `apps/mobile/test/recording.test.ts` holds it.
- iOS reports a missing height as altitude 0 with vertical accuracy -1. Drop it (`validAltitude`, `location/useLocation.ts`); never keep it as a 0 m height.
- Track statistics and Munter calibration come only from `src/lib/activity/` (`docs/activity-recording.md`). Never show a climb summed from raw GPS altitude. `FIX_POLICIES.default` is Field's original fix rule; `apps/mobile/test/activity.test.ts` compares the two fix by fix. A personal Munter rate reaches a travel time only after the person accepts it.
- The library is its own database, `field-saved-library.db`, never `field-library.db` (the commit queue's) and never the app state document (`docs/library-and-sharing.md`).
- Offline areas are one PMTiles file per source plus a manifest, swapped by generation (`src/lib/offlinePacks/`, `docs/offline-packs.md`). Hillshade and elevation bands are drawn natively from the area's elevation; slope and aspect are rendered at download time. An area's avalanche snapshot is for this phone only: never export or share it, and never colour it after its valid-until.
- The state document stays at `STATE_VERSION` 1 while new fields are optional, but an older bundle drops offline areas it cannot read (terrain-only areas, areas over the old `MAX_BYTES`). Bump the version, or accept that loss, before a change that older JavaScript would misread.
- Field's forecast keeps both raster slots mounted and changes opacity and visibility in place; the incoming slot loads at opacity 0.01, not 0, until a device check shows that 0 loads tiles.
- A shared web module Field imports goes in `apps/mobile/shared-paths.json`, `apps/mobile/tsconfig.json` and the repository's `.easignore` together (`npm --prefix apps/mobile run paths:check`); a file Metro finds locally but `.easignore` leaves out fails only on EAS.
- In an `RNHostView` row, give text `flexGrow: 1, flexShrink: 1`, never `flex: 1`: `flex: 1` text was laid out on one line past the card and hid what came after it.
