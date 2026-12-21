# Prince George Census Atlas

Choose up to 16 of 40 census indicators and compare them across the same
135 dissemination areas in Prince George, British Columbia. This Expo SDK 55
app and the PGMaps project share the same React Native comparison view.

## Try it

In PGMaps, open **Projects → Prince George Census Atlas → Enter**.
The route is `/projects/prince-george-census`. For an offline copy, run
`npm run build` from this directory and open `dist/index.html` in a desktop
browser. The standalone web build embeds the data and font.

1. Choose **Datasets → Clear**. Select household income, low income, living alone and household size, then **Show 4 maps**. Search or filter by topic to explore the remaining indicators. Use **Defaults** to restore the original order.
2. In the DA menu, jump between Spruceland and Downtown. The number on each map refers to the same dissemination area. At the starting location, DA 59530053 has 503 residents and a median household income of $65,000 in 2020.
3. Hover to inspect, click to pin, drag to pan and scroll to zoom. On a phone, tap or slide one finger to inspect. Lift to keep the last position. Pan or pinch with two fingers.
4. Expand any map for its definition and census vectors. Page through other indicators without losing the selected point. On a web server, bookmark the address to keep the dataset list. File-based and native sessions keep choices in memory.
5. On the web, tab to a map and use arrows to inspect, Shift for larger steps, Enter to pin, Escape to release, plus and minus to zoom and 0 to reset the camera.

## Run locally

Use Node.js 22.13 or newer and npm in this directory. For a fresh PGMaps checkout, initialise the pinned
data submodule first and run `npm run projects:linked` in the repository root.

```sh
npm ci
npm run web
```

For iOS and Android, run `npm start` and use a compatible Expo SDK 55 client
or development build. The simulator shortcuts are `npm run ios` on a Mac with
Xcode and `npm run android` with an Android SDK and emulator. The mobile entry
is `App.tsx`. Web uses `web.tsx`. The comparison component is `src/Atlas.tsx`.
The PGMaps host uses the same React Native map cards through `comparison.js`
with the PGMaps sidebar, table and dialogs. Old `/dev/atlas` bookmarks open
the Prince George Census Atlas under Projects.

```sh
npm run check
npm test
npm run build
npm run test:browser
npm run export:native -- --output-dir dist-native
```

The browser suite uses a temporary loopback server and Chromium. Set `CHROME`
to your browser executable if needed. Set `ATLAS_URL` to an existing project
URL to run the same browser tests in PGMaps. Expo exports JavaScript bytecode
for native builds. Device installation requires a compatible native runtime.

## Reuse the view

Build a snapshot with the ordered fields in `src/model.ts`. Call
`prepareAtlas(snapshot)` once per project and pass that model to
`<Atlas model={model} onChange={saveDatasetIds} />`. Mount the view in a
container with a known height. On a project change, use the slug as a React
key to start a new camera. The [PGMaps workspace guide](../../docs/project-linked-maps.md)
explains how to add another project.

See [DATA.md](DATA.md) for sources and [PERFORMANCE.md](PERFORMANCE.md) for
the test method and results. [ATLANTA.md](ATLANTA.md) documents the historical
test fixture used by the standalone model tests.
