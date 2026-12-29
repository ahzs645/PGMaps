# PGMaps LiDAR processing, CPU measurements and FAIB alignment

11 December 2026 · BC mapsheet `093G086444` · 13 July 2024 acquisition

**Keep the current map on the optimized CPU path.** The main analysis took 42% less elapsed time with identical local output data. The [multicore and Hugging Face GPU tests](lidar-compute-benchmarks.md) measure the other workloads separately. The [regional follow-up](lidar-faib-regional.md) implements a separate point-normalized product and compares it with three completed provincial sheets.

## What runs where

```mermaid
flowchart TD
    A["Verified LAZ · 84,608,005 returns"] --> B["Entwine · complete EPT cloud"]
    B --> C["WebGL viewer · 750,000 point display budget"]
    A --> D["CPU pass 1 · 1 m ground means and surface maxima"]
    D --> E["Supported terrain, heights, roofs and crowns"]
    E --> F["CPU pass 2 · normalized return profiles and cover"]
    F --> G["GeoLibre checks and publication"]
    G --> H["Map previews and native downloads"]
    G --> I["Separate snapshot generators"]
    A --> I
    A --> J["Optional neural comparisons · 50 m cores and 16 m halos"]
    K["Local LAS or LAZ files"] --> L["Restoration worker · terrain then metrics"]
```

- [Batch analysis](../../scripts/lidar/run.py) runs outside the browser. The [viewer](../lidar-viewer.md) streams points independently. Reducing the display budget would not accelerate the analysis.
- [Forestry plots](../../scripts/lidar/forestry.py) read original returns again when regenerating snapshots. Their roof exclusion, eligibility mask and 50 m plot statistics differ from the tile summary. The [BC volume workspace](lidar-forest-volume.md) integrates inventory density over intersected hectares. It has no local field calibration for LiDAR volume.
- [Road restoration](../lidar-road-restoration.md) processes uploaded data locally in a worker. Its limited gap filling, bilinear normalization and 0.5 m cover threshold serve a separate use case. The optional PEM metrics use a 2 m cutoff. The batch changes do not change browser analysis.
- [SegmentAnyTree and ForAINet](lidar-full-tile-comparison.md) have their own CPU inference pipeline. The historical 24–30 hour estimate applied to two experimental full runs. It is not a measured duration for the map build.

## What changed on the CPU

A baseline profile of [process.py](../../scripts/lidar/process.py) spent 19.30 s in LAZ decompression and 11.54 s in indexed NumPy updates, out of 56.79 s inside the main function. The optimized version decodes only XY, returns, Z, classification and flags. It skips unused minima and counts, updates the float32 surface with matching input precision, bins return heights directly, computes roof statistics within component bounds and reuses the 3 m treetop search. Ground sums and point normalization retain double precision. The ground TIN jitter, millimetre rounding, exclusion masks, source checksum and two-million-point chunk boundaries are unchanged.

| Measure | Original | Optimized |
| --- | ---: | ---: |
| Elapsed time for three full runs (s) | 54.70, 53.73, 54.63 | 31.54, 31.75, 33.30 |
| Median elapsed time | 54.63 s | 31.75 s |
| Median user + system CPU time | 105.00 s | 63.43 s |
| Median peak resident memory | 789.3 MiB | 763.7 MiB |
| Median throughput, counting each source point once | 1.55 M/s | 2.66 M/s |

Three alternating pairs of fresh Python processes read the same local file with warm filesystem caches. Linux on AMD EPYC 9V74, four CPU equivalents, 16 GiB limit, Python 3.12.14, pinned scientific requirements, lazrs 0.8.2. Wall time includes interpreter startup, SHA verification, both passes and writes through the intermediate grids. It excludes download, EPT, GeoLibre, publishing, snapshots, browser work and neural inference. The profiler ran separately. Timings on other hosts will vary.

Each pair matched SHA-256 for five GeoTIFFs, two GeoJSONs, the surface LAS and the NPZ. Only `processing_seconds` differed in the summary. The complete runner also produced 21 validated files. Published inputs matched the checked-in roof, workflow, forestry, heatmap, species and tree snapshots. Counts remained 16,136 crown candidates and 178 roof-like patches. The previously documented GeoLibre WASI segmentation experiment still cannot create its thread pool. The displayed crown regions come from the watershed.

## Initial compute options

The [regional follow-up](lidar-faib-regional.md) reports subsequent measurements for these proposals.

| Workload | Next experiment | How to decide |
| --- | --- | --- |
| Current batch | Keep selective streaming. On a cold deploy, download and verify the LAZ once for both EPT and analysis. If decoding still dominates, benchmark caching cell IDs, raw Z and flags between passes on local SSD. | Count download, disk and memory costs. Maintain chunk order for the residual sample. Compare every output hash. |
| Several sheets | Start with two workers × two decoder threads or four workers × one decoder thread on a four-core host. Test real adjacent sheets with a shared, verified source manifest. | Compare ha/min, peak total RAM and seam differences. Process buffered cores, publish only uniquely owned cells. The existing runner is pinned to one source. |
| Tree networks on NVIDIA | Extend the [paired T4 crop test](lidar-compute-benchmarks.md#tree-segmentation) to the full-window adapter. Start in FP32 with one model per GPU. Preserve CPU sampling and clustering as a reference. | Run the same 72 windows from chunk `27-6`. Synchronize GPU timings, include transfers and clustering, record VRAM and points/s. Verify identical sample IDs, coordinate joins, coverage, class agreement, matched-instance overlap and boundary splits. Use distinct run directories and device/version fingerprints. |
| Larger raster workloads | Keep grids on the GPU across thresholds when enough operations share the data. The measured T4 savings for one 2 m cover layer were under 0.1 s. Retain CPU LAZ decoding and a deterministic terrain reference. | Include both transfer directions. Check masks, heights at thresholds, peaks, ties and seams. Changing reduction order can change crown membership. |
| Browser restoration | Time LAZ decode, point callbacks and grid updates separately. First try batched WASM processing. Consider WebGPU for supported raster operations with a CPU fallback. | Track elapsed time, worker memory and cancellation on desktop and mobile. Compare all exported samples and missing masks with the [existing validator](../../scripts/lidar/validate_browser_restoration.py). |

The local machine exposed no GPU. The separate GPU tests used Hugging Face Jobs. The [full-tile adapter](../../scripts/lidar/pointgroup_full_runtime.py) defaults to CPU and now accepts an explicit CUDA device and the [recorded sparse dependencies](lidar-pointgroup-cpu-results.md) were CPU builds. The existing OpenBLAS pilot took 88.2 s for SegmentAnyTree and 102.6 s for ForAINet on one chunk. Use the newer paired measurements on the same GPU host for device comparisons.

## Which FAIB target applies?

BC's [Forest Analysis and Inventory Branch LiDAR program](https://www2.gov.bc.ca/gov/content/industry/forestry/managing-our-forest-resources/forest-inventory/forest-cover-inventories/light-detection-and-ranging) publishes two relevant specifications. The [provincial forest information products v4.0, August 2026](https://nrs.objectstore.gov.bc.ca/pfifor/Provincial_Lidar_Forest_Information_Product_Specifications.pdf?nochache=1) define the terrain, canopy, treetop and structure inputs. The [LEFI delivery specifications v2.1.4, May 2025](https://www2.gov.bc.ca/assets/gov/farming-natural-resources-and-industry/forestry/stewardship/forest-analysis-inventory/lidar_efi_product_delivery_specifications_june2025.pdf) govern inventory updates, modelling and validation.

### Source and height checks

The [provincial index ZIP](https://nrs.objectstore.gov.bc.ca/sihgte/FAIB_ProvLidarForestProduct_Distribution/FAIB_LIDAR_FOREST_INFORMATION_PRODUCT_INDEX.zip?nochache=1) dated 11 December 2026 listed the exact filename with status `analysis_ready` and an empty `objstore` field. There was no official product link for a direct comparison. The [audit script](../../scripts/lidar/audit_faib.py) reads the source, the published PGMaps outputs and the index without editing them.

- **Header and angles.** LAS 1.4 format 6, global encoding 17, EPSG 3157 with CGVD2013 (EPSG 6647), six distinct point source IDs, maximum absolute scan angle 29.946°, zero returns beyond ±30°. IDs alone cannot establish flightline alignment or sidelap.
- **Density screen.** The provincial sheet polygon was transformed to the native grid. The denominator includes 2,283,893 one-metre cell centres, including empty cells. Last returns exclude withheld and noise classes 7/18. Removing class 12 and overlap flags gave 17.652/m² on average, with 7.565% below 8/m² and 5,583 empty cells. Keeping class 12 gave 17.939/m², with 36.556% below 13.2/m². Appendix 2 specifies ≥8/m² excluding sidelap, >13.2/m² with sidelap and at most 5% of area outside specification. **Investigate spatial coverage.** GeoBC identifies class 12 as high scan angles on this acquisition. Sidelap remains unresolved. Confirm the applicable density method, low-reflectance exclusions, voids, scan clipping, flightline overlap and alignment before making a compliance judgement.
- **Slope screen.** The current slope raster has 160 cells above 70°. Thirteen current treetop candidates fall within 4 m of those cells by Euclidean cell-centre distance. The audit lists them for review. This is a preliminary screen on the current terrain. Transmission lines and a buffered bare earth model still need checking.
- **One-hectare experiment.** On the existing GeoLibre plot, UTM [512700, 5971550, 512800, 5971650], a 20 m buffer supplies ground context. The pilot averages coincident class 2 heights, triangulates ground points, subtracts ground at each class 1 XY, clamps negatives to zero and then takes 1 m maxima. It leaves ground-only cells and points outside the hull unsupported. The current method includes class 2 in the surface and subtracts one ground value per cell. Both grids stay in EPSG 3157 so cells align. The pilot had 9,982 supported cells versus 9,991 current. Across 9,982 shared cells, median absolute change was **0.065 m**, P95 **0.233 m**, and **15 cells** differed by more than 0.5 m. Mean signed change was +0.004 m. The pilot maximum was 37.06 m before any upper cutoff. This plot measures method disagreement. It provides no independent accuracy estimate or evidence about tile seams.

### Original product plan

| Milestone | Current PGMaps | Next implementation and checks |
| --- | --- | --- |
| Source and geometry, §§2–4 and Appendix 2 | One UTM tile, excluded classes 7/12/18 and withheld points. No neighbouring tiles. | Acquire surrounding returns, verify classification, duplicates, density and alignment. Transform XY into NAD83(CSRS) BC Albers EPSG 3153 and preserve the vertical reference. Use 1,000 m cores on the (0,0) lattice with 20 m context. Trim buffers on output. Inspect hillshades at several azimuths, slope and height anomalies, including the 4 m steep-slope zone. Check uncapped heights before setting an upper cutoff. Document manual review of at least 10% of randomly sampled tiles. |
| First deliverable, §5.1 | 1 m ground means with bounded, coarsened TIN gap filling. Separate terrain and surface-minus-terrain TIFFs. Fixed 80 m screen. | Sample a buffered class 2 ground TIN at cell centres for the bare earth model (BEM). Normalize points before canopy maxima (CHM). Deliver BEM then CHM as two 1 m float32 bands in a lossless TIFF per provincial 1:2,500 sheet, following §5.1.3 naming. Check masks, common-cell differences by slope, edge strips and seams against a completed sheet from the same acquisition. |
| Individual Tree Database, §5.2 | Height and relief filters, 3 m peak spacing, roof exclusion and watershed regions ≥4 m². | Keep this as a separate layer. Test 3 × 3 local maxima on smoothed CHM, unsmoothed heights ≥4 m, steep terrain plus 4 m and mapped transmission lines within 20 m excluded. Export treetop points with CHM, BEM and DSM in a shapefile. Verify smoothing and plateau ties against a reference. |
| Canopy Structure Metrics, §5.3 | First returns above 2 m, six bands, 50 m exploratory plots and separate browser metrics. | Produce the 20 m, 60-band float32 stack on the provincial grid. Follow the class 1/3/4/5 filter and per-metric cutoffs. Preserve the first-return and all-return denominators at 1.3 m for bands 26 and 27. Include treetop statistics and vertical complexity. Verify band order, gap conventions, quantiles, empty cells and NoData against official examples. |

A practical first comparison uses two adjoining, completed sheets with the same acquisition, plus external buffer coverage. Compare each core run against a combined run and the official products. Report missing-mask disagreements, bias, median and P95 absolute change by slope and distance to seams. Confirm acceptance tolerances with FAIB. Keep the experimental products separate until reviewed.

### Inventory decisions

1. **Tier 1** targets leading-species stand height on existing VRI polygons. Use a cleaned, aligned CHM at ≤5 m and document the polygon estimator and Phase 1 QA. LEFI permits EPSG 3005 or 3153 here. The v4 provincial product specifically calls for 3153. Address age, site index and projection consistency for endorsement.
2. **Tier 2** adds area-based inventory models. Plan fixed-area CMI-L plots within ±3 years of the survey, at least 30 calibration samples per BEC stratum, approximately 10% ground QA, independent validation, 20 m predictions, polygon summaries and reporting. The [Québec example](lidar-forest-volume.md) cannot calibrate this BC tile. Do not convert candidate counts directly to timber volume.
3. **Tier 3** adds stand delineation and species composition with supporting calibration and validation. For provincial endorsement, agree the project implementation plan and independent post-project evaluation with the Province before starting the inventory project (LEFI §§2, 4–7).

## Reproduction

Use Python 3.12, [the pinned dependencies](../../scripts/lidar/requirements.txt), the [original LAZ](../lidar-viewer.md#source-and-audit) and the index ZIP linked above. The index changes over time. The ZIP used here had SHA-256 `7bf3c90234771233181d7faf1d2d7072020ea5487e8c199dea83503f088bef90`.

```bash
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 RAYON_NUM_THREADS=4
work=$(mktemp -d)
git show 73ba4128:scripts/lidar/process.py > "$work/original.py"
for run in 1 2 3; do
  time python "$work/original.py" --source "$LAZ" --output "$work/before"
  time python scripts/lidar/process.py --source "$LAZ" --output "$work/after"
  diff -rq -x summary.json "$work/before" "$work/after" || exit 1
  diff -I '"processing_seconds"' "$work/before/summary.json" "$work/after/summary.json" || exit 1
done
python scripts/lidar/run.py --source "$LAZ" --output "$work/products"
python scripts/lidar/validate.py --analysis "$work/products" --roof-inspection src/pages/dev-lidar/roofInspection.generated.json
python scripts/lidar/audit_faib.py --source "$LAZ" --analysis "$work/products" --index "$FAIB_INDEX_ZIP"
python -m unittest discover -s scripts/lidar -p 'test_processing.py'
python -m unittest discover -s scripts/lidar -p 'test_faib.py'
```

Use the CI-built artifacts for any snapshot regeneration. Avoid replacing checked-in snapshots with local files.
