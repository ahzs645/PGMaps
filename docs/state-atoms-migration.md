# The move to state atoms: a record

PGMaps moved its shared and asynchronous state to Effect atoms between 9 and 10 December 2026, tool by tool, in three waves after the block planner's pilot. This file is the record of that move: what each package moved, what it cost, and what was left on purpose and why. `docs/state-atoms.md` is how state is written now; read it first. The move is finished: what is still on plain React state is either listed under **Settled exceptions** (decided, not pending) or under **Not moved** (no decision against it, nobody has it).

## Adding state to a migrated tool

A tool is migrated when it has a `state/` folder and its page renders inside its `ToolState` (block planning, legal review and the rules workbench, LiDAR, timber volume, AVAST, Castor, forest drought, Food, Air Quality, BC Assessment, CCISS, PG Data, Score Builder and the labs, Nechako, the road designer, visual quality). To add state to one:

1. **Decide whether it is state at all.** A component's own fold, hover, draft or tab stays `useState`. It becomes an atom only when it is shared between components, outlives the component that shows it, or starts asynchronous work (a read, a worker, a timer).
2. **Put it in the tool's `state/` folder**, in the module of its subject, as a `keepAlive` atom with a label naming the tool (`road-design:…`). The module is portable: it imports no React and names no browser global, and the core type check holds it (`scripts/core-typecheck/files.txt` lists the folder). Anything that needs the browser (a `Worker`, `localStorage`, a canvas) goes in `state/web.ts` and reaches the portable module as a capability atom (`capabilityAtom`, with a `refusing` default that says where it is given).
3. **An atom that reads the clock or a service is built through `toolRuntime`** (`toolRuntime.atom`, `toolRuntime.fn`), never `Atom.make` or `Atom.fn`. `runtimeAtoms.test.ts` fails otherwise. A test fixes the date with `testRegistry({ now })`.
4. **Use the shared runtime before writing a helper** (`docs/state-atoms.md`, **The shared runtime**): showing a read (`lastRead`, `useRead`), progress, a numbered read a panel joins, undo status, an atom as a store, a run that waits for quiet, a worker that takes one ask at a time. A helper a second tool needs goes in `src/lib/state/` with a test.
5. **Write the test against the atom**, through `testRegistry` with the services and capabilities it reads, and keep the component's own test on its assertions.
6. **Run the checks** in `docs/state-atoms.md`, **Migrating a tool**: `tsc -b`, the core type check, lint, the unit suite, the build (the shell must not gain Effect), and the tool's e2e specs.

## Settled exceptions

These stay off atoms by decision, after measurement or for a stated reason. They are settled: do not move them without new evidence that answers the reason given.

- **The shell's stores** stay `useSyncExternalStore`: `lib/interfaceTheme.ts`, `components/ui/color-vision-preview.tsx`, `components/ui/pane-resize.ts`, `components/ui/movable-content.tsx`, `components/ui/map-coordinate-format.ts`, `branding/useBranding.ts`. Each is read by the shell or by every map, so moving one would put Effect's runtime, about 54 KB gzipped, on every page; the build fails when Effect reaches the shell (`scripts/offline-precache-plugin.ts`). T3 Code itself keeps its theme and panel state off atoms for the same kind of reason.
- **The road designer's selected station** (`stationStore.ts`, `roadStation.tsx`) stays a plain store. It changes every frame during a scrub; measured with the store, a profile drag step re-renders about 107 to 108 components with no long frames (`docs/forestry-road-design/station-scrub-2026-12-09.md`). An atom adds a registry notification per frame for nothing the store does not already give, and the figure is the one to hold.
- **The road designer's vegetation evidence** (`vegetationEvidenceStore.ts`) stays a session store keyed by terrain checksum. It holds grids returned by the point-cloud worker and is read only beside that worker's results; nothing else subscribes.
- **The road designer's kept DEM** (`ownDemStore.ts`) stays on its own IndexedDB opener. It keeps the person's large GeoTIFFs as `Blob`s read only through `readKeptOwnDem` (`docs/agent-rules/forestry-road-design.md`); an atom must never hold the file's bytes, and `LocalStore` does not open a database of `Blob`s.
- **Visual quality's site transition** (`transitionSite`, `siteTransition.ts`) keeps its generation guard. Replacing it by interruption means proving, each with a test, that every cancellation it makes (capture, renders, preview, run, the checkpoint's `checkpointMayReplace`) still happens; that could not be done, and a missed one shows only as a stale write after a site change.
- **Visual quality's own photos** (`useFieldPhoto` and the photo queue) stay as they are. Their speed rules are measured frame by frame on a real GPU (`docs/agent-rules/photo-matching.md`), and no real-GPU check was available to hold them through a move.
- **Which renderer draws the road view** stays page state in `DevForestryVisuals.tsx` (the road view's drive settings), beside the drive camera and the engine frame it mounts (`ExternalRoadRenderer`); the drive camera and its frame loops were outside the move, so the choice stays with them.
- **The toolkit** (`packages/geo-toolkit`) takes no Effect (`docs/state-atoms.md`, **The toolkit stays free of Effect**).
- **Component-local UI state** stays `useState` (step 1 above).

## Not moved

No decision keeps these off atoms; nobody has them.

- **LiDAR**: the rest of `useLidarWorkspace` (its analysis and tree state adjust during render as inputs change, which an atom write cannot do: its input derivations must move first) and the smaller per-component reads started by an effect.
- **CCISS**: `useLegacyData` and its dialogs (`LegacyAnalysisDialog`, `ShinyReportDialog`, the comparison dialogs).
- **The project story**: `useStorySources` and the editorial contexts. Read `docs/project-map-stories.md`, **Changing the renderer**, before moving any of it.
- **PG Data**: reads through the shared fetch hooks, until those hooks have an atom version.

## The record

### The pilot

The pilot moved four kinds of state in the block planner: the page's plan and the map's schedule and year (a `useState` cluster), the patch run (a worker started by an effect), the tenure read (a network read started by a click) and the DataBC reads (a worker reporting progress). Three slices, 20 files changed or added, about 790 lines added and 205 removed, about half of it tests. The shared runtime (`src/lib/state/`, 8 files, 359 lines with its tests) is done once and is not counted again.

**P1, as measured** (branch `effect-p1-shared`, two slices): 36 files changed, about 1,420 lines added and 400 removed, 516 of them tests, in about 1½ hours of agent time from the branch to the report, against the 6 estimated. It came in under because two of its five units (the contexts) needed no change once assessed, the three stores were small, and the old forest client, priced as a risky unit, fitted the connection pattern with no change to its worker beyond moving its message types. The verification (type check, core check, lint, 54 unit files, boundary, build, the 11 e2e tests) was about a third of it. Expect wave 2's packages to come in under their estimates only where their units are as small; the per-unit rate below still stands for a page's own state.

Per unit, as measured: **a unit of state (one store, one context, one page cluster or one asynchronous read) took about 30–45 minutes of agent time** including its tests, the type check and the lint; a unit whose test had to learn a fake worker took the upper end. Packages were estimated at 40 minutes a unit plus an hour each for the tool's `ToolState`, its e2e run and its bundle check.

### Inventory at the start

Taken 10 December 2026 on `effect-atoms-pilot`. `useState`/`useReducer` calls by folder (a ceiling on the work, not the work):

| Folder | Calls | Files with state | Async reads started by an effect (files) |
| --- | --- | --- | --- |
| `src/pages/dev-forestry-roads` | 942 | 163 of 756 | 3 (most reads are in workers driven by `useRoadWorkspace`) |
| `src/pages/dev-forestry` | 417 | 79 of 399 | 3 |
| `src/pages/dev-lidar` | 329 | 48 of 122 | 18 |
| `src/maps` | 1,064 | 153 of 524 | 38 |
| `src/components` | 339 | | 9 |
| `src/pages/cciss` | 102 | | 3 |
| `src/pages/legal-review` | 36 | | 1 |
| `src/pages/legal-workbench`, `forestry-castor`, `forest-drought`, `dev-forestry-volume`, `dev-avast` | 25, 29, 24, 27, 18 | | 2 (volume), 2 (avast) |

Within `src/maps`: Nechako 469, PG Data 153, Score Builder 90, Air Quality 70, project story 52, BC Assessment 44, Food 39. The largest page hooks: `useLidarWorkspace` 37, `useFieldPhoto` 36, `useRoadWorkspace` 27, `useVisualsExport` 20, `useAssessmentTools` 20, `usePlanDisplay` 19, `useSentinel2` 19, `useWaterData` 17, `useRouletteState` 16. The largest pages: `DevForestryVisuals` 119, `DevForestryRoads` 96, `DevBoundaries` 42.

`useSyncExternalStore` stores outside the planner and the shell:

- shared: `components/raster-data/myRasterSources.ts`, `components/ui/symbol-style-fields.tsx`, `components/ui/use-saved-contents.ts` (all three moved in P1)
- road designer: `cableLayout/editStore.ts`, `cableLayout/useCableLayout.ts`, `canopy/icesat2Store.ts`, `canopy/useCanopyHeight.ts`, `costPlaces/useCostPreferences.ts`, `filesDialogStore.tsx`, `planSightlines.ts`, `roadStation.tsx` with `stationStore.ts`, `useRoadColouring.ts`, `vegetationEvidenceStore.ts`
- visual quality: `engineBrowserOptions.ts`, `viaReport/userRecipeStore.ts`
- LiDAR: `imports/session.ts`, `useTreeInspection.ts`
- legal review: `useCaseColours.ts`
- maps: `foodmap/components/RestaurantMap.tsx`, `project-story/useStorySources.ts`

State-carrying contexts (configuration contexts such as the interface kit stay):

- shared: `branding/PreparerProfile.tsx`, `components/ui/section-open-reporter.ts` (both assessed in P1 and kept as contexts: each carries a handle, not state; `docs/state-atoms.md`, **State-carrying contexts**)
- road designer: `roadStation.tsx`, `Charts.tsx`, `RateAdoption.tsx`, `scheduleToolbar.tsx`
- visual quality: `PlanMapLegend.tsx`, `stepShown.ts`
- LiDAR: `lidarFrame.ts`
- maps: `project-story/editorial/EditorialStory.tsx`, `editorialBasemap.ts`, `project-workspace/ProjectPortalVectorLayer.tsx`

### Waves 1 and 2

Folders in brackets are what each package owned; nobody else edited them while it ran.

#### Wave 1: shared code

**P1. Shared stores and services** [`src/lib/state/`, `src/components/raster-data/myRasterSources.ts`, `src/components/ui/use-saved-contents.ts`, `src/components/ui/symbol-style-fields.tsx`, `src/branding/PreparerProfile.tsx`, `src/components/ui/section-open-reporter.ts`] **Done** (`effect-p1-shared`).
- `src/lib/state/` is split into portable modules (listed in the core type check) and web bindings (`web/`): `docs/state-atoms.md`, **Portable atoms and their bindings**. The planner's state follows the rule: its worker factories moved to `state/web.ts`, `AnalysisState` into `state/analysis.ts`, the old forest worker's message types into `oldForest/protocol.ts`, and `tenure.ts` stamps its day from the clock.
- Services: `GeoTiff` (`openGeoTiffModule`), `LocalStore` (IndexedDB at the tool's own database and version; refuses a database `STORE_CATALOGUE` does not list), Effect's `Clock` (`localDay`, `isoNow`); `testRegistry` takes `geoTiff`, `store` and `now`. A registry with no services refuses each read by name.
- The shared worker: `workerConnection`, proved on the planner's old forest client (`state/oldForest.ts`; `oldForestClient.ts` is gone), taken from P2.
- The three stores are atoms of the web app's registry (`web/appRegistry.ts`) with their keys, formats and old APIs kept; the two contexts stay contexts.

#### Wave 2: tools, in parallel

The six packages ran at once on 10 December 2026 and were merged into `t3-unification` (`fc1b9b05`, `0717ce3f`, `c0aa999e`, `a9deaa8c`, `ac125a70`, `1e07a3fa`). **Each took about 1 to 2½ agent-hours from its branch to its report, against 5 to 22 estimated**: about 10 agent-hours in all against 78. Each agent was forbidden to edit `src/lib/state/`, so each built what it lacked in its own folder; the consolidation that followed (branch `effect-consolidate`) moved those helpers into the shared runtime and is not counted above.

**P2. Finish the block planner** [`src/pages/block-planning/`] **Done** (`effect-p2-block-planner`: 3 commits, 22 files, 1,104 lines added, 325 removed; estimated 6 hours).
- The Board check and the riparian overlap are atoms over `workerCall`; the click reads in `CrossingReads`, `FspPanel`, `GrazingEvidence` and `GroundInstruments` are function atoms their panels own, built from `readWithProgress` and `readStates` (now `src/lib/state/reads.ts`). `RecordsSection` starts no read of its own (the plan's FSP reads are `FspPanel`'s).
- Left: nothing of the package. Its helpers moved to `src/lib/state/` in the consolidation; `analysisRunAtom` no longer keeps its worker after it answers (`docs/state-atoms.md`, **Workers**).

**P3. Legal review and the rules workbench** [`src/pages/legal-review/`, `src/pages/legal-workbench/`, `src/components/legal/`] **Done** (`effect-p3-legal`: 2 commits, 18 files, 758 added, 203 removed; estimated 5 hours).
- The review file, notes, the case chosen, the new cases' scope and the map's framing are atoms; the save is an effect atom over a store factory atom (Dexie stays the opener); the ground read is a function atom owned by a panel keyed by its case; the case colours a web-binding atom. The workbench mounts its own `ToolState`: the library is read by an effect atom over a library factory atom.
- Left: nothing of the package. `CaseReview` still takes props and holds no atoms.

**P4. LiDAR** [`src/pages/dev-lidar/`] **Done, in part** (`effect-p4-lidar`: 2 commits, 36 files, 1,636 added, 813 removed; estimated 18 hours).
- The workspace's basemap, 3D terrain and transect profile, the import session, the product reads (summary, workflow, tree isolation, inventory, comparisons, VRI volume), the tree inspector's crop and pin restore, and the tile canopy scan and run are atoms.
- Left: the rest of `useLidarWorkspace` (its analysis and tree state adjust during render as inputs change, which an atom write cannot do; it needs the input derivations moved first), and the smaller per-component reads that start on an effect. `lidarFrame.ts` keeps its handles as a context.

**P5. Small forestry tools** [`src/pages/dev-forestry-volume/`, `src/components/forestry-volume/`, `src/pages/dev-avast/`, `src/pages/forestry-castor/`, `src/pages/forest-drought/`] **Done** (`effect-p5-forestry-tools`: 7 commits, 45 files, 2,840 added, 1,036 removed; estimated 9 hours).
- `useAreaVolume` (a function atom per reader; `MapVolumeTool` mounts its own `ToolState`), the timber volume page's biomass and raster reads, AVAST's inputs, candidate read, run and VRI fill (its worker now a `workerConnection` with a cancel), Castor's scenario run and report, drought's run and published table.
- Left: nothing of the package.

**P6. Maps, part 1** [`src/maps/` except Nechako and PG Data; `src/pages/cciss/`] **Done, in part** (`effect-p6-maps-1`: 4 commits, 27 files, 1,390 added, 697 removed; estimated 22 hours).
- Food's records, Air Quality's monitors, BC Assessment's parcel review, and CCISS's published tiles check; CCISS's rasters followed in the consolidation (`state/raster.ts`, on the `LocalFiles` and `DataFiles` services).
- Left:
  - **Score Builder and the labs' reducer** (`ScoreBuilderSection`, `src/maps/scorebuilder/hooks/scoreBuilderReducer.ts`): blocked because the reducer imports the `@/maps/airquality` index (which reaches the monitors' web bindings) and `@/hooks/useToggleArray`; the reducer must import `airquality/types` and drop the hook before it can be portable. Done in P6b.
  - **CCISS's `useLegacyData` and its dialogs** (`LegacyAnalysisDialog`, `ShinyReportDialog`, the comparison dialogs).
  - **The project story** (`useStorySources`, the editorial contexts), left on purpose by P6; read `docs/project-map-stories.md`, **Changing the renderer**, before moving any of it.

**P7. Maps, part 2** [`src/maps/nechako/`, `src/maps/pgdata/`] **Done, in part** (`effect-p7-maps-2`: 4 commits, 32 files, 1,798 added, 744 removed; estimated 18 hours).
- PG Data mounts `PgDataState`: flood, BCER and transit reads, the water tab's 17 states, and the WARS winter range worker (a `workerConnection`). Nechako's portal session and local workbench lists are app atoms (no tool registry is above them).
- Left: **about 25 Nechako panels' reads on mount**, which need a `ToolState` on the route pages `src/pages/DevNechako.tsx` and `src/pages/DevNechakoPortal.tsx` (outside the package; done in P7b), and `usePortalWorkspace`. PG Data's reads through the shared fetch hooks stay until those hooks have an atom version, and its `pgDataReadsAtom`'s `url` and `json` can move to the `DataFiles` service (its study-area loader stays its own: `docs/state-atoms.md`, **Services**).

### Wave 2b: what wave 2 left in Score Builder and Nechako

Two agents, 10 December 2026, after the consolidation (`effect-consolidate`).

**P6b. Score Builder and the labs** [`src/maps/scorebuilder/`] **Done** (`effect-p6b-score-builder`: 4 commits, 24 files, 860 lines added, 301 removed; commits 14:04–14:28, merged 14:50 as `33951ce9`).
- The reducer imports exact modules (`airquality/types`, no hook), so it is portable. The controls, their undo history and the reads are atoms (`state/controls.ts`, `state/reads.ts`); the address's parameters start the atoms through `ToolState`'s initial values; the share link is applied once by an effect the page mounts.
- Left: nothing of the package.

**P7b. Nechako** [`src/maps/nechako/`, `src/pages/DevNechako.tsx`, `src/pages/DevNechakoPortal.tsx`] **Done** (`effect-p7b-nechako`: 4 commits, 26 files, 1,156 added, 525 removed; commits 13:41–14:08, merged 14:37 as `e5d5f1d1`).
- The routes mount a registry; the portal workspace and its guard, the snapshot reads and the portal's one status read (joined by its panels, `useJoinedRead`) are atoms.
- Left: nothing of the package.

### Wave 3: the two large tools

Two agents in parallel, 10 December 2026, merged into `t3-unification` (`c02958c8`, `ba071193`).

**P8. Road designer** [`src/pages/dev-forestry-roads/`] **Done** (`effect-p8-road-designer`: 6 commits, 60 file changes, 2,283 lines added, 1,026 removed; commits 15:19–16:32, against 6 to 8 agent-hours estimated).
- Moved, in slices: the browser preferences (a storage capability atom); the session state (the files dialog, the plan's sightlines, ICESat-2 and the regional ground); the cable support searches and the debounced edit check; the canopy reads and a guard for a cable component outside the designer; the project and its undo history as one kept-alive timeline atom (`state/workspace.ts`: each edit, drag phase, jump and checkpoint one pure transition over `undoHistory.ts`, Escape restoring the very pre-drag state); parsed commits built on the timeline's project.
- Left on purpose: the selected station, vegetation evidence and the kept DEM (**Settled exceptions**).

**P9. Visual quality** [`src/pages/dev-forestry/` except the drive camera] **Done** (`effect-p9-visual-quality`: 6 commits, 39 file changes, 1,740 added, 647 removed; commits 15:20–16:37, against 7 to 9 agent-hours estimated).
- Moved: the page's own registry and two browser stores (`engineBrowserOptions`, `userRecipeStore`); the scene and its stale rules (`state/scene.ts`); the visibility run on the analysis worker (`state/analysis.ts`); Save & export's opener and the package's choices (`state/exportPackage.ts`); the scene's save as an effect the page mounts; the background render queue and its history (`state/renders.ts`).
- Left on purpose: the site transition, the own photos and which renderer draws the road view (**Settled exceptions**).

**What wave 3 cost.** Each package's commits span a little over an hour, from its first slice to its last; with setup and verification each came in near 2 agent-hours, about a quarter of its estimate, and the e2e suites were run by a separate test agent. As in wave 2, the cost that did not shrink is verification.

### Close-out

Branch `effect-close-out`, 10 December 2026: the atoms that read the clock outside a runtime are fixed and guarded (`runtimeAtoms.test.ts`), the helpers four tools kept to themselves are shared (`numberedReads`, `useRead`, `useJoinedRead`, `undoStatusAtom`, `capabilityAtom`, `atomStore`, `afterQuiet`, `exclusiveAsks`, `withErrorText`), and these two documents record the result.

## Lessons

### What P1 taught the later packages

- **Portable or web, decided by imports.** Every module in a tool's `state/` is portable except `state/web.ts`, and the core type check holds it once the module is listed. Three things broke portability in the planner, and will elsewhere: a `new Worker(new URL(…))` in a state module (move it to `state/web.ts`, leaving a `noWorker` default), a type imported from a hook or worker module (move it to a `.ts` both import), and a helper imported from a `.tsx` (`localToday`; use the clock).
- **App-wide state reads the app registry.** A store several tools share is an atom of `web/appRegistry.ts`, read with `useAppAtomValue`. Reading one with `useAtomValue` inside a tool reads a copy in the tool's registry that never changes, and nothing reports it.
- **Moving a shared store moves Effect into every tool that reads it.** The road designer now loads Effect's shared chunk (52.8 KB gzipped) on its first visit because it reads my raster sources, saved contents and the copied look; P8 adds no further library cost, but a package that moves a store read by an unmigrated tool should say which tools start paying.
- **`LocalStore` keeps a database only as its tool opens it.** It opens the tool's database at the tool's version and creates only missing out-of-line stores. A database with key paths or indexes (the visual quality page's `toolsStorage`, Dexie databases) keeps its own opener until the place descriptor can say so; never let `LocalStore` open a database at a higher version than the tool's own code, which then fails to open it. Dexie opens IndexedDB at ten times its declared version (`version(4)` is 40), so a Dexie database is never a `LocalStore` place.
- **A function atom over a stream fails with `NoSuchElementError` in its type.** A hook that takes such atoms is generic in the error (`useOldForestRun<E>`).
- **A run whose record must survive leaving the panel is `keepAlive`, not owned.** `useOwnedRun` interrupts on unmount; the old forest calculation keeps running and writes its record when the step is left, as the promise did.
- **Left outside P1's folders.** `copiedSymbolStyle`, `copySymbolStyle` and `onCopiedSymbolStyle` in `src/lib/mapSheet/symbolStyle.ts` were removed in the consolidation. `RecordsSection.tsx`'s `localToday` is still used by its own panel.

### What wave 2 taught wave 3

- **Use the shared helpers.** Six agents built six versions of the same few things because they could not edit `src/lib/state/`. They are now one set (`docs/state-atoms.md`, **Showing a read**, **Progress from a callback**, **Read families**, **Workers**); a helper a tool still lacks goes there, not in the tool.
- **The patterns are written down** in `docs/state-atoms.md`, **Patterns from wave 2**: capability atoms, store factory atoms over a Dexie database, panels keyed by subject, components that mount their own `ToolState` (and the shadowing that brings), protocol files, mirroring the address, runs that write per item.
- **Measured rate.** About 1 to 2½ agent-hours a package of 6 to 30 estimated units. Expect a third of it to be verification.
