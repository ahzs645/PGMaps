# PGMaps Desktop (experimental)

A locally installed Electron shell for the existing PGMaps React/Vite application.
The web deployment, root npm workspace and existing source of truth remain unchanged.
No hosted PGMaps page gets native privileges.

## Prerequisites and development

Use Node 22 (root .nvmrc), npm and Git with the repository's recursive submodules.
Run from the repository root:

```sh
git submodule update --init --recursive
npm ci
npm --prefix apps/desktop install
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

In a second terminal, run:

```sh
npm --prefix apps/desktop run dev
```

Vite owns development and hot reload; the desktop package owns its runtime. Development
uses a separate local profile and trusts only the explicit loopback development origin.
Never point the native bridge at a production website. The pinned Electron and builder
versions match the inspected T3 Code package; review the desktop package's own generated
npm lockfile after installing and commit it before a reproducible release.

## Run the local built application

From the root, use the same web build and generated data as Pages, not a second UI:

```sh
npm run build:deploy
npm --prefix apps/desktop run build:worker
npm --prefix apps/desktop start
```

Build with the normal root base path (/); an alternate Pages subpath is not a desktop build.
The packaged origin is pgmaps://app, not file:// or the public website. Standard routes,
range requests, WebAssembly, workers and secure-origin features are supported by the asset
handler; remote datasets still use PGMaps' existing data hosts. CORS, service-worker
caching and map/engine behaviour must be verified in a real Electron runtime.

## Local compute

Use **Local compute → Generate procedural tree atlas…** and choose a parent folder.
A new unique output folder receives five PNG sheets and a final manifest (layout,
source revision, dimensions and SHA-256). The surface maps retain the depth alpha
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

## Test and package

```sh
npm --prefix apps/desktop test
npm --prefix apps/desktop run test:atlas
npm --prefix apps/desktop run smoke -- --smoke-atlas
npm --prefix apps/desktop run dist
npm --prefix apps/desktop run smoke:packaged
```

Run the atlas test only after building the worker. Run the Electron smoke after the
web build, on a display-capable machine. The optional --smoke-atlas flag also exercises
Electron's utility process with the real bundled generator. Linux CI needs Xvfb and Chromium libraries.
The manual Desktop build workflow stages the Linux-built web app and worker once, then
smoke-tests and packages on Linux x64, Windows x64, and both macOS architectures. It checks the packaged app itself, including the utility worker. It uploads temporary unsigned
artifacts, not releases. The dist command uses Electron Builder to make the host platform's unsigned
DMG, NSIS or AppImage in apps/desktop/release; it never publishes automatically.
The web build and generated worker are extra resources outside ASAR. The flagged
Great Forest test fonts are excluded from installers. A wider third-party asset,
data and dependency licence review, signing/notarization, icons, installed/OS-trust checks,
GPU hardware benchmarks and a committed desktop lockfile are release gates.

## Architecture / upstream references

Inspired by T3 Code's MIT-licensed desktop structure:
- https://github.com/pingdotgg/t3code/tree/main/apps/desktop
- https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/electron/ElectronProtocol.ts
- https://github.com/pingdotgg/t3code/blob/main/apps/desktop/src/backend/DesktopBackendManager.ts
- https://github.com/pingdotgg/t3code/blob/main/scripts/build-desktop-artifact.ts

These files are an independent PGMaps implementation, not copied T3 Code source.
The local protocol serves only the built asset directory. Main owns native menus,
window lifecycle and the utility process; preload exposes only versioned diagnostics
IPC, validating sender and main frame. No arbitrary process, path or shell API is
exposed to browser code. No sandbox or CORS bypass and no forced GPU flags.

The next job adapters should use narrow validated job schemas, streamed progress,
cancellation, private user-selected inputs and outputs, and explicit local/remote
execution targets. Reuse scripts/forestry/engine-runner.mjs and the existing
worker capture contract for renderer experiments, and the existing LiDAR/CHM
processing pipelines for native GIS. Persist manifests and projects outside the
checkout; do not silently migrate the web origin's IndexedDB or service-worker caches.
