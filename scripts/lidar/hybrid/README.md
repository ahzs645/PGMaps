# Hybrid inventory research

Use a separate working directory containing local inputs. No research data or plot coordinates are installed with the app. This is a batch scenario and a local review view under /dev/lidar/inventory/. It is separate from estimates offered as best available timber volume.

## Batch

Prepare the repository and its dependencies as usual, including npm run ci:prepare. Set PGMAPS to the absolute root of the checkout. Run the following in a new folder with Python 3.12.

    python -m pip install -r "$PGMAPS/scripts/lidar/hybrid/requirements.txt"
    python "$PGMAPS/scripts/lidar/hybrid/prepare.py"
    python "$PGMAPS/scripts/lidar/hybrid/inventory.py"
    python "$PGMAPS/scripts/lidar/hybrid/verify.py"

The first script pairs BC permanent plots with FAIB 1 m canopy products. Skip it when using the separately supplied, de-identified research example with local pairs.csv, field.csv and crops. For a fresh calibration use BC_PSP for the directory of faib_header, faib_plot_header, faib_sample_byvisit and faib_tree_detail CSVs and BC_INDEX for the FAIB distribution shapefile zip (EPSG:3153 with status, startdate, enddate and objstore). The public field compilation and data dictionary are at https://www.for.gov.bc.ca/ftp/HTS/external/!publish/ground_plot_compilations/psp/ . Check source versions. Do not mix cached visits or numeric example keys with raw sites.

For application supply inputs/chm.tif (single-band normalized metre heights, 1 m square north-up pixels, EPSG:3153, at least 14 m context on each side) and inputs/source.json with bounds [west,south,east,north] and bec such as SBS. inputs/vri.geojson holds non-overlapping WGS84 Polygon features with numeric stand, leading species code, and mix such as PLI 70% / SX 30%. Optionally supply inputs/boundary.geojson as a polygon collection. Use a single BEC zone. Inspect unsupported species, acquisition dates, edge slivers and hectares. The pilot expects full coverage of the example's sorts, unit plot weights and at least four training visits per fold. Mask unsupported land. Multipart intersections need splitting before clustering. Do not use arbitrary LAZ or differently resolved rasters as height inputs.

## Expanded calibration

With the separately supplied BC replay archive, set REPLAY to the absolute path of its extracted root. Use the current checkout directly. Skip the historical patch and the older runner in the archive. Run in an empty working directory to keep the original tables intact.

    HY="$PGMAPS/scripts/lidar/hybrid"
    cp -R "$REPLAY/map/inputs" inputs
    python "$HY/inventory.py" --calibration "$REPLAY"
    python "$HY/verify.py"
    python "$HY/suppressed.py" "$REPLAY/out/plot_folds.csv" results
    python "$HY/retention.py" "$REPLAY" results

This mode checks donor totals in map/donors.csv against map/list.csv, filters the links in out/candidate_folds.csv for diameter calibration and uses the Forest method. The 160 randomized trees give each training plot in the target leaf equal weight within that leaf. The final donor weight is the average over trees. The expanded example has 130 plots. The separate suppression and retention comparisons do not replace the map estimates. Use [the field guide](validation.md) for new independent survey, imagery and mill measurements. [Crown review](../crown-review.md) and [registration](../tree-registration.md) are opt-in and use separate controls.

## Research checks

For northern BC, start with [public field positions, manual crown IDs and multispectral imagery](bc-expedition.md). It includes a local interactive comparison, an optional Sentinel-2 experiment for the expanded plots and separate evaluations of species, composition and candidate identity.

For the two public benchmarks, set PAIRS to the extracted 01_tree_pairs directory from [McGlade](https://doi.org/10.5281/zenodo.14903035) and TRAIN to the train directory of [IDTReeS 2020 v2](https://doi.org/10.5281/zenodo.3934932).

    python "$HY/../crown_identity.py" "$PAIRS" results
    python "$HY/crown_species.py" "$TRAIN" results
    (cd "$HY" && python -m unittest test_field && python validation.py test)

- In Malcolm Knapp Research Forest, 107 of 110 known pairs matched by apex and 109 by whole-crown median at 2 m with height screening. Both acquisitions already contained the same 110 delineated crowns. The archive's stem lines are estimates. Neither a complete stem census nor surveyed trunk truth was available.
- On 1,001 field-labelled US crowns in 58 spatial groups, the five-fold accuracy was 46.35% with 1 m RGB, 46.55% with 10 cm RGB and 53.35% with 1 m spectra, all with canopy features. The paired group bootstrap interval for the RGB change spanned zero. The spectral model's macro F1 was only 0.128. Validate locally before assigning BC species.
- On 101 plots from groups outside the original pilot, suppressed-stem mean absolute error was 57.51 stems/ha for the hybrid and 48.46 for canopy Poisson regression. The lower-error canopy log model undercounted by 28.71 stems/ha on average. These results informed model selection, so a fresh evaluation is needed.
- In six folds grouped by timber supply area, calibrated net volume averaged 0.0356 m³ absolute error per tree against VOL_NTWB across 72,049 supported BC records. Field dimensions were supplied. The comparison shares volume conventions and measures agreement with compiled cruise values. Paid volume, trim and residual in the log ledger are simulations.

## Outputs and checks

Use Open hybrid inventory to read outputs/PGMaps.inventory.json, a pgmaps-hybrid-1 object with cells and stands arrays of WGS84 polygon features. Local reads use the tool's runtime. The component owns map selection and display choices. The reader checks extents, membership, units and arithmetic. The producer verifies topology. This format is limited to 12 MB and 10,000 cells. Keep the data folder with the package for the class, cohort, candidate, log, per-fold and validation tables.

The original pilot fits four nearest plots in standardized feature space. The Structure model multiplies cover above 10 m by 2, P95 by 1.5 and crown descriptors by 0.25. Each neighbour's weight is proportional to 1/(distance + 0.05)². Both modes expand live standing stems above 10 m by weight, plot area and valid target hectares. SPH_MERCH uses positive VOL_MER within this population. VOL_DWB supplies net volume. Unlinked stems are based on a one-to-one 2 m proximity test. Neither missing stems nor predicted species have invented locations. Field donor classes, VRI context and detected crowns remain separate.

Density error is checked by spatial groups, with unweighted and weighted area-only baselines. Evaluate the sensitivity to spatial matching in matching-controls.csv. A positive gap is not a suppressed stem count. Reject unverified transfer for operational uses, particularly when outside is true. Top height uses the largest 100 diameters/ha. Volume optimization uses the existing FAIBBase taper and sample product rates in bucking.ts. Review estimated prices, grades, defects and exclusions before drawing conclusions. Compare connected stands with VRI on common cells. Exclude roads, water and reserves externally before operational use. The settings implement an independent interpretation of Craig Robinson's 2019 presentation, pages 26–29 and 34–50.
