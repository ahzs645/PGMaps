# Research: bcgov harvest restrictions, goshawk habitat, mature inventory

Three BC government repositories, read 20 December 2026 (shallow clones of the default branches),
checked for what PGMaps can do in the browser. Built: the harvest restriction summary in the block
planner (from `harvest-restrictions`) and the ratio-of-means estimator (from `mature_inventory`).

| Repo                                                                                | What it does                                                                                                                                                                               | Licence    | Language             | Client-side?                                    | Built                                |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- | -------------------- | ----------------------------------------------- | ------------------------------------ |
| [bcgov/harvest-restrictions](https://github.com/bcgov/harvest-restrictions)         | Generalized Forest Harvesting Restrictions: 48 land designations in rank order, 6 classes, overlaid province-wide so each hectare is in its highest-ranked class with every overlap listed | Apache-2.0 | Python + PostGIS SQL | Yes: 41 of 48 sources are DataBC WFS layers     | Yes: Review → _Harvest restrictions_ |
| [bcgov/goshawk-habitat-analysis](https://github.com/bcgov/goshawk-habitat-analysis) | Northern goshawk breeding habitat (nesting + foraging rasters at 30 m) for the Robson Valley, Prince George and Mackenzie TSAs                                                             | MIT        | Python, Oracle SQL   | Yes for a block's neighbourhood (inputs public) | No: spec below                       |
| [bcgov/mature_inventory](https://github.com/bcgov/mature_inventory)                 | Shiny dashboard comparing CMI/VRI ground plots in mature stands with the inventory's projections, by TSA (ratio of means, 95% limits, ROPE test)                                           | Apache-2.0 | R (Shiny)            | Yes: closed-form estimator                      | Yes: `ratioOfMeans.ts` (no page yet) |

## harvest-restrictions

**Method.** `sources.json` lists 48 designations (parks, ecological reserves, UWR and WHA no-harvest and
conditional zones, legal and non-legal OGMAs, VQOs, community watersheds, recreation sites, Great Bear
Rainforest orders…) in descending precedence, each with a class 1 Protected, 2 Prohibited, 3 High,
4 Medium, 5 Low Restricted, 6 No Special Restriction (8, 13, 10, 10, 6 and 1 entries). `sql/overlay.sql`
nodes all boundaries per 1:250k tile, polygonizes, joins each face to every designation over it ordered
by (rank, primary key, name), and takes the first as the face's type and class; the `all_*` columns keep
the whole list. The published totals (`harvest_restrictions_land`) count only land faces with a designation.

**Port** (`src/lib/forestry/harvestRestrictions/`, provenance headers, `NOTICE-HARVEST-RESTRICTIONS.md`):

- `sources.ts`: the 48 entries as a text table, word for word, plus each DataBC layer's geometry column and an id
  column where `sources.json` leaves the key to `bcdata` (both from DescribeFeatureType).
- `overlay.ts`: the same arrangement restricted to a footprint, by successive splits in BC Albers over JSTS (the
  `albersOverlay.ts` primitives); pieces merged by list; `summarize` gives by class (all six, so they add to the
  footprint), by deciding type, overlaps by type list, and each designation's gross and deciding hectares.
- `read.ts`: each of the 41 WFS sources read by POST with `(<source query>) AND INTERSECTS(<footprint rings>)`
  through `wfsReads.ts` (parts together, part by part on failure), 8 at a time, cap 2,000 records a source;
  a failed or truncated source is _Not read_, never none.
- UI: block planner, Review step, section _Harvest restrictions_ (`review/HarvestRestrictions.tsx`, atom
  `state/harvestRestrictions.ts`, three lines in `steps/ReviewStep.tsx`). Read on the reviewer's click, kept for
  the session (not in the plan file), shown only while the footprint is unchanged; a strategic screen, never a
  legal determination (as _On this ground_).

**Not read in the browser (7 entries).** CRD and GVRD water supply areas, migratory bird sanctuaries and
national wildlife areas (ECCC's CPCAD), GBR fisheries watersheds and class 2 grizzly habitat (a 2016 GBR
schedules file), and the land base (BC terrestrial boundary) are files in the province's private bucket. The
UI names them as not read. The footprint stands in for the land base.

**Tested.**

- Unit tests (fixtures in metres, exact areas): ranking, overlaps kept, sums equal the footprint, input order, holes,
  same-source ordering, file sources, failed and truncated sources, the CQL sent (`overlay.test.ts`, `read.test.ts`,
  `sources.test.ts`: 18 tests).
- Against the province's published layer (`forest_harvesting_restrictions.gdb.zip`, released 24 September 2026,
  licence "Access Only", read locally, not committed): four BC Albers boxes of 2,500–3,000 ha (Prince George,
  West Kelowna, north of Mackenzie, Robson Valley), each clipped from the release with gdal3.js and read live from
  DataBC by the port. **Every class 1–5 within 0.01 ha of the release; by deciding type within 0.008 ha.**
  `published.test.ts` repeats it when `HR_PUBLISHED_ZIP` points at the zip (passed 20 December 2026).
- Browser (Playwright, Chromium headless, dev server; script and screenshots kept outside the repo):
  `/dev/forestry/block-planning?interface=guided` → Open the example → Review → _Harvest restrictions_ → Read.
  Stubbed DataBC (a made-up conditional-harvest UWR and non-legal OGMA over Block 1): 41 requests, classes
  2 = 12.59, 4 = 13.14, 6 = 7.12 ha of the 32.85 ha footprint, overlap 5.48 ha, UWR gross 18.62 = 13.14 + 5.48;
  no page errors. Live DataBC: 41 requests in 22 s, every source read, all 32.85 ha class 6; the published
  release also has nothing within ~1 km of the sample block (clip of the FGDB, 0 features).

**Finding for the province.** DataBC's recreation layer (`FTEN_RECREATION_POLY_SVW`) now spells
`PROJECT_TYPE` in sentence case (`Recreation site` 2,480 records, `Recreation reserve` 1,994, `Interpretive
forest` 32; no `Recreation Site`), so `sources.json`'s `for_rec_site` query matches nothing today: the next
release would drop every Forest Recreation Site (class 4). In the West Kelowna box this was 16.35 ha that the
release has as class 4. The port asks for both spellings (`AMENDED_QUERIES`, stated in the UI); with it the box
matches. Worth an issue upstream.

**Other notes.** The release workbook (Sept 2026) says rank 26 (Creston Valley WMA) is now inside rank 25;
`sources.json` still lists it separately (no area effect: both class 3). A read of the 41 layers for a 2,500–3,000 ha
box took ~18 s from Node with 4 requests at a time (measured here, through the agent proxy; the page uses 8).
DataBC sends CORS headers to the PGMaps origin (`docs/nechako-portal-assessment.md`); this sandbox's proxy
strips them, so curl cannot show them here.

## goshawk-habitat-analysis

**Model** (README and `src/goshawk_habitat/sql`, `rast/raster.py`, `config.toml`; MIT, so the code may be read):

1. Nesting raster (30 m, binary): VRI rank 1 with `PROJ_AGE_1 > 100`, `PROJ_HEIGHT_1 > 19.5`, `CROWN_CLOSURE > 26`,
   `SITE_INDEX < 10` (as coded; the README says "exclude site index < 10", the opposite: an open question), not
   ESSF mmp/wcp; minus consolidated cutblocks and historical fires after 1946 and all current fires.
2. Foraging raster (ternary): forest > 40 years = functional (2), ≥ 80 = high quality (1), < 40 = 0; minus
   cutblocks and fires after 1986.
3. Not yet in code (README only): nesting patches ≥ 200 ha; a 2.764 km radius (~2,400 ha) focal share of
   high-quality foraging ≥ 55%; breeding habitat = patch ∩ focal area.

**Inputs are public:** VRI (`VEG_COMP_LYR_R1_POLY`), consolidated cutblocks, historical and current fire
perimeters, TSA boundaries, all on DataBC WFS. The CE human disturbance layer the README lists is internal and
not used by the code.

**Fit and what to build.** Block planning already reads VRI, cutblocks and fires for old forest
(`oldForest/`, `baselineImport.ts`). A client-side check for a proposed block: read VRI and disturbance within
~3 km (the focal radius plus margin), rasterize to 30 m in a worker, label nesting patches (8-connected), compute
the focal foraging share at each nesting cell, then repeat with the block removed (age 0): report nesting patch
hectares lost, patches falling under 200 ha, and breeding-habitat cells lost. Estimated effort: 1–2 days with
tests. The repo publishes no output numbers to test against (two `Nesting_Model*.geojson` files of 6.8 MB are
step-1 polygons for TSA block 363, usable as a check of step 1).

## mature_inventory

**Method** (`shiny_app/serverscripts/react.R`, `stat.R`, `global.R`; Apache-2.0): per TSA and sampling design
(GRID, PHASE2), ROM = ground mean / inventory mean; var = Σ(y − ROM·x)² / (n(n−1)x̄²);
limits = ROM ± t(0.975, n−1)·√var (classical ratio estimator, SRS, no FPC); shown only for n ≥ 8; ROPE test Y/N/I.
Fraser TSA's PHASE2 uses a stratified bootstrap (`svyratio`, 1,000 replicates), not ported.

**Port:** `src/lib/forestry/timberVolume/ratioOfMeans.ts` with `studentT.ts` (exact t quantile; the existing
`t95` is a table plus an approximation), `NOTICE-MATURE-INVENTORY.md`. Tests (`ratioOfMeans.test.ts`, 5): t
quantiles equal to R/SciPy to 1e-7; a hand-worked sample; the source's NA rules; the ROPE; and the Prince George
TSA's 178 plots (fixture, 3.8 KB, from the repo's `shiny_app/data`) reproduce an independent Python/SciPy run of
the same formulas to 1e-5: **GRID n = 98, ROM 1.037 (0.848–1.226); PHASE2 n = 80, ROM 1.280 (1.073–1.487)** for
live net merchantable volume. No table is published in the repo (the Shiny app computes it live at
bcgov-env.shinyapps.io/mature_techrep, which cannot be read without a browser session), so this is a check
against a second implementation, not a published table.

**Source discrepancy:** the ROPE is coded as 0.9–1.1 (`global.R`) but described as 0.95–1.05 in the app's text
(`stat.R`). The port follows the code and takes the limits as a parameter.

**Plot data:** the compiled pairs are in the repo (`sample_data.rds`, `lead_vol.rds`, 3,294 plots, with
coordinates); the raw ground samples are on the BC Data Catalogue (Ground Sample Data Download, OGL-BC).

**Fit:** the timber volume tool (`/dev/forestry/timber-volume`): "in this TSA, mature ground plots measured
ROM × the VRI's projected volume (95% limits …)" beside the VRI estimate, never applied as a correction without
the user's choice (`docs/agent-rules/forestry-volume.md`). Needs a per-TSA table built once from the rds files
by a script (a few KB) under the data rules.

## Not built, ranked

1. Persist the harvest restriction read in the plan (like `Plan.groundReads`) and add it to Save & export and the
   printed summary; a study-area / landscape-unit run (the reader takes any footprint; a large unit should run in a
   worker).
2. Goshawk block-vs-habitat fragmentation check (spec above).
3. Per-TSA ROM table in the timber volume tool.
4. The CPCAD sources (migratory bird sanctuaries, national wildlife areas) from ECCC's services, if they send CORS.

## Open questions for the owner

- Keep the `for_rec_site` amendment, or follow `sources.json` word for word and report the gap upstream only?
- Should the harvest restriction summary be stored with the plan and offered to the legal review as evidence?
- Goshawk: confirm the site index rule (`< 10` in code vs "exclude < 10" in the README) with the authors.
