# How long does a BCTS tree inventory take?

14 December 2026 • PGMaps airborne LiDAR research

Use the three-of-four CPU grid for the primary IDs. Run the extra CPU checks if hidden crowns matter. For a first regional review, budget SAM for the 10% of flagged 100 m squares with the most alerts. The 10% setting is a cost choice. Its accuracy on these stands is unknown.

## A complete measured operating area

Wansa H, BCTS ID 430 in the Prince George field team, covers 47.73 ha. Both 2025 LAZs together cover about 459 ha. The run downloaded 1.651 GB in 34.77 s, read and clipped 252,617,034 returns in 55.17 s, retained 31,905,444 with context and 28,455,033 inside the polygon, then normalized heights and wrote terrain and canopy in 6.55 s. Timings are measured non-overlapping stages added for each alternative. One host had a four-vCPU quota on an AMD EPYC 9V74, 16 GiB of memory and RAM-backed working files. Regional storage may be slower.

| Wansa H, one host          | Additional work relative to base | With local LAZ | Including download |
| -------------------------- | -------------------------------: | -------------: | -----------------: |
| Base IDs                   |                                — |        70.20 s |           104.96 s |
| CPU checks                 |                          59.66 s |       129.86 s |           164.62 s |
| Checks plus 10% SAM        |                          99.59 s |       169.79 s |           204.55 s |
| Checks plus all queued SAM |                         397.15 s |       467.34 s |           502.11 s |

The grid stage took 8.48 s. The alternative CPU stage took 68.14 s including that grid, overlapping and hidden crown detection, vertical stem support, lean, lateral branch checks, proposal ranking and compressed review caches. They share the same input costs. The comparisons exclude the extra full-scan control and an independent 15.64 s comparison of the outputs. All 28,455,033 retained source rows occurred exactly once and the primary IDs agreed across three CPU paths.

Of 66 occupied squares, 64 had alerts. The CPU identified 15,892 potential splits and queued at most four per square, 256 in total. With a separate model load for each run, SAM 2.1 Tiny on one ONNX CPU thread took 39.93 s for seven squares (28 candidates) and 337.49 s for 64 (256 candidates). Automatic foreground and background prompts used two orthogonal cross-sections. Shared squares reproduced identical suggestions. Seven of 28 and 131 of 256 passed the mask filters respectively. The full review suggested different labels on 22,051 points. These are review proposals. An accepted proposal need not be a real hidden tree.

**Where to optimize next.** Encoding 64 sheets took 257.65 s, or 76.3% of the full SAM stage. The 512 mask decodes took 33.76 s. The next GPU test should time batched image encoding and include transfers and mask decoding. No GPU or paid inference was used in this test. Two-view SAM should remain optional given the small incremental gain on the [separately labelled drone plots](lidar-bc-crown-review.md). The airborne review budget here is much smaller per hectare.

The CPU change reuses a spatial index to find returns in a small square around each possible stem. The exact 1.8 m test still runs. Three actual buffered windows with 1.39M, 0.99M and 0.41M returns reproduced all 524 proposal records and all label arrays. Together, their inventory calls fell from 8.09 to 2.31 s. This paired comparison measures the search and inventory call only. The full-area control (75.80 s) lacked the new hidden-tree pass and has a different scope.

## Three additional measured blocks in Gaffney

All 285 input headers were checked. I ranked files by header returns per nominal hectare and took the 25th, 50th and 75th percentiles. Each block covered 400 by 500 m, with 20 m context inside its selected source sheet. Each LAZ was read in full. All primary IDs matched and 25,616,195 retained returns passed the source-row checks across these blocks.

| Map key    | Inside returns | Flagged squares of 20 | Base total | With checks | SAM alone | Total with selective SAM |
| ---------- | -------------: | --------------------: | ---------: | ----------: | --------: | -----------------------: |
| 093O031124 |      6,099,888 |                    15 |    29.37 s |     34.40 s |   12.18 s |                  46.57 s |
| 093O031143 |      8,797,087 |                    20 |    29.31 s |     43.48 s |   13.96 s |                  57.44 s |
| 093O041211 |     10,719,220 |                    20 |    38.94 s |     55.82 s |   12.04 s |                  67.86 s |

Totals include transfers. The 10% budget rounds up, selecting two squares per block. Six SAM sheets are a small calibration sample. The isolated output audits took another 2.45, 3.81 and 4.84 s. The trials ran once on a shared machine. The short trials include per-block process overhead. A continuous run also incurs storage, scheduling and restart costs.

## Operating area estimates on the same hardware

| Scope                 | Indexed ha | Share |   Base | CPU checks | Checks plus 10% SAM | Checks plus all queued SAM |
| --------------------- | ---------: | ----: | -----: | ---------: | ------------------: | -------------------------: |
| Mooney, Prince George |     23,444 |  100% |  3.3 h |      7.2 h |              11.0 h |                     45.2 h |
| Gaffney, Mackenzie    |     51,610 | 82.4% |  6.3 h |     14.9 h |              23.1 h |                     96.8 h |
| RV, Prince George     |    107,973 | 58.6% | 12.7 h |     30.7 h |              47.8 h |                    201.3 h |

These forecasts cover the public index footprint only. Gaffney has about 11,058 ha without indexed data. An illustrative same-density extension over all 62,668 ha would take about 28.1 h at 10% or 117.5 h on the full shortlist if matching data became available. The model assumes one read per input, reused buffers, bounded raster partitions and one persistent model. Processing each 20 ha block by re-reading its whole source would be much slower. The pilot script is designed for compact blocks. It cannot ingest a large regional extent in a single call.

For Mooney the 10% setting adds 3.8 h to CPU review, saving 34.1 h versus the entire shortlist. For Gaffney it adds 8.2 h and saves 73.7 h. Calibrating separately on each Gaffney trial gives 7.5–13.3 h for Mooney and 15.3–28.1 h for Gaffney at 10%. These are sensitivity scenarios. Neither range is a confidence interval. Extrapolating only the denser, more fragmented Wansa trial gives 15.2 h and 32.4 h respectively.

### How the planner works

- Use the [12 December BCTS boundaries and public data index](lidar-bcts-planning.md). Of 671 named areas grouped by business area and field team, 408 have overlap and 263 have no time estimate. Shared files and overlapping polygons prevent adding individual rows to get a provincial total.
- At 379.81 Mbps, download seconds equal decimal GB times 8,000 divided by Mbps. Mooney has 150 files, 103.46 GB and 16.001 billion returns. Gaffney has 285 files, 158.58 GB and 24.974 billion returns. These counts include the 20 m margin and use LAS headers and HTTP content ranges. Other forecast areas use the 156-file business area sample for byte and return estimates.
- Pool the three Gaffney trials. Charge 0.2051 s per million whole-file returns for reading, 0.1292 s per indexed hectare for terrain and canopy, and either 0.1482 s/ha for the grid or 0.7490 s/ha for the complete CPU review.
- Count intersecting 100 m squares in UTM zone 10 for Wansa H (66), Mooney (24,441), Gaffney (52,746) and RV (109,960). Other areas use one square per indexed hectare as a compact-area approximation. For forecasts, round 55/60 of squares to obtain flagged squares. Charge 0.54 s to load the model once and 6.0935 s per selected square, rounding up the selected count. Wansa uses its own measurements. Changing the review fraction in the workbook updates all totals.
- The benchmark ends at local compressed point labels and terrain and canopy GeoTIFFs. Matching retained point ownership does not establish unique tree identities across cores. Cross-boundary tree reconciliation, full FAIB products, species modelling, manual review, field validation, infrastructure setup and publication are outside these totals.

## Repeat the benchmark

Use Python 3.12 with the LiDAR requirements and optional ONNX Runtime 1.32.0. Provide a polygon WKT in BC Albers (EPSG 3005) and distinct classified EPSG 3157 LAZ files in the same vertical datum. Wansa used map keys 093G080321 and 093G080323. The filter excludes withheld points and classes 7 and 18. It uses ground class 2, 0.5 m cell minima, nearest filling, Gaussian smoothing and bilinear normalization. The grid runs on each buffered 140 m square. Only competing peaks inside the 100 m core and the operating polygon spend a review slot.

From the LiDAR scripts directory, supply a new output directory for each trial and the unquantized encoder, decoder and matching data files from [SAM 2.1 Tiny ONNX](https://huggingface.co/onnx-community/sam2.1-hiera-tiny-ONNX).

```sh
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 RAYON_NUM_THREADS=3
python benchmark_operating_area.py area.wkt trial-10 input1.laz input2.laz \
  --workers 4 --sam ./onnx --sam-fraction 0.10
python benchmark_operating_area.py area.wkt trial-all input1.laz input2.laz \
  --workers 4 --sam ./onnx --control
python -m unittest test_operating_area test_selective_crown_review test_section_sam test_selective_inventory
```

Omit the model arguments for a CPU-only comparison. The command times alternatives on the same normalized source. Read `timing.json` for each local total and the separate audit, then add transfer if needed. The command wall clock includes comparison passes. The public [BCTS polygons](https://catalogue.data.gov.bc.ca/dataset/bcts-operating-areas) and [LidarBC index](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer/4) supply the geographic inputs. Input URLs and block origins appear in the companion timing evidence.
