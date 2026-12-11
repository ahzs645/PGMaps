# PGMaps Agent Instructions

## CI workflows

- Only `checks.yml` (typecheck, lint, format, unit tests) and `deploy.yml` (Pages build; deploys on `main`) run automatically.
- Feature-specific browser or reference suites (forest drought, forestry roads, roads vs native R, MMGIS, Nechako, viewshed and any new one) are `workflow_dispatch` only. Do not add `pull_request` or `push` triggers to them; run them by hand (Actions → Run workflow, choosing the PR branch) when a change needs that evidence.

## Core type check

- `npm run typecheck:core` (`scripts/core-typecheck/check.mjs`, run in `checks.yml`) is how the compiler holds the "keep X free of DOM access" rules below. It compiles the files in `scripts/core-typecheck/files.txt`, and everything they import, with `tsconfig.core.json`: ES2022, no DOM lib, no ambient `@types`, and only the globals in `scripts/core-typecheck/runtime-globals.d.ts`, which Node, Hermes (React Native) and browsers all provide. A worker's `/// <reference lib="webworker" />` and a library's `/// <reference types="node" />` load nothing there. It guarantees that a listed file, and what it imports, names no browser or Node API, outside the files on the exceptions list.
- To add a file, put its path (or its folder's `*.ts` glob) in `files.txt` and run the check. A path that names no file fails, so move the line when you move the file. Fix what it reports: a type a `.ts` file imports from a `.tsx` goes in a `.ts` both import (as `metric-summary-items.ts`, `savedFigure.ts`, `forestConfiguration.ts`), a DOM type alias is written out, a platform call is passed in.
- A file that cannot pass yet for a real reason goes in `scripts/core-typecheck/exceptions.json` with that reason; every error in it is accepted. The check fails on an error in any other file, and on an excepted file that no longer errors, so the list only shrinks: remove the entry when you fix the file. Never add to `runtime-globals.d.ts` a name a phone's Hermes lacks (`WebAssembly`, `MessageChannel`, `caches`, `OffscreenCanvas`, `Worker`, `Blob`, `structuredClone`, `DOMException` …); `TextDecoder` waits until Hermes' support is confirmed. The toolkit's `/terrain` files are on the list until it is split upstream so the pure grid code no longer imports the browser tile loader.

## MapLibre 6

- Import MapLibre as a namespace (`import * as maplibregl from 'maplibre-gl'`); v6 has no default export, and a test mock must export names, not `default`.
- `vite.config.ts` aliases the bare `maplibre-gl` to `src/lib/maplibre-gl-entry.ts`, which sets the worker URL before any map exists. MapLibre 6 locates its worker at run time in a way Vite cannot see; without the alias no map loads a tile. Keep the alias exact (`/^maplibre-gl$/`) so `maplibre-gl/dist/...` still reaches the package.
- deck.gl overlays attach only through the toolkit's `useDeckOverlay` (`@/components/ui/map-deck`), which calls `exposeMapTransform` first. MapLibre 6 moved `map.transform` onto the map's camera, and `@deck.gl/mapbox` 9.3 reads `map.transform.height` on every frame of an interleaved overlay: without the getter each frame threw and no deck.gl layer drew on any map (CCISS, the portal vectors, the AQ and walkability overlays), with only a console error to show for it. Never create a `MapboxOverlay` in a page; check a deck.gl page after any MapLibre or deck.gl upgrade.
