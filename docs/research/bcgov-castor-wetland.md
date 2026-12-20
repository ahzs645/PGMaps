# bcgov disturbanceCastor, fireCastor and wetlandmapR

Research for the Castor tool (`/dev/forestry/castor`, standalone `/forestryCastor/`) and the road
designer's drainage check. Sources were cloned read-only (`git clone --depth 1`); no R, script or
installer from them was run.

| Repo                                                                                                          | Revision  | Licence                           | Language                                                    | What it does                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [disturbanceCastor](https://github.com/bcgov/disturbanceCastor/tree/d3201b5f95477b443885eaa39ae10e1feb58f270) | `d3201b5` | Apache-2.0 (Province of BC, 2023) | R / SpaDES, SQLite SQL                                      | Per period: distance of each cell to roads and cutblocks, cumulative-disturbance counts by compartment and critical habitat (`distAnalysis`); optional stochastic disturbance (`distProcess`); `patchAnalysis` is a stub |
| [fireCastor](https://github.com/bcgov/fireCastor/tree/010df7eebdfa612f1d9d5d51f4391d84257abbf1)               | `010df7e` | Apache-2.0 (Province of BC, 2023) | R / SpaDES                                                  | Fire occurrence (lavaf3r Poisson/NB), ignition escape (logistic), spread probability per fire regime type (GLMMs) and a spread simulation, driven by ClimateBC anomalies and the Castor vegetation                       |
| [wetlandmapR](https://github.com/bcgov/wetlandmapR/tree/751c46797f7f39a4a2ff5973e383dee261122298)             | `751c467` | Apache-2.0                        | R package; needs SAGA-GIS (RSAGA), ModelMap, optional GRASS | Predicts unmapped wetlands: DEM derivatives + imagery stacked, sampled at training points, random forest per BEC area of interest, map and polygons                                                                      |

All three are Apache-2.0, so route B (port with provenance) applies. Ported files carry a
provenance header; `src/features/forestry-castor/NOTICE.md` lists both Castor revisions. SAGA
itself is GPL and was not read; the wetness index here is written from the textbook formula.

## Module diff against the existing Castor port

`docs/forestry-castor-source-audit.md` already listed disturbanceCastor as an unported dependency.
The browser port had only a static imported distance plus proximity to new clearcuts.

- **Ported: disturbanceCastor `distAnalysis`** as a report on the run's snapshots
  (`src/features/forestry-castor/disturbance.ts`, `disturbanceReport.ts`, `nearest.ts`; page
  `src/pages/forestry-castor/DisturbancePanel.tsx` in the Reports tab, worker
  `disturbance.worker.ts`). Rules, quirks and switches: `docs/forestry-castor.md`, "Disturbance
  indicators".
- **Ported: fireCastor's ignition-escape model** (`fireEscape.ts`, `fireExposure.ts`): vegetation
  classes and the escape logistic with its embedded coefficients and scaling, scored per cell from
  the indicators' road distance; mean per group and period in the same table.
- Not ported: `distProcess` (stochastic lognormal disturbance with `spread2`), fireCastor's
  occurrence, spread and size models and its simulation (need ClimateBC rasters and the spread
  GLMMs' random effects), roadCastor (so roads only come from imported `roadtype`/`roadstatus`).

### Tested against

Neither Castor repo publishes output numbers (tests are templates, the Rmds have no output).
So the references execute the upstream code's own text, pinned and hashed:

- `scripts/forestry-castor/disturbance-reference/generate.py`: the `distAnalysis` SQL extracted
  from the pinned R, run in SQLite, brute-force nearest distances, upstream's NA joins; 16 x 16
  grid, three times. `disturbance.test.ts` matches all 264 counts and 1536 distances exactly.
- `scripts/forestry-castor/fire-reference/generate.py`: the R escape expression evaluated on 117
  cases and the vegetation `CASE` SQL on 135 stands; `fireEscape.test.ts` matches logits to 1e-10
  and every class.
- `disturbanceSqlite.test.ts` runs dataCastor's `simple_castordb.sqlite` sample (Apache-2.0,
  already in the repo) with an added road row: 100 road cells, 500 cells within 250 m, cut80 =
  harvested cells; harvest raises mean escape probability on a permanent road.
- Playwright on the standalone dev page (synthetic demo, 1440 x 1000 and 390 x 844): 5 period rows,
  "99% of 96 treed ha within 500 m of a road or a cutblock up to 40 years old" in 2045, the
  escape column blank with its note (the demo has no roads), no page errors; 0.9-3.1 s from the
  click on a loaded machine. The upstream SQLite example could not be loaded in this worktree's
  dev server (its sql.js wasm failed to load because the unbuilt `document-kit` submodule broke
  Vite's dependency scan), so that path is covered by `disturbanceSqlite.test.ts` only.

Fixtures are generated, synthetic, a few KB each (no licensee data).

## wetlandmapR: method and a browser plan

Method (R): `create_dem_products` fills sinks (optionally burns streams), then SAGA computes
slope, aspect (as northness/eastness), diurnal anisotropic heat, MRVBF, TPI, plan and profile
curvature, catchment area, sinks and the SAGA wetness index (TOPOWET). `stack_rasters` adds
imagery (Sentinel-2 band 4 in the example), `grid_values_at_sp` samples the stack at training
points, `wetland_model` fits a ModelMap random forest per BEC area of interest on the wetland
class, `wetland_map` predicts and `raster_to_clean_polygon` cleans the output. The vignette's
example forest reports an out-of-bag error of ~2.2-2.8% across its `mtry` search; that is on its
own example points, not an independent accuracy. Example data (`inst/extdata`: DEM, Sentinel
band, training points, streams) has no stated data licence; the streams look like FWA (OGL-BC).

Client side:

- Feasible now, built: **TWI** = ln(SCA / tan β) on a LidarBC or CDEM grid with the shared D8
  routing (`src/lib/watershed/wetness.ts`, `wetnessIndex`), and a **scored screen along a road**
  (`screenWetness`): stations every 10 m, the wettest cell within 15 m, ranked against the same
  15 m maximum round every cell of the grid (see "Ranking fix" below), stations in the top 10%
  flagged and joined into stretches. Tests: exact TWI on a plane
  (ln((r + 1) cell / s)), exact Horn slope with edges, a contour road crossing a V valley flags one
  stretch round the thalweg and a ridge road none. Not wired into the UI yet.
- Feasible, not built: slope/aspect/curvatures/TPI (3 x 3 kernels, cheap), SAGA's modified
  wetness (iterative catchment smoothing; write from the paper, not SAGA's source), MRVBF (multi-
  scale smoothing, heavier but fine in a worker at 1-5 m over a corridor), a random forest exported
  as JSON trees (ranger/randomForest trees are small; predicting is a tree walk).
- Not feasible client-side without new data: the trained model itself (needs BC wetland training
  points and imagery per BEC unit; none is published with the repo).

Plug-in point: the drainage check (`docs/forestry-road-drainage-check.md`) screens a proposed road
in `src/lib/watershed/corridorScreen.ts` over a dense corridor grid (`terrainScreen.ts`'s
`terrainNetwork` routes the same `routeSurface`). `screenWetness` takes that grid and the road's
projected line, so it can run beside `drainageContacts` and list "possible wet ground" stretches
next to the drainage contacts, as screening evidence, not mapped wetlands.

### Ranking fix (December 2026)

The first screen ranked each station's buffered maximum against single cells. The maximum of the
~45 cells within 15 m (4 m cells) nearly always clears the single-cell 90th percentile: on the test
road (LidarBC 2024 tiles `bc_093g097_3_2_2` and `_4_1_1` averaged to 4 m, 829 x 358 cells; a
1277 m road, 129 stations) 71 stations flagged in 12 stretches, and on i.i.d. noise every station
did (expected 1 - 0.9^177 at 2 m). It now ranks like against like: `discMaxFilter`
(`src/lib/watershed/discMax.ts`) takes the same disc maximum round every cell centre (cell centres
within the buffer, the station's own test; rows of the disc grown as running maxima, about 3R
passes over the grid, equal to brute force in `discMax.test.ts`), and `bufferedReference` ranks
against it at finite cells whose whole disc lies inside the grid. A disc cut by the grid edge
has a lower maximum, so those cells are left out of the reference; a station near the edge keeps
its cut disc and errs towards not flagging; a grid with no whole disc falls back to every finite
cell. Timing (Node, this machine): 18 ms for the 4 m test grid (brute force 167 ms); 9 ms for a
256 x 256 grid at 1 m with a 15 m radius (brute force 293 ms). Results:

- Noise TWI (`wetness.test.ts`, 450 independent stations): 100% flagged before, within 5-15% now.
- Test road: 71 / 129 stations (12 stretches) before, 11 / 129 (2 stretches) now: 150-220 m
  (TWI 15.2, rank 0.969) and 1100-1120 m (14.6, 0.950). The single-cell 90th percentile was TWI
  9.10; the buffered one is 13.52. Stations 80-120 m (13.1-13.3, rank 0.87-0.89) now fall just
  short.
- Against mapped data (FWA, WFS, December 2026): no `FWA_WETLANDS_POLY` polygon lies within 956 m
  of the road or touches the grid, so the road cannot validate the flags against mapped wetlands.
  For context only, against `FWA_STREAM_NETWORKS_SP`: 3 of the 11 flagged stations are within 50
  m of a mapped stream (11 of the 71 before), 37 of the 118 unflagged (29 of 58 before); the road
  follows a first-order stream for ~400 m, which TWI need not flag. A real check needs a road
  past mapped wetlands.

## Ideas not built, ranked

1. Wire `screenWetness` into the corridor screen and road designer (one list, one map layer).
2. fireCastor spread probability per fire regime type, then the spread simulation (needs
   ClimateBC anomalies: a small table per BEC/year would do for screening).
3. roadCastor-style roads to landings, so road recovery has roads to recover in plain projects.
4. Feed disturbance indicators back as Castor constraints (upstream does via the `dist` column).
5. wetlandmapR's full derivative stack + a JSON random forest, once training data exists.
6. Patch-size analysis (upstream stub).

## Open questions

- Which critical-habitat column the real castordb uses per study area (the panel lets you pick).
- Whether the c20r strict `<` buffer quirk is intended upstream (kept by default, switchable).
- ClimateBC anomalies for escape: training means are used until a source is chosen.
- Licence of wetlandmapR's example data; whether BC wetland training points can be shared.
