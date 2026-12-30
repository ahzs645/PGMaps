# PGMaps Desktop (experimental)

A locally installed Electron shell for the existing PGMaps React/Vite application.
The web deployment, root npm workspace and existing source of truth remain unchanged.
No hosted PGMaps page gets native privileges.

## Map data delivery

The Electron renderer uses the same `https://data.map.ahmad.sh/` requests and [R2 read budget](../../docs/r2-read-budget.md) as web and Field. Warnings apply to the combined 500,000 and 800,000 reservations. After 1,000,000, fresh cache hits can work while new reads return 503 until the 18th at 00:00 UTC.

For delivery changes, open a PMTiles layer in the desktop app and pan into a new area. Check for 206 responses and matching Content-Range values. If requests return 503, follow the runbook before clearing caches. Keep bucket credentials out of both the renderer and the main process.

## Prerequisites and development

Use Node 22 (root .nvmrc), npm and Git with the repository's recursive submodules.
Run from the repository root:

```sh
git submodule update --init --recursive
npm ci
npm run data:sync-from-bcdatamapper
npm --prefix apps/desktop install
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

In a second terminal, run:

```sh
npm --prefix apps/desktop run dev
```

`dev` bundles the main process, preload and workers (`npm run build`, esbuild into
`dist-electron/`) and starts Electron on the Vite origin.

Vite owns development and hot reload; the desktop package owns its runtime. Development
uses a separate local profile and trusts only the explicit loopback development origin.
Never point the native bridge at a production website. The pinned Electron and builder
versions match the inspected T3 Code package; review the desktop package's own generated
npm lockfile after installing and commit it before a reproducible release.

## Run the local built application

From the root, use the same web build and generated data as Pages, not a second UI:

```sh
npm run build:deploy
npm --prefix apps/desktop run build
npm --prefix apps/desktop start
```

Build with the normal root base path (/); an alternate Pages subpath is not a desktop build.
The packaged origin is pgmaps://app, not file:// or the public website. Standard routes,
range requests, WebAssembly, workers and secure-origin features are supported by the asset
handler. Other vendors still use PGMaps' existing data hosts. CORS, service-worker
caching and map/engine behaviour must be verified in a real Electron runtime.

## BCDataMapper

**BCDataMapper → Prefer current data** is on at launch. The app requests each file when
a page needs it. Open **Recent data sources** to check the last 20 files. Choose
**Use saved snapshots only** to work offline or reproduce the bundled release.
Selections affect new requests in the current session. Reload a page to refresh data
it already holds. Save any unfinished work before reloading.

| Source | What the page received |
| --- | --- |
| live | A named provider read using BCDataMapper's own GIS or snow survey reader |
| published | The latest compatible file served by the configured BCDataMapper or PGMaps site. Its data can be older than the request. |
| fallback | The copy bundled with the app after the provider or publication failed a read or validation |
| saved | A bundled copy selected explicitly, used offline or needed for an indexed product or a range read |
| unavailable | The saved file was missing or unreadable |

The first release supports 46 new provider paths. They cover city GIS, school
catchments, heat and shade inputs, roads, two paths for the same child care data and
two snow survey CSVs. BC Power keeps its eight explicit layer controls. Its download
links always give the saved files. A failed power request uses the gallery's existing
visible fallback. Saved-only mode also prevents those power requests.

The build derives the list from `scripts/lib/bcdatamapper-mappings.mjs` and the
submodule's `pages/site.json`. It stages the hosted folders in
`dist-electron/bc-data` (about 619 MiB) for the installer. The remaining local files
come from the web build. The public web build does not gain a second copy. Rebuild
Desktop after a data sync changes paths or schemas.

The preload resolves exact public file names through `withBase`. The main process
accepts only named GETs from the trusted app origin and constructs its own HTTPS
requests without credentials or redirects. Explicit data-host overrides, versioned
URLs, direct third-party URLs, workers without a bridge, app-owned files, private
opt-ins and other vendors keep their normal loading paths. A worker can use a
resolved URL passed to it by the page. CCISS, Corridor editions and weather
replays stay on one bundled version. There is no background scraper or disk cache
of live replies.

At most four automatic reads run together. The provider deadline is 20 seconds
and the publication deadline is 8 seconds. Reads are capped at 64 MiB with a
96 MiB decoded gzip limit. Checks include a matching CSV header or JSON shape,
GeoJSON geometry and field checks, and a guard against losing over 20% of
array or feature rows. A seasonal snow feed can start over. Failed reads back
off for 30 seconds. Concurrent callers share the request and successful reads
stay in memory for up to five minutes, with a 64 MiB total limit.

To add a provider, register a fixed read in BCDataMapper's
`datascrapers/live/sources.mjs` and test the shape against the public file.
The Desktop build verifies every direct read has a saved file. Keep outputs
requiring preprocessing or joining several sources on the publication path.

## Mini maps

In **Mini maps**, paste a Google Drive file link under **Package link** and choose **Open link**.
Anyone with the link must be able to download the ZIP. For private files, choose **Open ZIP**.
Desktop uses the same React importer as the website and shares link handling, size limits and
package validation with Field. The renderer keeps its normal browser security settings.

## Local compute

Use **Local compute → Generate procedural tree atlas…** and choose a parent folder.
A new unique output folder receives five PNG sheets and a final manifest (layout,
source revision, dimensions and SHA-256). Species fill rows, then wrap into side-by-side
blocks once a column would pass the texture limit, so the manifest gives each species
both a `speciesRow` and a `speciesBlock` (a cell's column starts at
block × variants × azimuths). The surface maps retain the depth alpha
channel that the older preview exporter makes opaque. This is the existing deterministic
CPU bake, running in an isolated Electron utility process, not a second tree renderer.
Use Cancel to stop the child. A missing manifest means the result is incomplete.
The menu also shows Electron/Chromium, GPU feature status, basic GPU information, CPU,
RAM and build revision. Hardware acceleration remains enabled by default; WebGPU
availability depends on the actual graphics adapter, OS and Electron build.

The bundle is PGMaps' atlas format, **not** a SmartImposter-compatible texture pack.
Next: build an explicit conversion/bake stage for a pinned MIT SmartImposter fork
using PGMaps procedural geometry; add the format's view mapping, normals, depth,
LOD data, validation and controlled renderer integration. Do not package Quixel
Megascans demo files or textures without separate distribution rights.

## LidarBC tiles and whole catchments

The road designer's **Load 1 m DEM → LidarBC** gets **Download and load** here. The LidarBC object
store sends no CORS headers, so a web page can only link its tiles. The main process is not a page:
it downloads them into `userData/lidarbc-tiles/` (`src/lidar/LidarBcTileCache.ts`), one at a time,
with progress and cancel, and serves them back to the page by byte range from
`pgmaps://lidarbc-cache/<sha-256 of the URL>.tif` (`src/lidar/lidarBcCacheHandler.ts`, CORS for
the app's own page only). A tile already cached is not downloaded again; past 20 GB the least
recently used go. **Local compute → Show / Clear LidarBC tile cache** opens or empties it. Only
https URLs on `nrs.objectstore.gov.bc.ca` under `/gdwuts/` ending `.tif` are fetched
(`lidarBcTileUrl`), and a file is kept only if it starts as a TIFF does and is as long as the
response said. Downloads use Electron's `net.fetch`: the system's proxy and certificates.

The designer's drainage check measures whole catchments at the crossings through the bridge too:
`src/workers/whole-catchments.ts` runs the designer's own code
(`src/pages/dev-forestry-roads/wholeCatchmentsOffPage.ts`) in a utility process, with up to 400
regional tiles and 8 million cells instead of the page's 64 and 2 million, and cancels with the
check. In a browser both keep their web paths: download then load, and routing on the page.

## Test and package

```sh
npm --prefix apps/desktop test            # Node only: protocol, tile cache, cache scheme, trust
npm --prefix apps/desktop run typecheck   # needs `npm --prefix apps/desktop install` for Electron's types
npm --prefix apps/desktop run build
npm --prefix apps/desktop run test:atlas
npm --prefix apps/desktop run smoke -- --smoke-atlas
npm --prefix apps/desktop run smoke:network   # one real LidarBC tile and one catchment
npm --prefix apps/desktop run test:e2e        # the designer's LidarBC Download and load, end to end
npm --prefix apps/desktop run dist
npm --prefix apps/desktop run smoke:packaged
```

The smoke fails unless the page's renderer runs inside the operating system's sandbox, read from
the process (`src/app/rendererSandbox.ts`: a seccomp-bpf filter on Linux, the process metrics on
macOS and Windows), so a run started with `--no-sandbox` cannot pass. Chromium refuses to run as
root without that switch: run the smoke and the end-to-end test as a normal user. On Linux the
SUID helper needs `chown root:root` and `chmod 4755` on `node_modules/electron/dist/chrome-sandbox`
(CI does this), unless unprivileged user namespaces are allowed.

`test:e2e` (`e2e/`) drives the real app with Playwright: it imports a block near Prince George,
opens Load 1 m DEM → LidarBC, checks the desktop plan, downloads and loads the tiles into a
throwaway profile (`--user-data-dir`), then loads again and checks every tile came from the cache.
It needs the network and the built site in `dist/`, or `PGMAPS_DESKTOP_E2E_DEV=1` with the Vite
dev server on 127.0.0.1:5173; on Linux run it under `xvfb-run -a`. It runs by hand only: no
workflow runs it yet.

The tests run on Node's own TypeScript stripping (`--experimental-strip-types`): only erasable
syntax, `.ts` in relative imports. The bridge's wire format, `src/lib/desktop/contract.ts`, is
shared with the web app and tested there by Vitest. Run the atlas test only after building. Run the Electron smoke after the
web build, on a display-capable machine. The optional --smoke-atlas flag also exercises
Electron's utility process with the real bundled generator. Linux CI needs Xvfb and Chromium libraries.
The manual Desktop build workflow stages the Linux-built web app and worker once, then
smoke-tests and packages on Linux x64, Windows x64, and both macOS architectures. It checks the packaged app itself, including the utility worker. It uploads temporary unsigned
artifacts, not releases. The dist command uses Electron Builder to make the host platform's unsigned
DMG, NSIS or AppImage in apps/desktop/release; it never publishes automatically.
The web build is an extra resource outside ASAR; the workers are unpacked from it (`asarUnpack`) for the utility process. The flagged
Great Forest test fonts are excluded from installers. A wider third-party asset,
data and dependency licence review, signing/notarization, icons, installed/OS-trust checks,
GPU hardware benchmarks and a committed desktop lockfile are release gates.

## Layout

As in T3 Code's desktop app, `src/main.ts` only composes; each part lives by its area, in
TypeScript bundled to `dist-electron/`:

| Folder                      | What                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| `src/app/`                  | configuration and profiles, diagnostics, the smoke test                                               |
| `src/electron/`             | the `pgmaps://app` asset handler and byte-range file responses                                        |
| `src/window/`               | the window, which pages are trusted, external links, the menu                                         |
| `src/ipc/`                  | `DesktopIpc.ts` (sender check and payload parse for every handler), one file per method in `methods/` |
| `src/lidar/`                | the LidarBC tile cache and its scheme                                                                 |
| `src/jobs/`, `src/workers/` | utility-process jobs and their entries (tree atlas, whole catchments)                                 |
| `src/preload.ts`            | `window.pgmapsDesktop`, the bridge in `src/lib/desktop/contract.ts` (version 2)                       |

The contract, like T3 Code's `packages/contracts`, is the one place for channels, request and
answer shapes and their parsers; the main process parses every payload with it before acting, and
the preload checks the answers it hands the page. Pages read the bridge with `desktopBridge()`
(`src/lib/desktop/bridge.ts`), `null` on the web. T3 Code's Effect services are not used: plain
functions are enough for this app's few handlers.

## Architecture / upstream references

Inspired by T3 Code's MIT-licensed desktop structure:

- https://github.com/pingdotgg/t3code/tree/main/apps/desktop
- https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/electron/ElectronProtocol.ts
- https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/backend/DesktopBackendManager.ts
- https://github.com/pingdotgg/t3code/tree/main/apps/desktop/src/ipc
- https://github.com/pingdotgg/t3code/blob/main/scripts/build-desktop-artifact.ts

These files are an independent PGMaps implementation, not copied T3 Code source.
The `app` host serves only the built asset directory, and `lidarbc-cache` only tiles the cache
holds. Main owns native menus, window lifecycle, downloads and the utility processes; preload
exposes only the versioned bridge, and main validates the sender, its main frame and the payload. No arbitrary process, path or shell API is
exposed to browser code. No sandbox or CORS bypass and no forced GPU flags.

The next job adapters should use narrow validated job schemas, streamed progress,
cancellation, private user-selected inputs and outputs, and explicit local/remote
execution targets. Reuse scripts/forestry/engine-runner.mjs and the existing
worker capture contract for renderer experiments, and the existing LiDAR/CHM
processing pipelines for native GIS. Persist manifests and projects outside the
checkout; do not silently migrate the web origin's IndexedDB or service-worker caches.
