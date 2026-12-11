# PGMaps Field (experimental)

An iOS and Android app, Expo and React Native in TypeScript, for one job: the road designer's
**field review** on a phone. The designer issues a road to a crew from
`/dev/forestry/road-design` (Review → Field review → **Issue field pack**); the crew opens that
pack on the phone, records what they find against its checks, and shares the observations back
as KML, which the designer's **Import observations** reads. The loop and its rules are in
[`docs/forestry-road-design/field-review.md`](../../docs/forestry-road-design/field-review.md).

**This app has not run on a device or a simulator.** It type-checks, its tests pass in Node, Metro
bundles it to Hermes bytecode for both platforms, and `expo-doctor` passes. Everything that needs
the native app (the map drawing, GPS, the camera, the file picker, the share sheet, keeping data
across a restart, airplane mode) is listed under [First device run](#first-device-run).

## What this version does

1. Opens an issued field pack (the `.kml` the designer writes, or a `.kmz` holding it) from the
   phone's files. Several packs can be open; one is selected for new observations. Opening the same
   issue again replaces it in place.
2. Shows the issued road, its station ticks and its checks (points, and ranges along the road) on
   a map over a basemap, with the phone's position and its reported accuracy as a circle.
3. Records an observation at the phone's position (**Record here**, with the fix's accuracy) or at a
   place tapped on the map (**Place on map**): a note, optionally a photo (camera or library), and
   optionally the check it answers, chosen from the pack's checks. Before saving it shows, with the
   designer's own rules, which check the designer will join it to and where it falls along the issued
   road.
4. Keeps everything in the app's own document folder, so it is there after the app is closed and
   reopened, with no connection.
5. Shares the observations through the phone's share sheet as KML, or as KMZ with the photos.
   Sharing again is safe: the designer adds nothing it already holds.

It never edits a pack, and nothing it records changes the design: the designer accepts or rejects
each observation in PGMaps.

## What it does not do yet

- No offline basemap downloads. The default basemap is online. A PMTiles archive already on the
  phone can be added as a basemap that works offline (see [Basemaps](#basemaps-and-offline-areas)).
- No lines or areas: the designer's import reads points only, so the app records points only.
- No editing of a saved observation. Delete it and record it again (an edited observation would be
  new to the designer anyway, because its content changed).
- No traverse or survey field book, no culvert or ground-horizon entries.
- No accounts, no sync, no analytics. The only network use is the online basemap's tiles and, once
  the owner turns updates on, one request for an update each time the app opens
  ([Updates](#updates): exactly what it sends). Updates are off until then.

## How it is built

T3 Code (`pingdotgg/t3code`, MIT) was read for structure only; no code was copied. What was taken:
an `apps/mobile` app beside the web and desktop apps; `app.config.ts` with an `APP_VARIANT` of
development, preview or production that installs side by side under separate identifiers and
schemes; `eas.json` profiles of the same names plus a simulator development build; and a Metro
config that adds the shared source folder to `watchFolders` and resolves it. T3 Code's app is part of
a pnpm workspace with shared packages; this one is installed on its own, like `apps/desktop`, and
reaches into `../../src` directly.

```
apps/mobile/
  app.config.ts         variants, identifiers, permission texts, config plugins, updates
  eas.json              development, development-simulator, preview, production
  fingerprint.config.js what the native fingerprint (an update's runtime version) hashes
  metro.config.js       watches ../../src and resolves `@/…` there
  index.ts              registerRootComponent
  scripts/typecheck.mjs type-checks the app (see "Type checking")
  scripts/fingerprint.mjs  prints, records and checks the native fingerprints (see "Updates")
  src/
    shared/roadDesigner.ts   the only import from the web app's source
    pack/readPack.ts         a field pack from its KML (pure)
    pack/mapFeatures.ts      GeoJSON for the map (pure)
    observations/model.ts    an observation, and its preview with the designer's rules (pure)
    observations/exportKml.ts  the observations KML (pure)
    observations/kmz.ts      KMZ with photos (JSZip)
    storage/state.ts         the kept document and its edits (pure)
    storage/expoStorage.ts   the document, photos and basemaps on the phone (expo-file-system)
    storage/useAppStore.ts   load once, save after every edit
    basemap/                 online style, PMTiles header and local style
    location/useLocation.ts  foreground position with accuracy (expo-location)
    updates/                 updates' config, the About section and a check (pure) and expo-updates
    components/              the map, its chrome and the three sheets (see "The native look")
    components/native/       what differs by platform: X.tsx is iOS, X.android.tsx Android
    App.tsx
  assets/                    the app icon and Android's adaptive icon
  test/                      Vitest, in Node
```

Versions: Expo SDK 58 (`expo` 58.1.2, React Native 0.88.2, React 19.3.0), the current stable SDK on
10 December 2026 (npm's `latest`; SDK 59 is `next`). SDK 58 runs on the New Architecture only, so
there is no switch for it. The map is `@maplibre/maplibre-react-native` 11.5.2 (MapLibre Native iOS
6.31.0, Android 13.6.1), which needs a development build, not Expo Go. Expo's own modules do the
rest: `expo-location`, `expo-document-picker`, `expo-file-system`, `expo-sharing`,
`expo-image-picker`, `expo-crypto` (observation ids), `expo-dev-client`, and `expo-updates` with
`expo-constants` for over-the-air updates and the version the About section shows; the look is
`@expo/ui`, `expo-glass-effect`, `expo-symbols` and `expo-haptics` (below). Storage is
`expo-file-system`: one JSON document written to a new file and moved over the old, and the photos
and basemaps as files beside it. `jszip` and `yalps` are dependencies only because the shared
modules import them (below).

### The native look

The app draws no control of its own. Each platform's toolkit draws them, so an iPhone gets an iOS
app and an Android phone a Material one from one set of screens.

- **Sheets and forms** are `@expo/ui` (stable since SDK 56): its shared layer (`FieldGroup.Section`,
  `ListItem`, `Picker`, `TextInput`, `Text`) is SwiftUI on iOS and Jetpack Compose on Android. The
  three sheets (`PacksSheet`, `ObservationsSheet`, `RecordSheet`) are written once with it.
- **What differs by platform** lives in `src/components/native/`, one component a file, as T3
  Code's phone app lays its own out: `X.tsx` is the iOS one, `X.android.tsx` the Android one, and
  `X.types.ts` the props both take. Metro picks the file; a screen imports `./native/X`.
  - `Sheet`: on iOS a SwiftUI sheet holding a navigation stack, so the title, the close button and
    the confirming action are the system's bar and the content a `Form`; it rests at half height
    with the map live behind it and pulls up, and `locked` holds it against a drag down. On Android
    a Material 3 modal bottom sheet with a title row.
  - `DangerButton`: the destructive button role on iOS, a text button on Android.
  - `RowIcon` and `Supporting` are the same on both (an `expo-symbols` icon, a quieter second line).
- **Over the map** (`MapChrome.tsx`) the pack bar, the position line and the buttons are `Glass`:
  Liquid Glass (`expo-glass-effect`) on iOS 26 and later, a plain surface in the theme's colour on
  earlier iOS and on Android. Icons are `expo-symbols`, each named twice (`{ ios, android }`): SF
  Symbols and Material Symbols.
- **Colours** (`theme.ts`) follow the phone's light or dark appearance: the system's semantic
  colours on iOS, a Material 3 scheme on the app's blue on Android. The online basemap changes with
  it (OpenFreeMap's `dark`), and the app's own map labels with the basemap.
- **Haptics** (`haptics.ts`) mark a press on a map control, a choice, a save, a removal and a
  refusal; a phone without them answers nothing.
- **Never write `Platform.OS` in a screen.** A difference between the platforms is a component in
  `native/` with its two files, or a value in `theme.ts`.

Android is written but has never been built or run: the Android bundle exports
(`expo export --platform android` takes `Sheet.android.tsx` and Compose's `ModalBottomSheet`), and
no more than that is known. Expect the Material sheet's title row and the list rows to need a pass
on a real device, and `expo-symbols`' Material Symbols to need checking for each name in
`MapChrome.tsx` and `RowIcon.tsx`.

### Shared code

The app imports the road designer's own modules from `../../src` instead of copying them
(`src/shared/roadDesigner.ts`):

- `src/pages/dev-forestry-roads/fieldReview.ts`: `FIELD_CHECK_KINDS`, `FIELD_PACK_TICK_M`,
  `FIELD_REVIEW_LIMITS`, `namedCheck` (how a returned point names its issue and check),
  `stationCandidates`, `issuedPositionAt` and the `FieldIssue`/`FieldCheck` types.
- `src/pages/dev-forestry-roads/surveyInterchange.ts`: `parseKml` (the designer's KML reader, used to
  read the pack) and `kmzDocument` (a KMZ's `doc.kml`).

Metro watches `../../src`, resolves `@/…` there, and resolves any package a shared module imports
from this app's `node_modules`, so the bundle never depends on the repository root being
installed. `tsconfig.json` and `vitest.config.mts` map `@/*` the same way. The exported bundle
holds 49 web-app modules: `fieldReview.ts` and the road engine it imports, `surveyInterchange.ts`
with `scaleFactor.ts`, `stationEquations.ts` and `src/lib/geo/projectedCrs.ts`, and
`emptyFields.ts`, `documentTitle.ts`, `jsonGuards.ts` and `src/branding/profile.ts`.

What could not be used, and why. This list is for the next round of work on shared packages:

1. **`fieldReview.ts` brings the whole road engine.** It imports `engine.ts` for `roadCentreline`
   and `issueRoad` (`centrelineSamples`, `positionAt`), so 40 engine modules and the `yalps` and
   `heap` packages are in the phone bundle although the phone runs none of them. It bundles for
   Hermes (no DOM, no `import.meta`, no `?url`, no WebAssembly in that graph), but splitting the
   pure review rules (kinds, labels, `namedCheck`, `stationCandidates`, `issuedPositionAt`, the
   types, `parseFieldReview`) into a module that does not import the engine would drop it.
2. **The types reach Vite-only web files.** `fieldReview.ts` imports its types from `types.ts`,
   whose `import type` graph reaches about 255 web-app files, among them `deployment.ts` and
   `terrain.ts` (`import.meta.env`), `src/lib/lidar/largeLaz.worker.ts`
   (`laz-perf/lib/web/laz-perf.wasm?url`), `src/lib/geotiff/decoders.ts` (`lerc`,
   `xz-decompress`) and `cutblockBuffers.ts`/`riparian.ts` (`@turf/*`). None is in the bundle, but
   TypeScript checks them under the app's settings. The app adds Vite's client types for
   `import.meta.env` and `?url`; the three diagnostics left (`@turf/buffer` and
   `@turf/boolean-intersects` typings behind their package exports) are in web-app files, which the root project checks with
   its own settings, so `npm run typecheck` lists them and fails only on errors in `apps/mobile`. Run
   it with the repository root installed (`npm ci` there): without it the web files cannot find their
   own packages' types (about 110 more diagnostics, all in `../../src` and `packages/`), and the
   shared exports the app uses are checked less strictly. A
   `Coordinate`/field-review types module that imports nothing would remove this.
3. **`terrain.ts`** (`DEFAULT_TEMPLATE`, used by the designer's own field-review test fixture)
   imports `proj4`, map and network code and reads `import.meta.env`. The app does not need it; the
   round-trip test gives its road an empty template, which issuing does not read.
4. **`readSpatialFile`** (the designer's import entry point) takes a browser `Blob` and calls
   `text()`/`arrayBuffer()`. The phone reads files through `expo-file-system` and calls `parseKml`
   and `kmzDocument` itself, which is what `readSpatialFile` calls.
5. **`readObservations`' key (`observationKey`) is not exported.** The phone cannot compute the
   designer's key for an observation. The round-trip test proves the behaviour that matters
   instead: an unchanged observation is written the same bytes every export, and importing twice
   adds nothing.
6. Not used on the phone and not checked under Hermes: `issueRoad`'s default id
   (`globalThis.crypto.randomUUID`) and `parseFieldReview`'s `structuredClone`. Neither is called;
   whether Hermes provides them was not checked.

Phone-side rules that are not copies but stand in for what the pack does not carry, each pinned by
`test/fieldReviewRoundTrip.test.ts` against the designer's own code:

- The pack's KML has no chainages for the centreline's vertices. The app measures along the line
  and stretches it so each printed tick sits at its issued chainage (tick k at k ×
  `FIELD_PACK_TICK_M`, as `issueRoad` places them). Pinned within 1 m of the designer's chainages.
  Every station the phone shows says "about"; the designer reads each returned point against its own
  copy of the issue.
- A check's question is its placemark description without the station prefix and the closing
  instruction `fieldPackKml` writes. Pinned equal to the issued question.
- The observation's ExtendedData (`issue_id`, `issue_label`, `check`, `check_id`, `note`) are the
  names `namedCheck` and `readObservations` read. Pinned by reading the export back through
  `parseKml`, `readSpatialFile` and `readObservations`.

### The cable-layout module (trial, no screen)

`modules/cable-layout` is a local Expo module that runs the road designer's cable-layout crate
(`crates/cable-layout`) natively, so the shared
`src/pages/dev-forestry-roads/cableLayout/cableLayout.ts` runs unchanged on the phone. Field review
is still the app's only job: nothing on screen uses it.

**It is left out of the build by default.** `package.json` lists it under
`expo.autolinking.exclude`, so the app builds anywhere, EAS included, with no Rust toolchain, and
the JavaScript finds no module (`cableLayoutNative` is `null`) and runs no check. To try the module,
build its libraries (below), remove `pgmaps-cable-layout` from that list and make a development
build: it logs one line at start, `Cable layout self-check: pass` or `FAIL` with the first byte that
differs. Do not commit the list without it until an EAS build hook installs Rust and runs
`npm run native:cable`.

- **Native side.** `ios/CableLayoutModule.swift` (Expo Modules API) and, for Android,
  `android/.../CableLayoutModule.kt` over a JNI file (`src/main/cpp/cable_layout_jni.c`, built by
  `CMakeLists.txt`), both over the crate's C header (`ios/cable_layout.h`, a copy the tests keep
  equal to `crates/cable-layout/include/cable_layout.h`). `call(op, bytes)` is an async function:
  one buffer of little-endian doubles in, one out (`cl_native_call`), run off the JavaScript thread.
  `begin`, `step`, `finish`, `analyze`, `cover` and `result` are the browser worker's stepped
  interface, synchronous.
- **TypeScript side.** `src/shared/cableLayout.ts` re-exports the designer's codec and
  `CableLayoutEngine`. `src/cableLayout/nativeEngine.ts` gives the engine the instance it expects of
  the WebAssembly (`nativeInstance`: its `memory` is a JavaScript buffer holding the input sent, then
  the result brought back) and offers `searchLayout`, `analyzeLayout` and `coverLines` over `call`.
  `src/cableLayout/selfCheck.ts` is the on-device check: one final analysis under the catenary
  model, compared byte for byte, through both routes, with the WebAssembly's reply
  (`selfCheckReply.generated.ts`, held to the committed `.wasm` by `test/cableLayoutNative.test.ts`,
  which prints the new text when it differs).
- **The libraries are built, never committed.** With the module in the build, run
  `npm run native:cable` at the repository root (Rust through rustup; the pinned 1.98.0 toolchain
  installs its targets) before `expo run:ios` or `prebuild` with pods: it writes
  `ios/CableLayoutNative.xcframework` on macOS and, with `ANDROID_NDK_HOME` set,
  `android/libs/<abi>/libcable_layout.a`, both git-ignored. Without them the pod install and the
  Android CMake step stop with that command. EAS images have no Rust, which is why the module is
  excluded by default.
- **Same bytes as the browser.** `npm run native:cable-parity` at the root holds the host build to
  the WebAssembly bit for bit (`docs/forestry-road-design/cable-supports.md`, **The build**). The
  phone libraries are the same source built for another target; only a device run of the self-check
  shows they answer the same there.

### The exported KML

One point placemark per observation: `id` is the phone's observation id (the designer's `kmlId`);
`<name>` is the issue, check (or "note") and UTC minute; `<TimeStamp><when>` the instant;
`ExtendedData` holds `obs_id`, `issue_id`, `issue_label`, `check` and `check_id` when a check was
chosen, `note`, `position` (`GPS` or `Placed on map`), `accuracy_m` and `photo`
(`photos/<file>` inside the KMZ). No `<description>` is written, so the designer's note is exactly
the crew's. Altitude is not written (the designer's reader discards it).

A free note can still join a check if its text names one (the designer's rule reads the note last);
the record sheet says so before saving.

## Basemaps and offline areas

- **Online** (default): OpenFreeMap's Liberty style, OpenStreetMap data, no key or account. Tiles
  already seen may come from MapLibre's ambient cache offline; nothing is promised.
- **A PMTiles archive on the phone** (Packs and basemaps → **Add PMTiles archive…**): the app reads
  the archive's 127-byte v3 header (`basemap/pmtilesHeader.ts`), copies the file into its own folder,
  and draws it through `pmtiles://file://…`. Raster archives (PNG, JPEG, WebP) draw as they are.
  Vector archives draw with a plain style that assumes the Protomaps basemap layer names (`earth`,
  `water`, `landuse`, `roads`, `boundaries`); an archive with other layer names draws only the
  background. A local style has no glyphs, so tick and check labels are not drawn over it. This is
  written and unit-tested to the style it hands MapLibre; it has not drawn on a device.

The design for downloading areas (not built): MapLibre Native's offline packs do not include
PMTiles sources, so downloading is the app's job. The plan is to extract an area with
`pmtiles extract` (bounding box and maximum zoom round the issued road plus a margin) on a host
that allows keeping tiles, publish the extract beside the pack or on the object store the app's data
hosts already use (never the Pages site, which is near its limit: `docs/data-hosts.md`), and have
the app download it with `File.downloadFileAsync` into its basemap folder, check its size and
header, and list it with its bounds and date. A pack could name its area's archive so the crew
downloads both together before leaving a connection. Only hosts whose terms allow keeping tiles
qualify; Esri World Imagery does not (`docs/agent-rules/app-shell-and-offline.md`, Offline and caching).

## Updates

A fix to the app's JavaScript, or to the road designer's modules it bundles from `../../src`, can
reach crews without a new build: `expo-updates` (58.0.23) downloads it from EAS Update and the
phone runs it from then on. **Updates are off until the owner creates the EAS project** (below):
until then every build runs only the code it was built with and asks no update server anything,
exactly as before.

### What an update can change

- **Yes:** anything Metro bundles. The screens and modules in `src/`, the shared `../../src` modules
  (`fieldReview.ts`, the KML reader and what they import), and images and fonts the JavaScript
  loads.
- **No:** anything native, which needs a new build. A new or upgraded package with native code (an
  Expo module, MapLibre), a config plugin or its options, a permission text, the identifiers, the
  icon, the Expo SDK, React Native, or linking the cable-layout module. `modules/` and
  `crates/cable-layout` once linked.

An update is offered only to a build whose **native fingerprint** matches. `app.config.ts` sets
`runtimeVersion: { policy: 'fingerprint' }`: at build time `expo-updates` hashes the native inputs
with `@expo/fingerprint` and writes the hash into the build as its runtime version, and `eas update`
hashes them again and publishes the update under that hash. A phone asks only for updates of its
own runtime version, so an update can never load JavaScript into a build whose native side it was
not made for. `fingerprint.config.js` says what is hashed: the resolved app config (including the
variant's name, identifiers and channel, so each variant has its own runtime version), the
autolinked native packages and their config plugins, and the files the config names (the icon,
`src/updates/updatesConfig.ts`). It skips the `package.json` scripts and `.gitignore`, which build
nothing, and the generated `ios/` and `android/` folders. It never hashes JavaScript.

Measured on 11 December 2026 (production, `npm run native:fingerprint`): iOS `9fe4f7cd…`, Android
`01ffdec3…`. A comment added to `src/components/PacksSheet.tsx` and an export added to
`src/shared/roadDesigner.ts` left both unchanged; the fingerprint's sources name no file outside
`apps/mobile` (`../../src` is not among them, so no edit there can move it). Changing the location
permission text moved them to `41f81615…`/`96c85365…`, and taking `pgmaps-cable-layout` off
`expo.autolinking.exclude` to `0ad538c5…`/`9e733980…`. All three edits were undone.

### How the app takes one

- `checkAutomatically: 'ON_LOAD'` with `fallbackToCacheTimeout: 0`: the app **starts at once** from
  the code it holds, with or without a connection, and asks for an update in the background. A
  downloaded update runs the next time the app is started from cold.
- **The app never restarts by itself.** Packs and basemaps → **About** shows the version, the
  variant, the code running (as built, or the update's id and date) and the channel. **Check for an
  update** asks and downloads; once one is downloaded, **Restart into the update** writes every
  edit and restarts. A crew member mid-observation is never interrupted.
- If an update fails to start, `expo-updates` goes back to the code the build holds, and About says
  so.
- A development build runs what its development server sends and takes no updates; About says so.
- Each variant asks its own channel (`expo-channel-name` in the build, set by `app.config.ts` from
  `APP_VARIANT` and matching `eas.json`'s `channel`): a preview build never sees a production
  update, nor the reverse.
- The rules are `src/updates/updatesConfig.ts` (the config) and `src/updates/appUpdates.ts` (the
  check, and what About shows), pure and tested in `test/updates.test.ts`;
  `src/updates/useAppUpdates.ts` binds them to `expo-updates`.

### What is sent, and when

With updates on, at each start and at each **Check for an update**, the phone sends one HTTPS
request to `u.expo.dev` (Expo's EAS Update service) for the project. It carries the platform, the
runtime version (the fingerprint), the channel, the ids of the update running and of the one the
build holds, a random id `expo-updates` makes once per installation (`EAS-Client-ID`, which Expo
uses to spread a gradual rollout), and, after an update failed to start, its error message (at most
1,024 characters). The server sees the phone's IP address like any request. Nothing the crew
records goes in it: no position, pack, observation, photo or name. If an update is offered, its
files are downloaded from the same service. With updates off nothing is sent.

### Turning updates on (the owner, once)

1. `cd apps/mobile && npx eas-cli login`, then `npx eas-cli init`. It creates the EAS project and
   prints its id. `app.config.ts` is a dynamic config, so `eas init` cannot write the id itself:
   paste it into `EAS_PROJECT_ID` in `app.config.ts` and commit it (a project id is not a secret).
   `PGMAPS_FIELD_EAS_PROJECT_ID` overrides it for one shell. The config then sets `updates.url` to
   `https://u.expo.dev/<id>`, `updates.enabled` to true and `extra.eas.projectId`.
2. Make new builds (`npm run eas:preview`, a production build). Builds made before step 1 have
   updates off for good; adding the id also moves the fingerprint.
3. When a build goes to crews, record its fingerprint with
   `npm run native:fingerprint -- --record preview` (or `production`) and commit
   `fingerprints.json`.
4. Publish the first update: `npm run update:preview -- --message "…"` (it runs
   `APP_VARIANT=preview eas update --channel preview`; `update:production` likewise).

### Publishing, and checking first

```sh
cd apps/mobile
npm test && npm run typecheck
npm run native:fingerprint -- --check     # 0: every recorded build takes it; 1: lists what moved
npm run update:preview -- --message "Fix the station readout"
```

`--check` recomputes each recorded build's fingerprint and names the sources that changed. If one
moved, an update published now carries a runtime version no phone in the field has, so none of them
would see it: make a new build instead. `npx eas-cli fingerprint:compare` makes the same comparison
against the builds EAS made, with an account. Publish under the variant's `APP_VARIANT` (the
`update:*` scripts set it): the variant is part of the fingerprint, so an update published for the
wrong one reaches no build. There is no automatic workflow for this; the repository's rule is that
only `checks.yml` and `deploy.yml` run on their own.

Rolling back: republish the update before the bad one to the channel (`eas update:republish`), or
send the channel back to the code its builds hold (`eas update:roll-back-to-embedded`); phones take
either at the next start or check, like any update. `eas update:rollback` asks which. These
commands are eas-cli's and were not run here (no account): check `npx eas-cli update --help` for
the version in use.

## Run it

Use Node 22 or newer and npm. Install the app on its own; it is not a root workspace:

```sh
npm --prefix apps/mobile install
```

### Checks that need no native build

```sh
cd apps/mobile
npm run typecheck            # node scripts/typecheck.mjs
npm test                     # vitest run (Node)
npx expo export --platform ios --platform android --output-dir /tmp/pgmaps-field-export
npx expo-doctor
npm run native:fingerprint   # the native fingerprint per variant and platform (see "Updates")
```

`expo export` writes Hermes bytecode bundles; add `--source-maps` to see which `src/` modules went
in.

### A development build on your own machine

This needs Xcode and CocoaPods for iOS, or Android Studio with an SDK and an emulator or device.
`expo run:*` generates the native projects from `app.config.ts` (`ios/` and `android/` are
git-ignored; never edit them by hand), installs the pods or Gradle dependencies and installs the
app:

```sh
cd apps/mobile
npm run ios        # APP_VARIANT=development expo run:ios
npm run android    # APP_VARIANT=development expo run:android
npm start          # serve the JavaScript to an installed development build
```

CocoaPods needs a UTF-8 locale: without one `pod install` stops with "Unicode Normalization not
appropriate for ASCII-8BIT". Set `LANG=en_US.UTF-8` in the shell that runs `npm run ios`. The first
iOS build also needs a simulator runtime (`xcodebuild -downloadPlatform iOS`, about 8 GB).

### Through EAS

```sh
cd apps/mobile
npx eas-cli login
npx eas-cli init                 # links an EAS project; its id goes in app.config.ts ("Updates")
npm run eas:dev:simulator        # iOS simulator build
npm run eas:dev                  # development builds for devices (internal distribution)
npm run eas:preview              # standalone internal build (Android APK)
```

EAS uploads the repository from its root, because the app reads `../../src`. Add a `.easignore` at
the repository root before the first build so `public/data`, `vendor/`, `examples/` and other large
folders are not uploaded (it was not added here, to keep this change inside `apps/mobile`). Builds
do not need the submodules. No keys or tokens are committed; EAS credentials stay in the owner's
account.

## First device run

To check on a real phone, and again in a simulator where it applies:

- [ ] The online basemap draws; the issued line, ticks, check points and ranges draw over it; labels
      show on the online basemap.
- [ ] The location prompt shows the app's own text; position and the accuracy circle follow you;
      denying location still lets you place observations on the map.
- [ ] Open a pack from Files (iOS) and from Downloads/Drive (Android), as `.kml` and `.kmz`; open it
      twice and see it replaced, not doubled.
- [ ] Record here: the fix and accuracy are kept; Place on map: the tapped place is kept.
- [ ] Take a photo and choose one from the library; the camera and photo prompts show the app's
      text; no microphone prompt.
- [ ] Share KML and KMZ through the share sheet to Files, Mail and AirDrop/Quick Share; import both
      in the road designer and confirm ids, places, notes and checks; import again and see nothing
      added.
- [ ] Force-quit and reopen: packs, observations, photos and the basemap choice are all there.
- [ ] Airplane mode: open a pack, record with GPS, attach a photo, share to Files; the app works with
      the online basemap missing.
- [ ] Add a small raster and a small Protomaps vector `.pmtiles`; both draw offline.
- [ ] Rotate, background and return during recording; the record sheet keeps its text.
- [ ] Updates (a preview or production build made after the EAS project exists): it opens at once
      in airplane mode; About shows the version, variant and channel; an update published to its
      channel downloads, **Restart into the update** runs it with everything recorded kept, and
      the next cold start runs it too; an update for another variant never shows.
- [ ] Cable layout (development build, after `npm run native:cable` and with `pgmaps-cable-layout`
      taken off `expo.autolinking.exclude`): Metro's log shows
      `Cable layout self-check: pass` on an iPhone, the iOS simulator, an arm64 Android phone and
      the x86_64 emulator.

### Simulator run, 11 December 2026

The first native build, on an iPhone 17 simulator (iOS 27.2, Xcode 27.2), with a pack written by the
designer's own `fieldPackKml`. It is not a phone: every box above stays open until a real one is
tried.

Held:

- The online basemap, the issued line, ticks, check points, the rock range and their labels.
- The location prompt's own text, the position and its accuracy.
- A `.kml` pack opened from Files (On My iPhone).
- **Record here** (position and ±5 m kept, "about 200 m along, on the line") and **Place on map**
  ("about 302 m along, 11 m right", answering a crossing check).
- **Share KML** opens the share sheet. The exported file, read by the designer's `parseKml` and
  `readObservations`, gave both observations their place, time, check and station; reading it again
  added nothing.
- Force-quit and reopen: the pack, both observations and the framed road were there.

A second pass the same day went through the rest:

- A `.kmz` pack opens; opening the same pack again replaces it and says so.
- **Choose photo** attaches a library photo; the list shows it. **Share KMZ** wrote the document and
  the photo, and the designer's `readSpatialFile` and `readObservations` read all three observations
  across two packs (the photo reported as not kept), then nothing on a second read.
- **Take photo** shows the app's own camera prompt and no microphone prompt. The simulator's camera
  has no feed, so no picture was taken.
- **Show on map**, **Delete** (it asks first, and the photo's file goes with it) and removing a pack
  with nothing recorded under it.
- A raster and a vector `.pmtiles` both draw, with no labels over them as stated; the choice
  survives a force-quit; **Online map** comes back; an archive not in use can be removed.
- Location refused: the screen says so, **Record here** is off and **Place on map** still records.
- Rotating both ways and leaving the app and coming back keep the record sheet's text.

Found and fixed in those runs:

- No label drew: the app's symbol layers named no font, so MapLibre asked OpenFreeMap for its
  default stack and got a 404 (`ONLINE_LABEL_FONT`, `src/basemap/styles.ts`).
- **Fit road** put the road's ends behind the pack bar and the buttons (`CHROME_TOP`,
  `CHROME_BOTTOM`, `FieldMap.tsx`: the fit is padded by the safe area and what the bars cover).
- The keyboard covered the note field and **Save observation**. The sheet is now the platform's
  own (`native/Sheet`), which moves its form clear of the keyboard itself.
- **Choose photo** asked for the whole photo library, and a refusal then blocked choosing at all.
  The system's picker needs no access; only the camera is asked for (`RecordSheet.tsx`).
- A drag down on the record sheet, or **Close**, threw a typed note away with nothing asked. A
  sheet holding a note or a photo is now `locked` against the drag, and **Close** asks first.
- Removing the selected pack left none selected, so the bar read "No field pack open" over a pack
  that was. The pack opened last among those left is selected (`withoutPack`).

Not tried: Android, a picture from a real camera, sharing on to Files, Mail or AirDrop, airplane
mode, and the cable module. In landscape with the keyboard up a phone leaves the note field about
one line. The dev client's floating gear sat over the pack bar and a sheet's **Save**, so the
development build turns it off (`toolsButton: false`, `app.config.ts`); shake the phone for the
developer menu (in a simulator, Device → Shake).

A third pass the same day was on the native look: the glass chrome, the three sheets at half and
full height, the check picker, a typed note staying above the keyboard, a locked sheet refusing a
drag, **Close** asking, a library photo in the form, **Save**, **Place**, the list, **Share KML**,
and all of it again in dark appearance.

A fourth run the same day, after `expo-updates` was added (updates off, no EAS project): the
development build linked it (its `Expo.plist` reads `EXUpdatesEnabled` false, `CheckOnLaunch`
`NEVER`), started with the earlier pack and observations, and the packs sheet's **About** read
"Version 0.1.0 · development build" and "From the development server". No build with updates on
has run; that needs the EAS project.

To repeat it without a person at the simulator: boot one (`xcrun simctl boot <udid>`), install
`ios/build/Build/Products/Debug-iphonesimulator/PGMapsFieldDev.app` (`xcrun simctl install`), start
`npm start`, and open the build on it with
`xcrun simctl openurl <udid> "pgmaps-field-dev://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081"`
(iOS asks **Open** first). `xcrun simctl location <udid> set <lat>,<lon>` gives it a position, a
file copied into the simulator's `File Provider Storage` folder shows under On My iPhone, and
`xcrun simctl io <udid> screenshot` takes a picture. Taps and typing need a driver such as Maestro,
which finds the map's buttons by `record-here`, `place-on-map` and `list`, a sheet's rows by
`open-pack`, `share-kml` and `share-kmz`, and the system's own buttons by their names (**Close**,
**Save**). The pack bar is one button whose label is its two lines together.

## Before a store release

- Register real identifiers (`com.pgmaps.mobile` is a placeholder) and add icons and a splash.
- `expo-dev-client`'s launcher adds `NSLocalNetworkUsageDescription` to every variant's
  `Info.plist`; check what a production build carries, and drop the dev client from release builds
  if it is still there.
- Android declares `READ_EXTERNAL_STORAGE`/`WRITE_EXTERNAL_STORAGE` through the pickers; check they
  are needed on the Android versions supported.
- Write the privacy statements: location, camera and photos are used on the phone only and leave it
  only in a file the crew chooses to share. With updates on, say that the app asks Expo's update
  service for a new version when it opens, with the data listed under
  [What is sent, and when](#what-is-sent-and-when), and declare it in the App Store privacy details
  and Google Play's data safety form (an install id and diagnostics after a failed update).
- Record each build's fingerprint when it goes to crews (`npm run native:fingerprint -- --record`).

## Next version

- Download offline basemap areas, as designed above, and name a pack's area archive in the pack.
- Split the field-review rules out of `fieldReview.ts` and the shared types out of `types.ts` (items 1
  and 2 above), then drop `yalps` from this app.
- Edit a saved observation, with the designer told it replaces the earlier one (today it would be a
  second observation).
- Lines and areas once the designer's import reads them.
- A test that runs the bundle under Hermes itself (for example `hermes` on the exported bytecode)
  for the pack reader and the export, beyond Metro compiling it.
