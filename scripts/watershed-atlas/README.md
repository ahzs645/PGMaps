# Reproducing the BC watershed atlas in PGMaps

**Start with terrain drainage, reviewed crossing edits and fish inventory overlays.** The Graham Lake case tests PGMaps on the same vintage of public terrain as the consultant. The two New Graph examples provide frozen inputs, stable identifiers and expected results. They make good first acceptance tests for DDC Access.

The offline suite and the road designer share calculation code. The [implementation inventory and Graham Lake road trial](../../docs/watershed-analysis.md) distinguish the earlier checkout from newer main. Grid limits, CI and published data are unchanged. Its results support comparison and planning. Use field measurements and the responsible professional's hydraulic model for design or regulatory decisions.

## What was checked

The December 2026 reference list has 94 records. All 79 archived originals matched the supplied SHA-256 hashes and 9,367-page total. The audit checked the 1,238 listed PDF pages for source identity, range, content references, archive offsets and uniqueness. It checked the other two entries against the published web examples. A multi-panel page counts once. The audit did not independently classify every page or look for omitted maps.

Eight of the twelve additional PDF links yielded another 402 pages, outside the map counts. BULK, FUL, C01 and I07 were unavailable in this run. The third web reference, SKE, remains a link. The archive list covers more reports than the map catalogue.

Of 1,240 entries, 187 had usable four-corner GEO metadata. Removing duplicate frames on the same page left 332 frames, including insets. Five frames outside a coarse BC bounding box are listed separately. These are sheet footprints at the precision of the embedded geographic coordinates. A feature in an inset can be far from the study area. For pages without this metadata, align surveyed grid ticks or control points and record the residual before tracing any layers.

**173 numerical checks** compared printed values to calculations. 166 agreed within the listed tolerances. Seven Parsnip comparisons require field records. These checks share inputs within reports. They measure whether selected steps can be repeated, without establishing field accuracy. The spatial comparisons, sample-data checks and synthetic experiment are separate.

## Find the evidence

- Open `watershed-review.pdf` for nine illustrated cases. Each footer links to the original. On page 7 the six sheet labels open the corresponding flood maps.
- Search `maps.csv` by map ID, type, consultant or location. The last two columns give frame counts and the exact scope of the benchmark for each entry. The inventory-only rows still need map-specific work. Use `sources.csv` for original URLs, method links, hash status and the additional reports. Page numbers count from the PDF cover.
- For the numerical audit, filter `calculations.csv` by `status` or source. Delta means calculated minus printed. `cowichan.csv` shows both readings of the equation, `parsnip.csv` links the field and pipe measurements to pages and `kettle-index.csv` compares sheet edges.
- Load the GeoJSONs in QGIS. Coordinates are longitude, latitude. Filter `layer` for individual themes. `sheet-frames.geojson` uses `map_id` and `frame`. `graham.tif` holds the full-resolution masks in EPSG:3157 with 255 for missing terrain. The four bands are catchment, lake, approximate printed outline and trial streams. Use the raster and `graham-sensitivity.csv` for areas. The display vectors were simplified by 1 m.
- `inventory.json`, `results.json` and `examples.json` hold the totals, including GitHub revisions. `experiment.json` uses synthetic grid indices only.

## All 15 map types

The first five rows cover 267 entries. Counts in the third column refer to **pages with at least one usable frame**. Each row describes a feasible method or a limit on what can be reconstructed. The case notes below identify the steps actually tested.

| Map type | Entries | With frames | Reproduction method and evidence still needed |
| --- | ---: | ---: | --- |
| Catchments and divides | 73 | 9 | Fill terrain depressions, trace D8 upstream from a reviewed outlet and flag truncated basins. Compare GRA areas and overlap against an independent watershed polygon if available. |
| Streams and reaches | 70 | 2 | Apply a documented contributing-area threshold, trace channels and split at junctions. Preserve separately surveyed lake centrelines, missing terrain and manual HU edits. Check connectivity and channel offsets. |
| Crossings and passage | 39 | 5 | Intersect a study boundary with PSCIS records. Keep candidate road intersections separate from assessed passage. Check GQ IDs and N13 field measurements. |
| Fish and aquatic habitat | 51 | 1 | Join observations to stream IDs, segment at barriers, apply species and access rules, then sum length once per classified piece. FRESH provides a saved result for testing. |
| Riparian areas and restoration | 34 | 3 | Intersect reach-specific buffers with cover polygons and rank the attributes. RN supplies printable shapes and rank totals. Original inputs and weights are needed to re-score each polygon. |
| Forests and land use | 91 | 6 | Join stand ages, projected heights and disturbances by year. Apply study-specific hydrologic recovery and area-weight by basin. E03 verifies summary arithmetic. |
| Terrain and LiDAR coverage | 64 | 4 | Track input tiles, acquisition years, vertical datum, resolution and gaps. Compare interpolated heights with independent checkpoints. C06 p. 29 reports 0.074 m RMSE. The raw checkpoints are needed to reproduce it. |
| Channel change and geology | 89 | 20 | Align dated surveys before differencing DEMs. N08 p. 10 reports vertical limits of −0.40 and +0.20 m and separate surface-normal M3C2 limits of −0.30 and +0.10 m. Retain both surveys and their uncertainties. |
| Water and hydrology | 93 | 1 | Use dated gauge records, area transfer and local rating curves. HU and C06 test printed steps. Daily flows, climate series and withdrawals are needed to reconstruct GRA water balance. |
| Field sites and monitoring | 102 | 12 | Preserve datum, site ID, time, source and instrument accuracy. N13 locates 17 sites. I04 checks paired marker placement. |
| Drainage and engineering | 96 | 7 | Separate surface routing from pipe capacity and hydraulic controls. Obtain invert levels, dimensions, roughness, inflows and tailwater. Test connectivity and compare water levels to observed events. |
| Flood extent and depth | 198 | 42 | Import the event-specific water surface and bare-earth DEM in the same vertical datum. Compute connected inundation and depth. I01 adds 0.6 m freeboard to the design water level for construction levels. Do not add it to simulated depths. |
| Hazards and risk | 181 | 68 | I13 checks a burn-severity index. For I04 pp. 60–62 use velocity² × fluid density × depth × annual probability for its impact metric. Obtain event grids and interpreted zones. Risk also depends on exposure and vulnerability. |
| Location and context | 55 | 3 | Build linked regional and study-area views from dated boundaries, labels and imagery. Check inset extent, projection and alignment. Basemap rights vary. |
| Map indexes and grids | 4 | 4 | Extract named main frames separately from insets, link each to its physical page and compare the arrangement with the original index. I01 tests all six sheets. |

## Reproductions and comparisons

### Graham Lake, Denman Island

[Ecofish memo, GRA pp. 3, 5 and 17](https://www.comoxvalleyrd.ca/sites/default/files/2023-11/Appendix%20B-Graham%20Lake%20Hydrology%20Memo.pdf#page=17). The original uses ArcGIS Spatial Analyst. This run uses PGMaps Priority-Flood and D8. Of six 2018–19 [LiDARBC DEM](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/6) tile/year combinations checked, three supplied pixels in the 4,700 × 4,300 m window. Newer data takes precedence. The offline run preserves the 1 m grid. The 20.21 million cells exceed the browser's catchment budget.

The memo locates the proposed gauge approximately 100 m downstream of the lake. Starting at 373360 E, 5485710 N estimated from Map 1, search for the greatest accumulation within each of six radii. Take the first catchment containing the whole lake with no edge or missing-data contact. This selection was developed while comparing with the report. It is a retrospective sensitivity test. The lake is the largest eight-connected patch within 0.005 m of the reported 33.65 m elevation.

| Search | Land area | Whole lake | Intersection over union with Map 1 |
| ---: | ---: | --- | ---: |
| 20 m | 2.222120 km² | No | 91.68% |
| 30 m | 2.375655 km² | Yes | 97.87% |
| 50 m | 2.376916 km² | Yes | 97.84% |

The 30 m trial snapped to 373389.5 E, 5485713.5 N. Of 2,514,174 m² draining to that point, 138,519 m² was lake, 1.44% above the published 136,550 m². The remaining land rounds to the published **2.38 km²**. Overlap compares the two complete basins including water. The reference mask was recovered from map colours, narrow gaps filled, and registered to ten UTM ticks. It carries printing and tracing error. The stream overlay uses the HU threshold as an experiment. The authors' GRA threshold and exact outlet remain unknown.

### Six comparisons from the atlas

| Comparison | Test performed | Remaining evidence |
| --- | --- | --- |
| Before and after culvert corrections | [HU pp. 8–9, 30–33](https://huuayaht.org/wp-content/uploads/2020/11/Watershed-Renewal-Floodplains_2019.pdf#page=9). Cut a reviewed path with a 2 m buffer on both sides, capped at the downstream elevation. On synthetic 1 m terrain the same outlet changes from 0.5110 to 7.6583 ha. | The grid touches the edge. Obtain the 2015 terrain, culvert lines, elevations and manual edits for site-level agreement. |
| 1,000 versus 20,000 cells | Exclude the receiving cell from PGMaps accumulation. Test both exact cutoffs and containment of the coarser network. On the corrected grid 2,120 versus 169 cells meet the thresholds. | At 1 m these represent 0.1 and 2 ha upstream. Fix the area when changing resolution. The exact channel path depends on flat routing and cleanup. |
| Hillshade versus orthophoto | [I04 pp. 123–124](https://rdck.ca/wp-content/uploads/2024/11/2020-07-17-Procter_Creek-FINAL.pdf#page=123) have identical main geographic corners and the same 224 marker draws after excluding the legend. | Draw counts can include repeated symbols. Original imagery and surveyed site positions would test pixel and ground alignment. |
| Bare earth versus wildfire | I14 pp. 2–3 differ by up to 21.631 m at corresponding geographic corners. This passes a coarse 50 m screen. I13 p. 31 gives 20 matching base burn indices from high % + 0.5 × moderate %, within 0.125 percentage points. | Reproject before overlay. Acquire the source severity and terrain rasters plus field overrides. |
| Canopy height versus equivalent clearcut area | E03 pp. 81, 102, 191 and 193. Verified 56 percentages across eight locations and seven years using 100 × ECA hectares / basin hectares with rounding of both inputs. The 20 ha example gives 19 ha maximum recovery with 20% deciduous cover. | Retrieve stand polygons, species, site indices, growth projections and recovery curves before predicting ECA from canopy heights. |
| Passage versus habitat | [GQ](https://www.newgraphenvironment.com/gq/articles/gq-intro.html) selected exactly 10 of 23 crossings. [FRESH](https://www.newgraphenvironment.com/fresh/articles/subbasin-query.html) reproduced 499 of 2,167 stream IDs with 199.72984 km of classed habitat. | The sites are in different basins. Field passage labels and potential habitat answer different questions. Neither establishes actual fish presence at an unsurveyed site. |

GQ matched all ten site IDs, coordinates and labels against the published map widget. The Bittner boundary measures 4,007.84 ha in BC Albers versus 4,008.01 supplied. For FRESH, require accessibility, then prefer spawning, rearing and finally lake rearing. This matched all 3,262 supplied piece labels. Lengths use EPSG:3005. The modelled scenario assumes passable crossings. The original database queries, access model and field observations were not independently regenerated.

### Report arithmetic and unresolved differences

- **Sarita**. HU pp. 42–45 give `Q = 190.11 − 121.2 ln(p)` and `Q = 31.693 h² − 67.489 h + 33.301`. Use the higher stage root, then subtract the mean of seven flight-day stages. All 58 checks passed within 0.03 m³/s for discharge, 0.01 m for stage and rise, and 0.0005 m for the flight mean. At 20% annual exceedance probability the result is 385.17 m³/s, 4.56 m stage and 3.24 m rise.
- **Annie Creek**. [RN pp. 42–43](https://rdn.bc.ca/sites/default/files/inline-files/RiparianCoverAnalysis_Report_FINAL_20221003.pdf#page=43) yielded 55 printed priority fills and one channel using form transformations, legend colours and four corners. One self-intersection was repaired and flagged. A 0.07 m affine fit residual describes internal corner consistency only. Five checks reconcile the wider study's 5,409 polygons, weighted mean and three rank shares.
- **Parsnip**. [N13 pp. 15, 20–24 and individual site tables](https://sernbc.ca/uploads/library/additional_related/fish/Parsnip_River_Watershed_-_Fish_Habitat_Confirmations_PEA-F20-2967.pdf#page=20). Coordinates are interpreted as NAD83 UTM 10N. Site 57681 lacks a paired downstream width. Nine ratios agree within 0.05 and seven differ. At 125231, 3.1 m / 1.2 m gives 2.58 versus 3.8 reported. A follow-up reach width can differ from the width at the pipe. Preserve the published assessments until the original crossing widths are available.
- **Cowichan**. [C06 pp. 38–39](https://cvrd.ca/wp-content/uploads/2025/09/20200903-3004940-NHC-Riverbottom-Final-Report-R1-1.pdf#page=38) prints known area divided by unknown area. Table 9 is consistent with `Qlake + (Qduncan − Qlake) × (141/232)^0.75`. For 200 years the literal formula gives 929.47 m³/s, the smaller-over-larger convention gives 621.40 and Table 9 gives 622. All eight alternate estimates fall within 1 m³/s, allowing half a unit on each side. Separately, Table 9 × 1.20 agrees with all eight adopted flows within 1.1 m³/s. The 16 matches reflect the table convention. Confirm the equation with the author before design use.
- **Kettle River**. I01 p. 42 gives `589.5 + (590 − 589.5) × 374 / 657 = 589.785 m`, matching 589.8 m within 0.05 m. Reprojecting six sheet frames onto the index on p. 56 put every edge within 2.24 pixels of a manual reading at 700 px page width.
- **Roads close to water**. Applying [E02 pp. 19–20](https://www2.gov.bc.ca/assets/gov/environment/natural-resource-stewardship/cumulative-effects/watershed_assessment_procedure_final.pdf#page=19) to the FRESH snapshot gives 6.7694 km of 66.4467 km of DRA roads within 50 m of the stream network. Divide by 483.6351 km² for 0.0140 km/km², Table 10 score 1. Both roads and buffers are dissolved to prevent double counting. Doubling arc resolution changed length by 1.29 m. This is a transfer to a different basin. The clipped network can miss external streams along the boundary. Check road coverage separately, especially forest service roads. Score 1 applies to this indicator alone.

## GitHub integration plan

Both the atlas and the road planner use the shared terrain engine. The example checks compare the shared TypeScript polygon and habitat results to the pinned samples and independent Python calculations. Newer PGMaps main already has bcfishpass and fwapg service integration. Use those readers for a network comparison while preserving the vintage, stream ID, measure and distinction between observed passage and modelled accessibility.

| Project | Practical use in PGMaps | Evidence and constraints |
| --- | --- | --- |
| [NewGraphEnvironment/gq](https://github.com/NewGraphEnvironment/gq/tree/2e40b8dc38a30190b5a62db74e35186e5cec0a34) | Build a shared legend and MapLibre style mapping for PSCIS codes. Retain unknown assessments. | Exercised six pinned R data files and checked against the article's embedded map. MIT code. |
| [NewGraphEnvironment/fresh](https://github.com/NewGraphEnvironment/fresh/tree/56b8f9b79b2c3b55dc1b024a30923e627307c787) | Use upstream and downstream queries during data preparation. Keep stable IDs across split stream pieces. | Exercised the pinned `subbasin_data.rds` snapshot and article totals. MIT code. |
| [smnorris/fwapg](https://github.com/smnorris/fwapg) and [smnorris/bcfishpass](https://github.com/smnorris/bcfishpass) | PostGIS linear referencing, routing, barriers and habitat. Reuse the existing PGMaps crossing-context and fish-access readers on newer main. | Inspected upstream documentation. Confirm fwapg reuse terms before copying code. [bcfishpass terms](https://github.com/smnorris/bcfishpass/blob/main/LICENSE) separate Apache 2.0 software from ODbL database and DbCL contents. |
| [link](https://github.com/NewGraphEnvironment/link) and [wet](https://github.com/NewGraphEnvironment/wet) | Version species rules and compare potential habitat with observations. Join stream flow or temperature by network ID. | MIT packages reviewed. Monthly means cannot supply flood peaks. |
| [flooded](https://github.com/NewGraphEnvironment/flooded), [drift](https://github.com/NewGraphEnvironment/drift) and [floodplains](https://github.com/NewGraphEnvironment/floodplains) | Prototype valley confinement and dated land-cover transitions with a configuration per study area. | MIT packages reviewed. VCA delineates topographically plausible valley bottoms. Flood depth requires an event-specific hydraulic surface. |
| [fly](https://github.com/NewGraphEnvironment/fly) and [r-lidar/lidR](https://github.com/r-lidar/lidR) | Georeference historical imagery, inspect point clouds and independently check terrain or canopy metrics. | MIT and GPL-3 respectively. Keep lidR in the existing external R benchmark workflow. Check image reuse terms. |
| [SWMM solver](https://github.com/SWMM-Project/swmm-solver) | Test storm drainage with surveyed pipes, rainfall and outfalls against a published SWMM example. | Candidate only. Review the [MIT, public domain and third-party notices](https://github.com/SWMM-Project/swmm-solver/blob/develop/LICENSE). A road-fill routing test cannot verify pipe hydraulics. |

Only the first two projects supplied executable test inputs here. The suite reads the data directly without running third-party R code. PGMaps’ [flow](../../src/lib/watershed/flow.ts) and [grid](../../src/lib/watershed/surfaceGrid.ts) modules perform the terrain calculations. No GitHub project was vendored. For deployable BC snapshots use the scraper-owned data workflow and check source redistribution rights first.

## Run the comparison

Use a PGMaps checkout with the pinned dependencies installed (`npm ci`), Node 24, Python 3.12, Poppler's `pdftotext` and curl. Tests were run against PGMaps `73ba4128`. The large source files belong outside version control. Use a trusted copy of the two atlas manifests, `BC-Watershed-References.json` and `BC-Map-Index.csv`, in the input folder. The first defines source URLs and hashes. The second holds the map rows.

```sh
python3.12 -m venv tmp/atlas-venv
tmp/atlas-venv/bin/python -m pip install -r scripts/watershed-atlas/requirements.txt
tmp/atlas-venv/bin/python -B scripts/watershed-atlas/run.py tmp/watershed-atlas --inputs tmp/atlas-inputs --download
```

Downloads are opt-in. Allow over 2 GB of downloads, several GB of working space and several GB of available RAM. A cached run omits `--download`. Place unsplit PDFs named by source ID such as `GRA.pdf` in the input folder. The archived C07 copies are split, so the benchmark needs the original file. Use the seven data files, two HTML pages and three DEM tiles named in `examples.py` and `graham.py`. Existing files are reused. The suite checks the archived PDFs, tiles and R data by hash. The HTML comparisons depend on the published article version. Some original PDFs generate pypdf cross-reference warnings. The run still checks page counts, source offsets and the benchmark results.

For a smaller test, run any of these from the project root with the virtual environment active. The first needs only the New Graph sample inputs, the second needs the original GRA memo and the three DEMs, and the third needs just the reference manifest and the nine PDFs HU, E03, I13, RN, C06, I01, N13, I04 and I14.

```sh
python -B scripts/watershed-atlas/examples.py tmp/atlas-inputs tmp/watershed-atlas --download
python -B scripts/watershed-atlas/graham.py tmp/atlas-inputs tmp/watershed-atlas --download
python -B scripts/watershed-atlas/reports.py tmp/atlas-inputs tmp/watershed-atlas
node --import tsx --test scripts/watershed-atlas/sarita.test.ts
npm test -- src/pages/dev-forestry-roads/hydrology.test.ts src/pages/dev-forestry-roads/drainageCatchments.test.ts
```

To check an already generated folder without rerunning the models, install `pypdf` and use `python -B scripts/watershed-atlas/run.py tmp/watershed-atlas --verify-only`. This checks case totals, assumed reference values and PDF link counts. The complete run performs the actual calculations and geometry comparisons.

## Data credits and use

For local review. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc), including LiDARBC, the BC Freshwater Atlas, Digital Road Atlas and PSCIS. Examples supplied via New Graph Environment Ltd., gq and fresh (2026). Contains material from [bcfishpass](https://github.com/smnorris/bcfishpass), available under the [Open Database Licence](https://opendatacommons.org/licenses/odbl/1-0/). Refer to its separate contents terms. Figures derived from Ecofish and McTavish are credited on the relevant sheets. Original report authors and publishers retain their rights. Review imagery, report, field-data and database terms before publishing any derived product. The local package includes the user's catalogue links. Keep those private when sharing extracts.
