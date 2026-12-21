# BCTS terrain, roads, streams and forest structure

PAVICS experiment, 20 December 2026. See the [replay instructions](../../scripts/lidar/pavics-pilot/README.md), [layer guide](../../scripts/lidar/pavics-pilot/GUIDE.md) and [52-sheet manifest](../../scripts/lidar/pavics-pilot/pairs.csv).

**Keep the full BEM and CHM.** A compact review set needs an estimated 21.4 GB in addition to those inputs. Regenerate the full-precision ruggedness raster and the three alternate channel networks on demand. Use connected terrain around crossings and review candidate roads against independent evidence of condition.

## Scope

The experiment used two adjacent 1 m sheets in each of 26 Stuart–Nechako operating areas, selected for boundary sensitivity. The full rectangles contain 124,907,230 cells, including 114,806,794 supported BEM cells. CHM coverage was 110,006,933 cells. These areas include land beyond operating boundaries. Area 623 lacked an eligible matched pair in the primary sample. Recovered Academus tiles were outside the comparison. This interior sample cannot represent every BCTS area.

The run used the PGMaps watershed code at `da2875b4b`, Node 22, Python and Rust on PAVICS. The archived inputs are the existing two-band tiles in BC Albers, EPSG 3153. The closest sheet centre owns each overlapping terrain observation. The maximum available height supplies canopy. Source TIFFs, production queues and the browser implementation were unchanged.

## Road candidates

**What the test measures.** Each held-out sample is on a 5 m grid with a 39 × 39 cell valid terrain window. The reference marks a sample when an FTEN or Digital Road Atlas line lies within four cells in each direction on the underlying 1 m grid. Among 4,402,693 samples, 74,916 met that test (1.70%). Entire areas were held out in four easting groups. Their sheet rectangles do not overlap across folds. Local models trained on the other groups. The reference is never an input feature.

For a fixed review budget, take the highest-scoring 1% or 5% within each site. Precision is the fraction of those cells near mapped roads. Recall is the fraction of mapped reference cells included. The top 1% lists have 44,042 cells overall. Two sites have no mapped positives. A rank still selects cells there, which lowers pooled precision. Average precision is the unweighted mean over the 24 sites with positives.

| Model | Hits in top 1% | Precision at 1% | Recall at 1% | Precision at 5% | Recall at 5% | Mean average precision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Extra Trees with BEM and CHM | 12,230 | 27.77% | 16.32% | 12.87% | 37.81% | 17.71% |
| Compact 5 m U-Net trained from scratch | 10,865 | 24.67% | 14.50% | 14.64% | 43.00% | 16.33% |
| Contextual gradient boosting | 15,013 | 34.09% | 20.04% | 15.14% | 44.48% | 22.28% |
| Ladysmith weights with independent preprocessing | 20,587 | 46.74% | 27.48% | 19.43% | 57.08% | 34.40% |
| Local gradient boosting with frozen transfer score | 22,202 | **50.41%** | **29.64%** | **21.19%** | **62.27%** | **39.17%** |

The combined model beat transfer alone in each group. Hits increased from 3,411 to 3,485, 6,247 to 6,837, 3,430 to 3,954 and 7,499 to 7,926. The earlier BEM-only trees scored 24.8% at the top 1%. Adding CHM helped three of four groups. The independent booster used local neighbourhoods of selected terrain and canopy variables. Its 34.09% is the strongest tested alternative requiring no third-party weights.

The [Ladysmith project](https://github.com/KeeganShaw-GIS/road-locate/tree/592eda039a2a6147a714232015b0921913ef8d35) supplied the published weights and normalization metadata. The 768 m window trial scored 43.28% at the top 1%. The table uses the later full-sheet run with 64 m inference margins and 768 m output blocks. Training, evaluation and inference stayed on PAVICS. The independent PyTorch implementation uses a conventional encoder and decoder with approximate terrain channels. Neither the project's feature extraction, water exclusions nor its vector cleanup were reproduced exactly. There is no upstream licence in the reviewed revision. Resolve rights before distributing or deploying a model that depends on these weights. We trained the small independent U-Net from scratch and trained local boosters with and without a frozen transfer score. The external network itself was not fine-tuned.

**Abandonment remains unresolved.** Only one DRA surface occurrence in the sample was labelled overgrown. The 39 retired FTEN feature occurrences describe administrative status. With an overlapping active tenure excluded, 8,498 mapped samples intersected a retired corridor. The combined top 1% captured 34.58% of them, compared with 14.94% for the original trees. On mapped corridors with at least half of a supported 5 m canopy window above 5 m, recall increased from 1.18% to 23.06%. These subsets are proxies and part of the mapping target. They cannot establish abandonment or verify new roads. Validate centreline length, continuity and condition on separate, hand-reviewed areas, including unmapped corridors, old skid trails and hard negatives such as stream banks. Selection after comparison on these folds makes a fresh independent test important.

### Evidence for the next model

- [Sherba et al. on abandoned logging roads](https://www.mdpi.com/2072-4292/6/5/4043) used slope objects and connected candidate regions under canopy. Test connected low-slope benches against the current rankings, especially on steep ground.
- [Large-scale mapping of small roads in LiDAR](https://nr.no/en/publication/1476669/) supports training on terrain patches with spatial labels. Its reported overall accuracy is not directly comparable with this fixed-budget precision.
- [Vectorial and topologically valid segmentation of forestry roads](https://www.sciencedirect.com/science/article/pii/S1569843223000894) traces connected paths on a suitability raster. Test that idea after ranking, scoring gap length and connectivity as well as cell overlap. The published method also uses point-cloud metrics beyond BEM and CHM.

## Hydrology and crossings

For the dense default fill mode, original routing plus four exports took 154.39 summed task seconds. Removing an unused depression pass and reusing downstream and longest-path arrays took 86.69 seconds. Rust routing with shared extraction took 67.65 seconds (2.28×). Directions, contributing area and edge flags matched everywhere. All 104 compressed exports matched by digest, including a separate repeat pass. The optimized repeat including reads and process setup took 120.49 summed seconds. Rust height classes matched every pixel and took 4.19 seconds versus 62.60 in the NumPy pass. These results do not establish equivalence for other depression policies or physical depth diagnostics.

| Contributing area | Candidate segments | D8 length | FWA cells within 20 m of candidate | Candidate cells within 20 m of FWA |
| --- | ---: | ---: | ---: | ---: |
| 0.5 ha | 12,556 | 1,545 km | 82.04% | 11.99% |
| 1 ha | 6,226 | 1,037 km | 75.99% | 15.15% |
| 2 ha | 2,990 | 694 km | 68.67% | 19.39% |
| 5 ha | 1,149 | 404 km | 55.66% | 25.80% |

The four overlapping networks share routing. Agreement compares raw threshold cells with supported [FWA edge type 1000](https://www2.gov.bc.ca/assets/gov/data/geographic/topography/fwa/fwa_user_guide.pdf#page=16). Short tributary stubs are excluded from line lengths. These measures express spatial agreement with one mapped network. Extra drainage can include ditches, artifacts and unmapped channels.

### Adding matched neighbouring terrain

We kept all original observations fixed and filled missing support with up to 1 km of neighbouring data from the same area's plan, matching year and acquisition dates. There were 123 additional sheet uses across 25 sites. Site 632 had no eligible addition. We rerouted each combined grid from scratch. We compared the exact same 6,226 endpoint cells before confluences or at outlets, including the same original 691 road contacts. This tests sensitivity to boundaries. It does not stitch whole watersheds across all operating areas.

| Extra terrain | Original edge flags cleared while still qualifying | Qualifying cells with edge flags | Anchors now below 1 ha | FWA cells within 20 m | Routing seconds summed |
| --- | ---: | ---: | ---: | ---: | ---: |
| None | 0 | 2,646 | 0 | 75.99% | 32.0 |
| 500 m | 693 | 1,702 | 421 | 79.48% | 66.1 |
| 1 km | 777 | 1,582 | 506 | 79.47% | 96.6 |

At 1 km, 15 previously clear anchors were newly edge-influenced. A channel that moves away from an original cell may persist nearby. Do not count the 506 displaced or subthreshold anchors as resolved. Contributing area changed by more than 10% at 1,496 reach anchors and 108 contact cells. Twelve original contacts no longer met 1 ha. Of 691 proximity clusters, 66 were within 20 m of FWA. The first-review set requires this proximity, at least 1 ha and no detected edge influence. All 26 previous priority sites remained and 10 more qualified, giving 36 across 14 areas. Barlow/Pitka has six, Marie Lake five. This reassesses existing contacts only. It cannot detect every newly created intersection or confirm culverts.

Use 500 m for triage, then extend still-limited or shifting catchments towards their actual divides. The outer 500 m cleared another 84 original flags but did not improve overall mapped agreement. Check road drainage and known culverts as part of the next connected test.

### Conditional widths and class screens

Using the [existing width methodology](stream-class-methods-2026-12-17.md), 363 distinct mapped reaches had width inputs. Sources were 26 field-labelled values, 146 supplied model values and 191 estimates from upstream area and annual precipitation. The screen took 0.061 seconds once attributes were available. Conditional pairs for fish stream or community watershed versus neither were 256 S4/S6, 70 S3/S6, 29 S3/S5 and eight S2/S5. There were 188 near width boundaries. All 363 require review. No class was transferred to a terrain-only line. Keep field evidence, widths, fish evidence and watershed status separate.

## Canopy and stream proximity

The [Prince George treetop follow-up](prince-george-treetops-2026-12-20.md) checks the optimized Rust calculation and tests alternative urban settings against the City inventory. The paired forest results below retain their original height and radius settings.

The paired rasters yielded 25,499 enclosed openings covering 264.53 ha, 2.107 million candidate peaks and mean Riley terrain ruggedness of 0.373 m. Openings use a trial height below 10 m and 25–10,000 m² area with 8-connectivity, rejecting open edges. A peak requires at least 5 m height and a complete 5 m diameter disk. Connected plateaus have one representative. TRI uses a complete 3 × 3 neighbourhood. See [ForestGapR](https://cran.r-project.org/web/packages/ForestGapR/ForestGapR.pdf#page=12), [lidR](https://r-lidar.github.io/lidRbook/itd.html) and [GDAL](https://gdal.org/en/stable/programs/gdal_raster_tri.html). Young stands and water can satisfy the opening test. Peak counts are not calibrated stems.

| Exclusive distance from supported mapped stream cells | Valid CHM km² | At least 10 m tall | At least 20 m tall | Enclosed opening area | Peaks per supported ha |
| --- | ---: | ---: | ---: | ---: | ---: |
| 0–10 m | 3.03 | 34.50% | 12.88% | 2.81% | 192 |
| >10–30 m | 5.89 | 38.35% | 14.05% | 2.73% | 207 |
| >30–60 m | 8.77 | 38.08% | 12.82% | 2.81% | 217 |

The combined 0–30 m result is 37.04%. Unknown cells are excluded and overlapping stream buffers count once. These are descriptive bands. Water, openings, sheet coverage and terrain can affect the difference. They do not establish riparian condition or regulatory widths.

## Which work to run together

The main savings come from sharing inputs and scheduling separate sites. Use a single account-wide CPU allowance. The PAVICS request was about ten sustained cores. The full neural run used three workers with two threads each. Avoid multiplying that pool by another per-product pool.

1. Read and validate both bands once. Prepare the independent reference masks and mapped reach attributes while the next pair loads.
2. Share the terrain grid across D8 routing, terrain features and ruggedness. Derive canopy context, opening masks and peaks once. The four stream thresholds share downstream pointers and path lengths. Drainage height and crossings need the routed terrain. The neural input also needs flow accumulation.
3. Overlap separate operating areas and cap nested parallelism. In the paired Rust timing, running forest and distance calculations concurrently took 16.19 s versus 16.76 s sequentially, winning 13 of 26 comparisons. Keep them sequential within each worker. Parallelize independent sites.
4. Run the frozen network once per sheet, reuse its scores in the local booster and generate display ranks after prediction. Do not recompute both road models for routine output.

For the three forestry products together, Rust took 15.56 summed seconds including scratch I/O versus 27.87 for NumPy/SciPy counts (1.79×). The exact Euclidean disk union took 1.20 seconds versus 20.17 for the SciPy distance and class calculation (16.8×). All 26 pairs matched for opening masks, peak masks, Float32 ruggedness bits and distance classes. The latter optimization returns discrete rings only. Timings are host-dependent. Seven synthetic checks also passed on PAVICS.

Full-sheet inference, preparation and score writes took 212.57 seconds wall for 52 sheets with six assigned cores. Scaling that observed throughput gives 4.4 hours for 3,861 primary Stuart–Nechako entries and 37 hours for 32,589 retained files. A 50% contingency gives 6.6 and 55.5 hours respectively. This excludes the subsequent booster and features. The separate held-out combination test took 50.7 seconds with three workers and cached features, including four fits. Four-threshold stream screening alone projects to roughly 4–7 hours over the full inventory under the earlier 6–8 effective worker assumption. Connected basins, missing inputs and review are additional work. No archive-wide run was launched.

## Storage for the completed inventory

Measured complete compressed test outputs or independent lossless TIFF round trips for 52 sheets, scaled by file count. GB are decimal. The score itself was intentionally rounded to an 8-bit display product. Original Float32 scores were used for ranking. The 32,589-file baseline excludes scratch jobs and counts the earlier completed two-band inventory once. Some entries are recovery or alternate sheets. The 3,861-entry regional scenario uses 3,349 primary entries plus 512 primary Academus entries. These are planning scenarios.

| Derived item | Projected GB across 32,589 files |
| --- | ---: |
| Four compressed stream networks | 27.61 |
| Conditional widths and classes | 0.09 |
| Candidate crossings | 0.013 |
| Height-above-drainage classes | 3.96 |
| 1 ha stream and edge mask | 1.16 |
| Original 5 m road ranks, two scores and reference | 2.40 |
| Opening mask | 1.58 |
| Peak mask | 3.16 |
| Stream-distance bands | 0.98 |
| Full-precision 1 m ruggedness | 231.06 |
| **Original set plus distance bands** | **272.01** |
| Extra rounded transfer score, two combined comparison ranks and independent boost rank | 3.68 |
| **Extended set** | **275.69** |

| Retention scenario | Regional derived GB | All derived GB | Source and derived GB |
| --- | ---: | ---: | ---: |
| One enriched 1 ha export, no persistent TRI, original road review | 2.53 | 21.36 | 394.20 |
| All four thresholds and TRI | 32.23 | 272.01 | 644.85 |
| All tested products including additional road scores | 32.66 | 275.69 | 648.53 |

The source is **372.84 GB** of full-footprint BEM/CHM. The compact scenario keeps one enriched 1 ha export (8.02 GB) in place of the four exports, and leaves TRI to regeneration. Add about 0.23 GB to keep both new comparison ranks. The earlier reversible base archive prototype was estimated at 211–213 GB. That would put the compact combination around 232–234 GB before replicas, subject to full restoration checks. Keep the existing originals.

The 5th–95th percentiles from 5,000 resamples of whole pairs are 20.1–22.4 GB for compact derivatives and 259.4–287.9 GB for the extended set. Geography, compression and coverage bias can exceed those ranges. The figures exclude repeated copies, maps, the earlier whole-area mosaics, intermediate model features, training data, raw scores and storage overhead. Individual output components are alternatives to bundled rasters. Do not add them twice.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Contains information from BCFISHPASS, which is made available here under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).
