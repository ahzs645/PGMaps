# Stem measurements, estimates and field checks

PGMaps can compare diameter models, inspect returns near breast height and measure lower-stem shape where point coverage permits. The saved airborne examples support diameter **estimates**. They do not establish a measured lean, a failure probability or whether a tree is safe.

## Read the map

1. Open [the saved comparison](/dev/lidar/inventory/?stems=1) or choose **Stems** in [Tree inventory](lidar-tree-inventory.md). The comparison link includes all processed cores and starts at a crown with a changed H/D flag when available. A core, polygon, method or filter changes the population used in the counters.
2. In **Colour**, compare diameter or H/D side by side. Pan or zoom either map. Select the same crown in both panes by clicking either outline. Blue on the difference map means the alternative DBH is smaller than Jucker, orange or red means larger. Grey indicates unavailable evidence. The change is a model comparison at one survey date.
3. Choose **Changed at H/D 100** in the stem list, then pick a row, or use **Next change**. Inspect the source, both H/D values and the observation prompts. **Review queue** also visits high ratios with limited evidence and field concerns. The comparison uses unrounded values.
4. Choose **Check original returns**. Each saved point core is read once for all available detectors in a worker. Use the return-count layer and **Diameter and section evidence** to distinguish a lack of points from weak or unassigned geometry. Missing lean, sweep and curvature remain blank.
5. For [a property](../lidar-property-inventory.md), run the inventory then choose **Compare stems**. The linked views share selection. Surface and canopy grids have no individual stem sections. Satellite-estimated canopy adds uncertainty to all estimates.

The default saved inventory uses Jucker, including any selected DBH multiplier. Property stock already uses the BC crown model. Neither importing points nor changing the comparison layer alters the stock equations, log schedules or hybrid totals. As in the existing saved review workflow, entering a DBH explicitly replaces the saved inventory estimate. A property observation affects only its comparison.

## Results on the saved data

Run `339279edbc1bb1ea` covers seven selected 50 m cores in tile 093G086, Prince George, July 2024. The 607,489 unique original returns support 13 alternative detection runs with 3,924 candidate rows. Different methods may describe the same trees and some cover fewer cores. Never sum their counts to estimate a population. The three 9 ha properties below are separate examples. All runs used default settings without field overrides.

| Area and method | Candidates | Paired | Median BC − Jucker, cm | Jucker H/D ≥100 | BC H/D ≥100 | Changed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Prince George, ForestTools reference | 360 | 239 | −2.924 | 8 | 2 | 6 |
| Prince George, ForAINet | 407 | 223 | −1.990 | 38 | 4 | 34 |
| Prince George, SegmentAnyTree | 763 | 402 | −1.017 | 105 | 18 | 87 |
| Quesnel | 1,821 | 1,806 | +1.305 | 843 | 310 | 533 |
| Thompson | 3,842 | 3,835 | +0.908 | 1,605 | 330 | 1,275 |
| Omineca | 4,658 | 4,647 | +2.403 | 2,943 | 920 | 2,023 |

Both H/D columns and the median use only crowns with both supported estimates. Of the 360 reference candidates, 281 have a supported Jucker estimate and 10 of those reach 100. Two of the ten lack a paired BC estimate. The default queue therefore has two high ratios on both models and eight diameter checks. A height-only curve reaches 100 on 26 of the 239 pairs. Fewer triggers cannot establish which model is more accurate.

| Core and label | Height, m | Jucker, cm | BC crown, cm | Jucker H/D | BC H/D |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4-12 / 94 | 30.93 | 28.73 | 33.94 | 107.67 | 91.12 |
| 4-12 / 101 | 30.93 | 29.54 | 34.18 | 104.71 | 90.50 |
| 7-25 / 44 | 24.00 | 23.40 | 26.38 | 102.57 | 90.99 |
| 7-25 / 55 | 25.31 | 22.15 | 27.14 | 114.25 | 93.24 |
| 14-6 / 66 | 16.45 | 16.20 | 17.84 | 101.57 | 92.20 |
| 14-6 / 70 | 12.62 | 12.62 | 13.59 | 100.03 | 92.86 |

These are canopy detections. Confirm the identity and number of physical stems near each apex before recording measurements. Include missed trees and a sample of unflagged crowns when validating field performance.

## Diameter evidence

- The reference is [Jucker et al. equation 6](https://pmc.ncbi.nlm.nih.gov/articles/PMC6849852/) with equivalent-area crown diameter. The screen requires height 1.3–72.5 m, width 0.1–41 m and DBH 1–293 cm. The underlying stock export retains its original range handling.
- The [BC property fit](../../src/pages/dev-lidar/inventory/property/model.ts) uses log height, log equivalent crown diameter and a retransformation factor. The comparison checks the training ranges of height and crown area stored in the model. Clipped crowns, excluded candidates, unresolved splits and merges, and invalid heights suppress inferred dimensions.
- The alternative uses entered DBH first, then a supported horizontal section at 1.3 m, a height curve for a reviewed species, then BC height and crown. A leading species from a VRI polygon cannot provide an individual species observation. The pooled height-only fit is displayed separately. The model tests independently refit the curves on 7,745 BC stems. A species fit requires at least 30 training stems and stays within the recorded heights.
- No matched Prince George field DBHs were supplied. An earlier leave-one-plot-out check on the BC donor archive gave mean absolute errors of 3.69 cm for height alone and 3.45 cm with known species. These are checks of the height curves on donor plots. They do not validate the crown model on the mapped sample.

## How stem geometry qualifies

For the saved clouds, point membership is restricted by core and candidate. ForAINet uses semantic stem class 2 within its instance. LAS classification 2 means ground. Other 3D methods use their instance membership. Counts under 2D footprints include understory and possibly other trees. Those counts can show where to look but cannot produce a stem fit. Across 407 ForAINet candidates, 398 had zero predicted stem returns at 1.15–1.45 m, eight had one, and one had two. No saved method qualified for a direct diameter or lower axis.

For a known individual, open **Match a dense scan**. Provide an isolated, height-normalized LAS or LAZ, or a CSV with the exact header `x_m,y_m,height_m`. Coordinates must be in metres, positive east and north, with Z above the stem base. Confirm the survey, stem and orientation yourself. Ground, noise and withheld LAS points are ignored. A saved multi-stem CSV can use `id,x_m,y_m,height_m` with full run-scoped IDs from the export. Property keys can repeat on other rasters, so match a single selected crown at a time.

The import stays in the browser. Use CSV files below 24 MB, isolated LAS or LAZ up to 20 m across and two million points, and at most 300,000 distinct lower-stem samples. Crop the stem before import. The tool does not register an arbitrary tile or infer terrain from the lowest point.

- The [section fitter](../../src/pages/dev-lidar/inventory/stems/sections.ts) tests 10 and 15 cm thick horizontal slices independently. Deterministic three-point consensus plus circle refinement requires a radius from 3 to 50 cm, at least 12 inliers, a strict majority within 15 mm, nine of 16 occupied sectors, a shortest enclosing arc over 180° and median residual at most 8 mm. The two fits must agree within 2 cm in centre and 1 cm in radius.
- DBH requires stable 1.0, 1.3 and 1.5 m sections, coherent radii and centres, and a middle centre within 3 cm of the interpolated position. Horizontal section diameter can differ from a field tape perpendicular to a leaning stem. Base errors, forks and non-circular trunks also matter.
- Lower lean uses the angle from vertical of the 1–6 m chord. At least nine of 11 half-metre levels must pass, including both ends, with no gap above 1 m. Consecutive centres can move at most 0.6 m per vertical metre. Radius changes are limited to 1.5 cm plus 2.5 cm per vertical metre. These gates can omit strongly leaning or irregular trees. Bearing is clockwise from grid north and requires at least 5 cm of displacement.
- Sweep is maximum horizontal departure from the chord in cm. Midpoint curvature in inverse metres uses a quadratic centreline at 3.5 m. These are experimental lower-stem measures. They say nothing about the upper trunk, when a lean developed or wood strength.

An external cross-check used the [TreeLS pine and spruce examples](https://github.com/tiagodc/TreeLS/tree/bf622717ec06ef22367da1254e7049bde8733b4f/inst/extdata), with the supplied Z and points within 0.5 m of the origin. On the pine the fitter returned 25.30 cm, 0.31° lean, 1.83 cm sweep and 0.00615 per metre curvature. An independent 10 cm [Dendromatics](https://github.com/3DFin/dendromatics) section run on this example gave 25.28 cm and 0.32° using the same chord convention. The spruce had only four stable half-metre sections and the fitter withheld both dimensions. Agreement on one example is a software check. Those scans have no geographic match to the PGMaps candidates.

## Failure review and field use

The [TreeDetect processing guide](https://docs.treedetect.com/how-treedetect-works/processing/) and [report](https://docs.treedetect.com/how-treedetect-works/report/) describe measurements and review screens. PGMaps uses its own implementation. H/D is `100 × height_m / DBH_cm`. A ratio of at least 100, or a supported lower lean above 10°, prompts review. A disagreement at 100 or a trigger from only one available model prompts diameter verification. These cutoffs are exploratory. The screen gives priority to observed recent lean, root or soil movement and visible damage, especially with a reported exposed person or asset. Unchecked signs remain unknown.

The [BC dangerous tree handbook, page 47](https://www2.gov.bc.ca/assets/gov/environment/plants-animals-and-ecosystems/wildlife-wildlife-habitat/wildlife-trees/forest_activities_handbook-april_2022.pdf#page=63) distinguishes recent and established lean. Sweep by itself cannot diagnose soundness. [ForestGALES](https://www.forestresearch.gov.uk/tools-and-resources/fthr/forestgales/how-forest-gales-works/) models wind loading and resistance. In one [published comparison](https://doi.org/10.5683/SP2/WZIKSR) of 134 modelled trees, H/D ≥100 identified two of the 14 lowest critical speeds with one setting and zero with another. Those model outputs cannot validate observed failure. A probability would require site exposure, condition, loading, anchorage, dated failures and non-failures with a defined time horizon and independent validation. A qualified assessor must evaluate actual hazards and targets. No map class certifies safety or prescribes removal.

## Repeat and export

After the repository setup and LiDAR data preparation, run from the repository root with a new output directory.

```sh
npx tsx scripts/lidar/check_stems.ts /tmp/pgmaps-stem-comparison
npx vitest run src/pages/dev-lidar/inventory --testTimeout=30000
npx playwright test tests/e2e/lidar-stems.spec.ts --workers=1
```

The script verifies original IDs, run and source hashes, counts, stock invariance and the property equation. It writes comparison metadata, all saved candidates, the six changed reference rows, a GeoJSON per method and one per example property. The browser tests require the LiDAR inputs. For the local data preparation see [the analysis workflows](lidar-analysis-workflows.md).

Tree CSV and GeoJSON include both diameters, difference, H/D values, evidence, reasons for withholding, fit diagnostics, geometry and prompts. Property downloads add the comparison to crown and treetop outputs and the definitions to run metadata. Missing numerical values stay null or empty. Saved inventory reviews persist by run in this browser and can be exported. Matched scans are transient and the property workspace clears its evidence on a new run. Download results before leaving.
