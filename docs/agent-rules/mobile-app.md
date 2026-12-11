# Agent rules: Mobile app

> Rules for agents working on the phone app in `apps/mobile` (PGMaps Field), moved word for word from the root `AGENTS.md` on 11 December 2026. The root `AGENTS.md` holds here too.

## Mobile app

- `apps/mobile` (PGMaps Field, Expo) is the road designer's field review on a phone; `apps/mobile/README.md` is its contract. It is installed on its own (`npm --prefix apps/mobile install`), never a root workspace, and imports the designer's DOM-free modules from `src/` through Metro (`apps/mobile/src/shared/roadDesigner.ts`) rather than copying them. Its round-trip test holds the app's export to `fieldReview.ts`'s own import: a change to how the designer writes a pack or reads observations runs `npm --prefix apps/mobile test` too.
- Its controls are the platform's own (`apps/mobile/README.md`, **The native look**): screens are written once with `@expo/ui`'s shared layer, and what differs between iOS and Android is a component in `apps/mobile/src/components/native/` with an `X.tsx` (iOS), an `X.android.tsx` and an `X.types.ts`, or a value in `theme.ts`, never a `Platform.OS` check in a screen or a control drawn by hand. Android has not been built: say so until it has.
- The app takes over-the-air updates through `expo-updates`, keyed to the native fingerprint (`apps/mobile/README.md`, **Updates**): a change to anything native needs a new build, and `npm --prefix apps/mobile run native:fingerprint -- --check` says whether a recorded build would still take an update. Updates stay off until `EAS_PROJECT_ID` is set, the app never restarts itself into an update, and publishing stays by hand: no workflow runs it.
- The cable-layout module is the browser's `cable_layout.wasm` translated to C by wasm2c (wabt 1.0.42, pinned), compiled by Xcode and the NDK; it needs no Rust, and its committed C must match the `.wasm` (`npm --prefix apps/mobile run native:cable-c:check`).
