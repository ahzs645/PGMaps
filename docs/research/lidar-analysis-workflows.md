# PGMaps point clouds, products and map builds

This is the processing record for the December 2026 Prince George and BCTS experiments. Use the saved result closest to the requested output. The atlas compiler reads five prepared files for the [citywide species release](prince-george-species-2026-12-20.md) or three for the earlier trial. It launches no model. The geography, outputs and timings of the city and forest experiments differ.

## Choose the starting point

| Request | Minimum useful inputs | Instructions |
| --- | --- | --- |
| Ground elevation (BEM) and canopy height above ground (CHM) | Classified source returns, georeferencing, grid, survey and neighbour support | [Surfaces skill](../../.agents/skills/pgmaps-lidar-surfaces/SKILL.md) · [PAVICS mirror](../../scripts/lidar/speed/pavics/README.md) |
| Slope, hillshade, ruggedness and terrain classes | BEM and valid neighbourhood. Save lighting, kernel, class breaks and edge policy | [Derivation tests](../../scripts/lidar/speed/pavics/benchmark/derived/README.md) |
| Height classes, canopy openings, treetop candidates, counts and crown areas | CHM and support, with boundary and exclusion geometry for the selected city run | [Trees skill](../../.agents/skills/pgmaps-lidar-trees/SKILL.md) · [Tree replay](../../scripts/lidar/pavics-pilot/treetops/README.md) |
| Full 3D crown instances, intensity and vertical distributions | Individual returns with attributes, ground normalization and survey metadata | [30 ha comparison](#species-and-3d-segmentation) |
| Species or tree group | Linked inventory or validated per-tree predictions. BEC, VRI and imagery supply context | [Atlas evidence](#read-the-tree-atlas) |
| Live or dead trees, conifer or broadleaf from leaf-off LiDAR | City photos and LiDAR, or Sentinel-2 for whole stands | [Tree health skill](../../.agents/skills/pgmaps-tree-health/SKILL.md) · [Decision and evidence](prince-george-tree-health-and-species-2026-12-22.md) |
| Streams, watershed support and height above drainage (HAND) | Connected BEM, depression policy, flow graph, drainage threshold and valid mask | [Hydrology skill](../../.agents/skills/pgmaps-lidar-hydrology/SKILL.md) |
| Conditional width screen, possible crossings and riparian structure | Mapped FWA attributes, mapped roads plus routed channels, or mapped streams plus supported CHM, respectively | [Layer guide](../../scripts/lidar/pavics-pilot/GUIDE.md) · [Widths](stream-class-methods-2026-12-17.md) |
| Road candidates | BEM for baseline. Add CHM for cover, DRA and FTEN lines for evaluation, and saved weights for dependent experiments | [Roads skill](../../.agents/skills/pgmaps-lidar-roads/SKILL.md) |
| Compile HTML, PDF, CSV, GeoJSON and raster review packages | Prepared outputs from one consistent run | [Results skill](../../.agents/skills/pgmaps-lidar-results/SKILL.md) · [Build commands](#compile-the-offline-tree-atlas) |

Store both full 1 m Float32 bands, BEM first, with transforms, masks, vertical reference, acquisition dates, source IDs, checksums, neighbour and overlap rules, area geometry, recovery exceptions and the software revision. Use the nearest supported sheet centre for terrain overlaps and the highest finite canopy observation in the paired experiment. Keep original cloud access for intensity, suppressed trees, reclassification and 3D evidence. A CHM and BEM cannot reconstruct the point cloud.

The [completed queue](lidar-pavics-recovery-2026-12-18.md) yielded usable canopy for 418 of 433 listed area IDs including two separate recoveries. Fourteen had no usable cells inside and one was deferred to FAIB. The inventory counted **32,589 distinct paired files, 372.84 decimal GB**. A reversible archive projected 211.36 GB from 480 random tiles across 188 areas. A 100 m clip projected 159.69 GB but removed 24.33% of valid ground and 24.92% of valid canopy cells in that sample. It changed the 1 ha channel mask in 23 of 26 test pairs. Keep full coverage and clip delivery copies. The 795-tile readback trial and 149-file byte restoration trial do not establish archive-wide recoverability. No production archive conversion is implied.

## Time and tile ledger

The [corrected Colab area release](../lidar-area-run.md#corrected-release-on-23-december-2026) used 122 sheets, 14.71 billion returns and 778 directed neighbour references. Tile processing took 6,267 s including a restart from L4 to T4. Joining took 873.73 s on CPU. The 488 individual files occupy 2.765 GB, excluding the five mosaics and archives. The [release procedure](../lidar-area-run.md#publish-corrected-tiles-and-preserve-links) covers per-file readback and offline reporting.

The [same-year and adaptive neighbour tests](lidar-neighbour-tests-2026-12-23.md) reused seven of those sheets on Colab L4. Retain the 20 m ground buffer across compatible surveys. Same-year filtering increased error. Adaptive selection added 9.05–10.60 s across seven sheets without improving withheld ground or canopy proxy estimates. These experiments ran separately from the 122-sheet release.

**Wall** means elapsed time. **Sum** adds worker intervals that can overlap. **Kernel** omits some I/O. **Cumulative** includes previous stages of the same run. A sheet use can be a reused tile. Never add cumulative figures or treat a sum as observed wall time. Shared PAVICS jobs use a combined allowance of about ten sustained CPUs. Limit nested threads and parallelize independent areas. The earlier high-thread trials are historical.

### Prince George surfaces and crowns

The city run used **184 sheets** from the 2024 catalogue, including 181 intersecting the boundary and three supplying nearby terrain. Six filenames extend into 2025. The uncut EPSG 3153 grid has 608,866,074 one-metre cells. The original private batch records are `city/REPORT.md` and `city/summary.json`. Later numbers come from the [tree benchmark and export](prince-george-treetops-2026-12-20.md).

| Work | Input scope | Measured time | Output or limit |
| --- | --- | ---: | --- |
| Download through native BEM and CHM | 184 LAZ, 79.92 GB | 28 min 48 s wall | 184 paired sheets passed readback, up to ten CPUs |
| Original city exports | Same 184 | 32 min 42 s cumulative | BEM 79.997 s, CHM 82.945 s, original peak raster 67.009 s, point export 70.499 s. Stage clocks can overlap |
| Initial inventory check | Same 184 | 33 min 10 s cumulative | Earlier detector, before the selected 3 m experiment |
| Fixed peaks, openings and TRI | 184 separate sheets | 42.77 → 15.05 s kernel | Matched baseline bytes, one CPU |
| Build structure and infrastructure mask | One 184-sheet mosaic, cached vectors | 13.15 s | Reusable mask |
| Compare 13 detector settings | Same mosaic, 5,445 eligible records | 86.09 s | Five geographic folds |
| Selected 3 m export | Same mosaic and cached mask | **143.94 s wall** | 4,872,648 peaks, 169.14 MiB across peak mask, labels and GeoParquet |
| Within that export | Same mosaic | 19.72 s read, 2.33 s detect, 0.89 s mask, 73.70 s crowns | Widths and checks 6.09 s, raster export 22.26 s, GeoParquet 15.76 s, plus bookkeeping |
| Compile the earlier offline map | Three prepared inputs, no new tiles | 0.35 s local sample | Includes integrity and prediction joins through HTML write and hash. Excludes preparing inputs, browser loading and tests |
| Citywide species and group estimates | Existing 184-sheet canopy, selected peaks and five Sentinel-2 dates | 90.49 s features, 34.04 s validation, 227.55 s scoring | PAVICS CPU. All 4,872,648 peaks received both scores. See [validation and limits](prince-george-species-2026-12-20.md) |
| Compile the scored map | Five prepared inputs | 0.67 s local sample | 47,804,992 bytes including viewer and evidence. Excludes browser loading |

The initial export, tuning, selected export and atlas build were separate runs. No end-to-end clock was captured for preparing the compressed map data or for the entire study. For a denser BCTS comparison, [96 cached tiles](lidar-pavics-chm-2026-12-15.md) took 3,935.121 s before and 3,392.643 s after the two Rust changes through readback, excluding network time. Avoid using that rate for the city.

### Species and 3D segmentation

The source for these additional trials is the private `PG-species-and-crowns.zip`, especially `city/REPORT.md` and `city/held_out.csv`. The [repository species script](../../scripts/lidar/pavics-pilot/treetops/species.py) covers the canopy baseline. The expanded experiments and GPU processing are separate research runs. The 1,421 labelled trees occupy **17 of 184 sheets**, all from the July 13 flight. Five spatial folds hold out 27 one-kilometre blocks. The target set comprises green ash, American elm, Colorado blue spruce, white spruce and paper birch.

| Experiment | Input scope | Time | Result |
| --- | --- | ---: | --- |
| Canopy features | City CHM, 1,421 links | 43.14 s preparation, 1.25 s fit and predict | 931 correct, 65.52% |
| Sentinel-2 L2A | 86 scenes found, 12 dates screened, 6 × 10 bands sampled | 0.67 + 7.47 + 46.93 s | One, four and six dates with CHM scored 58.62%, 51.44% and 55.03%. Fits took 1.28, 1.44 and 1.54 s |
| AlphaEarth, BEC and VRI | 2 embedding tiles, 64 components, same cohort | 2.03 s index, 35.41 s read, 5.36 s for BEC and VRI | CHM plus embedding 56.02%, fit 1.64 s |
| Reacquire returns | 17 LAZ, 5.45 GB, 923.7 million returns | 248.55 s with four processors, 6.40 s more for BEM and profiles | Vertical profiles 71.50%, relative intensity 71.71% |
| All LiDAR features | Same 17, cached features | 2.48 s fit and predict | 1,037 correct, 72.98%. Independent linear SVM 72.77% |
| Add seasonal NDVI contrast | Same links and cached imagery | 2.47 s fit and predict | 1,040 correct, 73.19%. Three more correct. The estimated gain includes zero within uncertainty |
| Regional transfer check | 13 other LAZ, 14 plots, 1.495 billion points | 619.44 s read, 22.56 s match, 7.50 s check | 116 tentative links overlap the rotated control range of 90–117. Insufficient validation |
| CPU grid on 30 ha | One sheet, cached CHM | 0.053 s read, 0.0022 s detection, 0.0074 s crowns | 2,234 candidates, 181 of 310 City locations matched within 2.5 m |
| SegmentAnyTreeV2 v3 | Same 600 × 500 m interior on 093g087_3_3_2 with 15 m margin, 7,271,107 points | 51.72 s prep including 41.85 s transfer, 4,985 s wall on Colab L4 | 2,635 instances with margin, 2,351 retained, 206 of 310 matched. Combining 920 isolated additions with the CPU grid matched 209 |

The GPU comparison evaluated detection. It did not assign species to those instances. One block cannot establish citywide GPU cost or accuracy. Raw absolute intensity needs cross-flight validation. Retain profiles during future decoding when species work is planned.

### Stuart–Nechako paired pilot

The [manifest](../../scripts/lidar/pavics-pilot/pairs.csv) covers 26 sites × two sheets = **52 sheet uses**, 124,907,230 rectangular cells. Unless specified, times are **sums over the same 26 pairs**. Sources are the original paired pilot timing report and the [follow-up with methodology, scores and projections](bcts-road-water-forest-2026-12-20.md).

| Stage | Input | Measured time | Output or limit |
| --- | --- | ---: | --- |
| D8 routing and four thresholds | 52 BEM | 154.39 s original, 86.69 s shared TypeScript, 67.65 s Rust | 104 digests matched. Repeat with reads and startup 120.49 s. 6,226 segments at 1 ha |
| Connected sensitivity | 52 plus up to 123 additional uses across 25 sites | 32.0, 66.1, 96.6 s for 0, 500 and 1,000 m | Edge-influenced anchors 2,646 → 1,582 at 1 km. Another 506 moved or fell below threshold |
| Conditional stream widths | 363 staged FWA reaches, no new tiles | 0.061 s | Two conditional scenarios, all require review |
| Road contacts | 52 plus mapped roads | 83 s initial clustering | 691 candidates, 26 first-review locations then 36 after the 1 km check |
| HAND classes | 52, staged routing | 62.60 → 4.19 s | 38.31 km² at 0–2 m. Negative values require review |
| Road features and scoring | 52, BEM then BEM with CHM | 221.52 and 249.59 s | Training adds 26 and 31 s over four folds. Mapped precision at top 1% rose from 24.8% to 27.77% |
| Full transferred road network | 52, six cores | 212.57 s wall | Includes preparation and score writes. Mapped precision 46.74% |
| Combined booster | Same 52, cached features | 50.7 s wall, four fits | 50.41% mapped precision. Independent booster 34.09%. No abandonment ground truth |
| Gaps, fixed peaks, Riley TRI | 52 | 28.83, 27.46, 17.32 s in initial individual trials | 25,499 gaps, 2.107 million candidates, 0.373 m mean TRI |
| Joint forest screen | Same 52 | 27.87 → 15.56 s in matched comparison | Shared Rust implementation including scratch I/O. Different clock from the individual trials |
| Exclusive stream-distance rings | 52 plus mapped streams | 20.17 → 1.20 s | 34.50% of supported land in the first 10 m had canopy at least 10 m tall |

The pilot writes the 1 ha network by default. Other thresholds were hashed in memory. Expanded terrain reassesses existing contacts. It does not resolve every watershed or identify all new crossings. Keep preliminary lines and conditional classes distinct. Separate PDF and ZIP render clocks were not recorded.

## Compile the offline tree atlas

Use repository Node dependencies and Chrome. Keep the private input kit and outputs outside the checkout. Set `kit` to the absolute path of `Prince-George-Species-Atlas-inputs.zip` for the scored map or `Prince-George-Tree-Atlas-inputs.zip` for the original three layers of evidence. Run from the repository root.

```sh
set -eu
umask 077
: "${kit:?path to the saved atlas input ZIP}"
work=$(mktemp -d)
inputs="$work/inputs"
output="$work/Prince-George-Tree-Atlas.html"
atlas=scripts/lidar/pavics-pilot/treetops/atlas
unzip -q "$kit" -d "$inputs"
node --test "$atlas/compile.test.mjs"
node "$atlas/compile.mjs" "$inputs" "$output"
node "$atlas/verify.mjs" "$output"
printf '%s\n' "$output"
```

The [compiler](../../scripts/lidar/pavics-pilot/treetops/atlas/compile.mjs) pins every input by SHA-256. It reads only prepared data and inlines the repository viewer, Proj4js and its licence. It refuses mismatched snapshots, incomplete score pairs and existing output paths. Expect `predictionRows` to be 4,872,648 for the scored release and zero for the earlier kit. The verification script opens a trusted build offline in Chrome, checks counts and rankings, compares a rectangle with its CSV, switches evidence, and tests a phone-sized viewport. No public route, account access or live tile host is required.

| Input file at kit root | Origin and format |
| --- | --- |
| `pg-forest.bin.gz` | Prepared from selected crowns, the full peak grid, paired.npz, City records and boundary, VRI and water. Gzip contains UInt32LE header byte count, UTF-8 JSON and five little-endian columns. Flat cell deltas and crown ID deltas are UInt32. Height in centimetres, area in m² and stand index are UInt16. Stand 0 is unknown |
| `base.gz` | Compressed JSON of projected streets, paths, fields, labels, historical building outlines and the projection string. Uses the exact same origin and grid as the points |
| `held_out.csv` | Unmodified city/held_out.csv from the private species archive. Join by full-grid flat cell and verify City reference identity. Never join by CSV order |
| `pg-species.bin.gz` | Citywide release only. Scores, class index and quality flags in verified peak order |
| `city-report.json` | Citywide release only. Matching output digest, label order and held-out confusion matrix |

This is a versioned December snapshot renderer. New regions require a fresh preparation step, grid and bounds, revised source notes and corresponding acceptance checks. The kit is sufficient to rebuild this map. It does not contain source LAZ, trained weights or the original extraction environment. Store the kit with the research records, separate from public code.

## Read the tree atlas

- **Citywide predictions** opens on the separate conifer and broadleaf model. Switch the colour to **Best match** or **Species score**. Select a peak for its two group scores, leading label, uncalibrated score, geographic warnings and the number of times this suggestion matched held-out records. The minimum score applies to the label even when colouring by group. The nearby agreement filter keeps 18,552 review candidates. The urban labels give little support for natural forest composition.

- **Find tallest** ranks peak centres citywide until a **Count area** rectangle is drawn. Zooming to a result leaves that scope intact. The summary count above follows the view or rectangle. Heights are displayed at centimetre precision. Ties use smaller crown ID first. Check suspicious returns against buildings, utility infrastructure, neighbouring canopy and raw points before claiming a record tree.
- **Individual City tree records** exposes 5,502 inventory positions. Of 5,445 eligible locations, 3,301 have distinct links within 2.5 m, including 2,434 with common names. Twenty named links lack recorded genus and are excluded from group searches. Of the rest, 535 are conifers and 1,896 are deciduous, including 17 larches in both groups. City pins and counts use inventory coordinates. Ranking uses the actual peak coordinate. A proximity match can pick a neighbouring crown.
- **Model trial** exposes exactly 1,421 held-out predictions. The relative-intensity LightGBM group comparison scored 95.21%. The northern rule requiring exact VRI agreement passed no names here. The exploratory city rule required agreement on group and species and an Extra Trees score of at least 0.70. It gave 371 provisional names, 338 matching references, 948 group-only decisions and 102 review cases. That is 91.1% on 26.1% coverage. Do not propagate the selected accuracy to other trees. The northern BC benchmark used a different population.
- **Leading species of forest stands** describes the neighbourhood of 4,245,065 peaks. A stand label never supplies the name or group of a tree. Export a selection of up to 50,000 rows to compare City names, predictions, distances, heights and VRI attributes in separate columns.

## Compile BCTS maps and review packages

Use the [pilot README](../../scripts/lidar/pavics-pilot/README.md) for the actual dependency versions, reference cache, manifest and CPU settings. Build the comparison bundle locally only if replaying the numerical benchmark. For existing products, use the matching private PAVICS run directory with `BCTS_ROOT` and absolute `code` pointing to the pilot sources. Work on a copy because the Python renderers write fixed names.

| Available results | Run in order | Expected files |
| --- | --- | --- |
| Original pairs, references, product summaries, drainage and road-review rasters | `python "$code/atlas.py"` | Per-site preview PNGs and site-atlas.pdf |
| Completed connected, forest, transferred and local model experiments, all four folds | `python "$code/summarize.py"` then `python "$code/follow_maps.py"` | phase2/sites.csv, phase2/follow-up.zip, phase2/road-comparison.pdf |
| Original pair layers plus phase2/sites.csv | `python "$code/deliver.py"` | review-layers.zip with original contacts, widths, 1 ha lines and review rasters |

The combined summary requires all model comparisons. The original PDF can be produced independently. Keep the two contact lists labelled by run. Check 26 pages, site IDs, CRS, NoData, reach and crossing counts, raster band meanings and archive integrity. Keep the [guide and attribution](../../scripts/lidar/pavics-pilot/GUIDE.md) with outputs. The tested external road weights lack a repository licence and are excluded from distribution.

For each new run save the source and method revisions, manifest and reference hashes, unique sheets and uses, valid area, CPU or GPU allocation, start and stop times, timed stage boundaries, output counts, bytes, checksums and unresolved exceptions. Keep private data out of Git. The separate PGMaps web preview and CI snapshot process follows the [LiDAR rules](../agent-rules/lidar.md).
