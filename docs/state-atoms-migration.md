# Moving the rest to state atoms

What is left to move to Effect atoms after the block planner's pilot, split into packages that agents can take in parallel, each owning folders no other package edits. `docs/state-atoms.md` is how; this file is what and in which order. Inventory taken 10 December 2026 on `effect-atoms-pilot`.

## What the pilot cost

The pilot moved four kinds of state in the block planner: the page's plan and the map's schedule and year (a `useState` cluster), the patch run (a worker started by an effect), the tenure read (a network read started by a click) and the DataBC reads (a worker reporting progress). Three slices, 20 files changed or added, about 790 lines added and 205 removed, about half of it tests. The shared runtime (`src/lib/state/`, 8 files, 359 lines with its tests) is done once and is not counted again.

**P1, as measured** (branch `effect-p1-shared`, two slices): 36 files changed, about 1,420 lines added and 400 removed, 516 of them tests, in about 1½ hours of agent time from the branch to the report, against the 6 estimated. It came in under because two of its five units (the contexts) needed no change once assessed, the three stores were small, and the old forest client, priced as a risky unit, fitted the connection pattern with no change to its worker beyond moving its message types. The verification (type check, core check, lint, 54 unit files, boundary, build, the 11 e2e tests) was about a third of it. Expect wave 2's packages to come in under their estimates only where their units are as small; the per-unit rate below still stands for a page's own state.

Per unit, as measured: **a unit of state (one store, one context, one page cluster or one asynchronous read) took about 30–45 minutes of agent time** including its tests, the type check and the lint; a unit whose test had to learn a fake worker took the upper end. Packages below are estimated at 40 minutes a unit plus an hour each for the tool's `ToolState`, its e2e run and its bundle check.

## What stays out

- **The shell's stores** stay `useSyncExternalStore` until the owner decides otherwise: `lib/interfaceTheme.ts`, `components/ui/color-vision-preview.tsx`, `components/ui/pane-resize.ts`, `components/ui/movable-content.tsx`, `components/ui/map-coordinate-format.ts`, `branding/useBranding.ts`. Each is read by the shell or by every map, so moving one adds about 54 KB gzipped to every page. **Decision for the owner.**
- **The toolkit** (`packages/geo-toolkit`) takes no Effect (`docs/state-atoms.md`, **The toolkit stays free of Effect**).
- **Component-local UI state**: most of the 3,400 `useState` calls counted below are a component's own fold, hover or draft and stay as they are. A package moves only state that is shared, outlives its component or starts asynchronous work.

## Inventory

`useState`/`useReducer` calls by folder (a ceiling on the work, not the work):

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

## Packages

Folders in brackets are what the package owns; nobody else edits them while it runs. Every package ends with the checks in `docs/state-atoms.md`, **Migrating a tool**, and commits per slice.

### Wave 1: shared code (one agent, before everything else)

**P1. Shared stores and services** [`src/lib/state/`, `src/components/raster-data/myRasterSources.ts`, `src/components/ui/use-saved-contents.ts`, `src/components/ui/symbol-style-fields.tsx`, `src/branding/PreparerProfile.tsx`, `src/components/ui/section-open-reporter.ts`] **Done** (`effect-p1-shared`).
- `src/lib/state/` is split into portable modules (listed in the core type check) and web bindings (`web/`): `docs/state-atoms.md`, **Portable atoms and their bindings**. The planner's state follows the rule: its worker factories moved to `state/web.ts`, `AnalysisState` into `state/analysis.ts`, the old forest worker's message types into `oldForest/protocol.ts`, and `tenure.ts` stamps its day from the clock.
- Services: `GeoTiff` (`openGeoTiffModule`), `LocalStore` (IndexedDB at the tool's own database and version; refuses a database `STORE_CATALOGUE` does not list), Effect's `Clock` (`localDay`, `isoNow`); `testRegistry` takes `geoTiff`, `store` and `now`. A registry with no services refuses each read by name.
- The shared worker: `workerConnection`, proved on the planner's old forest client (`state/oldForest.ts`; `oldForestClient.ts` is gone), taken from P2.
- The three stores are atoms of the web app's registry (`web/appRegistry.ts`) with their keys, formats and old APIs kept; the two contexts stay contexts.

### Wave 2: tools, in parallel (one agent each): done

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
  - **Score Builder and the labs' reducer** (`ScoreBuilderSection`, `src/maps/scorebuilder/hooks/scoreBuilderReducer.ts`): blocked because the reducer imports the `@/maps/airquality` index (which reaches the monitors' web bindings) and `@/hooks/useToggleArray`; the reducer must import `airquality/types` and drop the hook before it can be portable. Another agent has it now.
  - **CCISS's `useLegacyData` and its dialogs** (`LegacyAnalysisDialog`, `ShinyReportDialog`, the comparison dialogs).
  - **The project story** (`useStorySources`, the editorial contexts), left on purpose by P6; read `docs/project-map-stories.md`, **Changing the renderer**, before moving any of it.

**P7. Maps, part 2** [`src/maps/nechako/`, `src/maps/pgdata/`] **Done, in part** (`effect-p7-maps-2`: 4 commits, 32 files, 1,798 added, 744 removed; estimated 18 hours).
- PG Data mounts `PgDataState`: flood, BCER and transit reads, the water tab's 17 states, and the WARS winter range worker (a `workerConnection`). Nechako's portal session and local workbench lists are app atoms (no tool registry is above them).
- Left: **about 25 Nechako panels' reads on mount**, which need a `ToolState` on the route pages `src/pages/DevNechako.tsx` and `src/pages/DevNechakoPortal.tsx` (outside the package; another agent has them now), and `usePortalWorkspace`. PG Data's reads through the shared fetch hooks stay until those hooks have an atom version, and its `pgDataReadsAtom`'s `url` and `json` can move to the `DataFiles` service (its study-area loader stays its own: `docs/state-atoms.md`, **Services**).

### Wave 3: the two large tools (one agent each, after wave 1; risky)

**P8. Road designer** [`src/pages/dev-forestry-roads/`, `src/pages/help/`, `standalone/forestry-road-design/`]
- The eleven stores, four contexts and `useRoadWorkspace` (undo history, `editGesture`, `commitValidated`), the cable layout edit store, the canopy and ICESat-2 session stores, the cost preferences, the files dialog.
- About 43 units with the three below: **about 6 to 8 agent-hours** at wave 2's measured rate (wave 2 took about an eighth of its estimate), of which about 2 hours are the station scrub measured before and after and the road e2e suites run by hand. The first estimate was 30. Slices: stores that hold browser preferences; session stores; the cable layout; the workspace and undo; last, the station.
- Arrived from `origin/main` after the inventory, and part of P8: `ownDemStore.ts` (the person's own large GeoTIFFs kept as `Blob`s in IndexedDB), `useRegionalGround.ts` (the regional DEM read round the roads) and `terrainData/useTerrainDataSource.ts`. **A kept DEM is a `Blob` read only through `readKeptOwnDem`**: an atom never holds the file's bytes or a second copy, and a desktop build changes only that function. Its database stays on its own opener (it keeps `Blob`s, which a phone's store would not), given to the atoms as a capability atom in `state/web.ts`; a window of it is read through `LocalFiles.bytes` with a range or the reader `ownDem.ts` already uses.
- **Risks.** The station store (`stationStore.ts`, `roadStation.tsx`) is per-frame: move it only with `scripts/road-design/measure-station-scrub.mjs` run before and after and the figures held (about 107 components and no long frames a step); keep `memoWithLatestHandlers` and the sidebar's identity checks. Undo must stay one step a gesture, with Escape restoring the project with no step. The standalone build and `road-design:check-boundary` gain `effect`; run `npm run road-design:export` once to see the exported package list. Tourkit's `roadTourActions` reads the workspace: keep its snapshot paths.

**P9. Visual quality** [`src/pages/dev-forestry/` except `driveController.ts`, `driveMath.ts`, `DriveCamera.tsx`; `src/lib/forestry/`]
- `DevForestryVisuals` (119 states), `useVisualsExport`, `useAssessmentTools`, `useFieldPhoto` (36) and its queue, `useSceneRoads`, `useSceneWater`, the site checkpoint, `engineBrowserOptions`, `userRecipeStore`, `stepShown`, the legend context.
- About 45 units: **about 7 to 9 agent-hours** at wave 2's measured rate, of which about 2 hours are `forestry-visual-quality.spec.ts` run by hand and the own-photo window checked frame by frame on a real GPU. The first estimate was 35. Slices: the scene and its stale rules; the run (`runAnalysisJob` in its worker); Save & export; own photos; engines last.
- **Risks.** `transitionSite`'s generation guard must be replaced by interruption without losing any of its cancellations (capture, renders, preview, run) or the checkpoint's `checkpointMayReplace`. The drive pose stays in `drivePoseRef` and the frame loops are not touched. Which edits stale the run is a large `withEquality` (`sceneFingerprint` already is the rule: compare by it). The own-photo queue's speed rules (workers, lanes, cache) stay as they are; only its state moves. `useVisualsExport` must still return before building anything while closed.

## Order and estimate

1. Wave 1 (P1): done, about 1½ hours against 6 estimated.
2. Wave 2 (P2–P7): done, six agents in parallel, about 10 agent-hours against 78 estimated; then one agent consolidated the shared runtime.
3. Wave 3 (P8, P9): two agents in parallel, **about 13 to 17 agent-hours** in all at the measured rate (65 first estimated). Each should still be reviewed slice by slice, and each needs its e2e suites run by hand (`forestry-road-*.spec.ts`, `forestry-visual-quality.spec.ts`): the rate was measured on tools whose risks were small, and these two hold the per-frame station, undo gestures and `transitionSite`, where a slip shows only in a browser.
4. What wave 2 left (above): Score Builder and the labs, Nechako's panels (both in hand now), CCISS's legacy data and dialogs, LiDAR's remaining reads and workspace, about 3 to 5 agent-hours.

Why it came in so far under: the estimates priced each unit at 40 minutes plus an hour a tool, but most units were one read or one cluster that the contract's examples already showed, and tests that kept their assertions needed only their capabilities changed. The cost that did not shrink is verification (the type check, the core check, the e2e runs), about a third of each package.

## What P1 taught the later packages

- **Portable or web, decided by imports.** Every module in a tool's `state/` is portable except `state/web.ts`, and the core type check holds it once the module is listed. Three things broke portability in the planner, and will elsewhere: a `new Worker(new URL(…))` in a state module (move it to `state/web.ts`, leaving a `noWorker` default), a type imported from a hook or worker module (move it to a `.ts` both import), and a helper imported from a `.tsx` (`localToday`; use the clock).
- **App-wide state reads the app registry.** A store several tools share is an atom of `web/appRegistry.ts`, read with `useAppAtomValue`. Reading one with `useAtomValue` inside a tool reads a copy in the tool's registry that never changes, and nothing reports it.
- **Moving a shared store moves Effect into every tool that reads it.** The road designer now loads Effect's shared chunk (52.8 KB gzipped) on its first visit because it reads my raster sources, saved contents and the copied look; P8 adds no further library cost, but a package that moves a store read by an unmigrated tool should say which tools start paying.
- **`LocalStore` keeps a database only as its tool opens it.** It opens the tool's database at the tool's version and creates only missing out-of-line stores. A database with key paths or indexes (the visual quality page's `toolsStorage`, Dexie databases) keeps its own opener until the place descriptor can say so; never let `LocalStore` open a database at a higher version than the tool's own code, which then fails to open it. Dexie opens IndexedDB at ten times its declared version (`version(4)` is 40), so a Dexie database is never a `LocalStore` place.
- **A function atom over a stream fails with `NoSuchElementError` in its type.** A hook that takes such atoms is generic in the error (`useOldForestRun<E>`).
- **A run whose record must survive leaving the panel is `keepAlive`, not owned.** `useOwnedRun` interrupts on unmount; the old forest calculation keeps running and writes its record when the step is left, as the promise did.
- **Left outside P1's folders.** `copiedSymbolStyle`, `copySymbolStyle` and `onCopiedSymbolStyle` in `src/lib/mapSheet/symbolStyle.ts` were removed in the consolidation. `RecordsSection.tsx`'s `localToday` is still used by its own panel.

## What wave 2 taught wave 3

- **Use the shared helpers.** Six agents built six versions of the same few things because they could not edit `src/lib/state/`. They are now one set (`docs/state-atoms.md`, **Showing a read**, **Progress from a callback**, **Read families**, **Workers**); a helper a tool still lacks goes there, not in the tool.
- **The patterns are written down** in `docs/state-atoms.md`, **Patterns from wave 2**: capability atoms, store factory atoms over a Dexie database, panels keyed by subject, components that mount their own `ToolState` (and the shadowing that brings), protocol files, mirroring the address, runs that write per item.
- **Measured rate.** About 1 to 2½ agent-hours a package of 6 to 30 estimated units. Expect a third of it to be verification.
