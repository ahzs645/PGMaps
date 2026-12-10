# Moving the rest to state atoms

What is left to move to Effect atoms after the block planner's pilot, split into packages that agents can take in parallel, each owning folders no other package edits. `docs/state-atoms.md` is how; this file is what and in which order. Inventory taken 10 December 2026 on `effect-atoms-pilot`.

## What the pilot cost

The pilot moved four kinds of state in the block planner: the page's plan and the map's schedule and year (a `useState` cluster), the patch run (a worker started by an effect), the tenure read (a network read started by a click) and the DataBC reads (a worker reporting progress). Three slices, 20 files changed or added, about 790 lines added and 205 removed, about half of it tests. The shared runtime (`src/lib/state/`, 8 files, 359 lines with its tests) is done once and is not counted again.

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

- shared: `components/raster-data/myRasterSources.ts`, `components/ui/symbol-style-fields.tsx`, `components/ui/use-saved-contents.ts`
- road designer: `cableLayout/editStore.ts`, `cableLayout/useCableLayout.ts`, `canopy/icesat2Store.ts`, `canopy/useCanopyHeight.ts`, `costPlaces/useCostPreferences.ts`, `filesDialogStore.tsx`, `planSightlines.ts`, `roadStation.tsx` with `stationStore.ts`, `useRoadColouring.ts`, `vegetationEvidenceStore.ts`
- visual quality: `engineBrowserOptions.ts`, `viaReport/userRecipeStore.ts`
- LiDAR: `imports/session.ts`, `useTreeInspection.ts`
- legal review: `useCaseColours.ts`
- maps: `foodmap/components/RestaurantMap.tsx`, `project-story/useStorySources.ts`

State-carrying contexts (configuration contexts such as the interface kit stay):

- shared: `branding/PreparerProfile.tsx`, `components/ui/section-open-reporter.ts`
- road designer: `roadStation.tsx`, `Charts.tsx`, `RateAdoption.tsx`, `scheduleToolbar.tsx`
- visual quality: `PlanMapLegend.tsx`, `stepShown.ts`
- LiDAR: `lidarFrame.ts`
- maps: `project-story/editorial/EditorialStory.tsx`, `editorialBasemap.ts`, `project-workspace/ProjectPortalVectorLayer.tsx`

## Packages

Folders in brackets are what the package owns; nobody else edits them while it runs. Every package ends with the checks in `docs/state-atoms.md`, **Migrating a tool**, and commits per slice.

### Wave 1: shared code (one agent, before everything else)

**P1. Shared stores and services** [`src/lib/state/`, `src/components/raster-data/myRasterSources.ts`, `src/components/ui/use-saved-contents.ts`, `src/components/ui/symbol-style-fields.tsx`, `src/branding/PreparerProfile.tsx`, `src/components/ui/section-open-reporter.ts`]
- Add the services the next waves need (an IndexedDB store, the GeoTIFF opener through `openGeoTiffModule`, the clock) and the long-lived shared worker pattern (`docs/state-atoms.md`, **Workers**), proved on the planner's `oldForestClient.ts` (P2 takes it if P1 runs late).
- Move the three shared stores and two contexts, keeping their `localStorage` keys; each still works in an unmigrated tool through a thin `useSyncExternalStore` adapter over a module registry until every reader has moved.
- 5 units plus the services: **about 6 agent-hours**. Risk: low, but every later package builds on it.

### Wave 2: tools, in parallel (one agent each)

**P2. Finish the block planner** [`src/pages/block-planning/`]
- The old forest client (`oldForestClient.ts`, used by `useOldForestMap`, `OldForestSection`, `MackenzieOldForestSection`), the Board check, the riparian worker and the click reads in `RecordsSection`, `CrossingReads`, `CrossingEvidence`, `FspPanel`, `GrazingEvidence` and `GroundInstruments`.
- About 10 units: **about 8 agent-hours**. Risk: medium (the old forest worker is shared by the map and two panels and must keep drawing only while the layer is on).

**P3. Legal review and the rules workbench** [`src/pages/legal-review/`, `src/pages/legal-workbench/`, `src/components/legal/`]
- `useCaseColours`, the case file state and the ground read on click (`caseGroundKey`), whose offers stay **Use**-only.
- About 6 units: **about 5 agent-hours**. Risk: low. `CaseReview` is shared with the planner and the visual quality page, so it takes props and holds no atoms.

**P4. LiDAR** [`src/pages/dev-lidar/`]
- `useLidarWorkspace` (37 states), `imports/session.ts`, `useTreeInspection`, `lidarFrame.ts`, and the 18 files that read on an effect, the tile canopy folder run included.
- About 25 units: **about 18 agent-hours**, in two slices (workspace, then the reads). Risk: medium. The style-switch rule (`onStyleReady`, `styleRevision`) must keep its effects keyed to the revision, and the chunked LAZ decode stays in its workers.

**P5. Small forestry tools** [`src/pages/dev-forestry-volume/`, `src/components/forestry-volume/`, `src/pages/dev-avast/`, `src/pages/forestry-castor/`, `src/pages/forest-drought/`]
- `useAreaVolume`, the AVAST run (gdal3.js stays behind `gdal.ts`'s queue), Castor and drought.
- About 12 units: **about 9 agent-hours**. Risk: low.

**P6. Maps, part 1** [`src/maps/` except Nechako and PG Data; `src/pages/cciss/`]
- Score Builder and the labs (`ScoreBuilderSection`'s reducer), Air Quality, BC Assessment, Food (`RestaurantMap`'s store), the project story (`useStorySources`, the editorial contexts) and CCISS.
- About 30 units: **about 22 agent-hours**, one slice a map. Risk: medium. URL state (`useMapViewUrlState`, `useMapTableState`) keeps building on `window.location.search`; a map's layer loading keeps `docs/map-layer-loading.md`'s rules.

**P7. Maps, part 2** [`src/maps/nechako/`, `src/maps/pgdata/`]
- Nechako (469 states) and PG Data. Most are component-local; expect about 25 shared units.
- **About 18 agent-hours**. Risk: low to medium.

### Wave 3: the two large tools (one agent each, after wave 1; risky)

**P8. Road designer** [`src/pages/dev-forestry-roads/`, `src/pages/help/`, `standalone/forestry-road-design/`]
- The eleven stores, four contexts and `useRoadWorkspace` (undo history, `editGesture`, `commitValidated`), the cable layout edit store, the canopy and ICESat-2 session stores, the cost preferences, the files dialog.
- About 40 units: **about 30 agent-hours**, slices: stores that hold browser preferences; session stores; the cable layout; the workspace and undo; last, the station.
- **Risks.** The station store (`stationStore.ts`, `roadStation.tsx`) is per-frame: move it only with `scripts/road-design/measure-station-scrub.mjs` run before and after and the figures held (about 107 components and no long frames a step); keep `memoWithLatestHandlers` and the sidebar's identity checks. Undo must stay one step a gesture, with Escape restoring the project with no step. The standalone build and `road-design:check-boundary` gain `effect`; run `npm run road-design:export` once to see the exported package list. Tourkit's `roadTourActions` reads the workspace: keep its snapshot paths.

**P9. Visual quality** [`src/pages/dev-forestry/` except `driveController.ts`, `driveMath.ts`, `DriveCamera.tsx`; `src/lib/forestry/`]
- `DevForestryVisuals` (119 states), `useVisualsExport`, `useAssessmentTools`, `useFieldPhoto` (36) and its queue, `useSceneRoads`, `useSceneWater`, the site checkpoint, `engineBrowserOptions`, `userRecipeStore`, `stepShown`, the legend context.
- About 45 units: **about 35 agent-hours**, slices: the scene and its stale rules; the run (`runAnalysisJob` in its worker); Save & export; own photos; engines last.
- **Risks.** `transitionSite`'s generation guard must be replaced by interruption without losing any of its cancellations (capture, renders, preview, run) or the checkpoint's `checkpointMayReplace`. The drive pose stays in `drivePoseRef` and the frame loops are not touched. Which edits stale the run is a large `withEquality` (`sceneFingerprint` already is the rule: compare by it). The own-photo queue's speed rules (workers, lanes, cache) stay as they are; only its state moves. `useVisualsExport` must still return before building anything while closed.

## Order and estimate

1. Wave 1 (P1): one agent, about 6 hours. Nothing else starts until its services and the shared-worker pattern are merged.
2. Wave 2 (P2–P7): six agents in parallel, about 80 agent-hours in all; the longest (P6) sets the wall time at about a day.
3. Wave 3 (P8, P9): two agents in parallel, about 65 agent-hours; each should be reviewed slice by slice, and each needs its e2e suites run by hand (`forestry-road-*.spec.ts`, `forestry-visual-quality.spec.ts`).

In all about **150 agent-hours** for the rest of the application, against the pilot's measured rate. The shell stores are not counted.
