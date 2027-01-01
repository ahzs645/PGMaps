---
name: pgmaps-lidar-trees
description: Detect or rank individual treetops, grow crowns, find the tallest tree citywide or within a selection, compare species and conifer or deciduous evidence, assess gaps and forest structure, or validate segmentation and species models in PGMaps.
---

# Individual trees and forest structure

Read the [trial instructions](../../../scripts/lidar/pavics-pilot/treetops/README.md), [method comparison](../../../docs/research/prince-george-treetops-2026-12-20.md) and [ledger](../../../docs/research/lidar-analysis-workflows.md). Keep model execution on PAVICS within its shared CPU allowance. Use an authorized remote GPU only for a scoped comparison. Use the results skill for an existing atlas. For live or dead trees, City photos, or conifer and broadleaf from leaf-off LiDAR, use the [tree health skill](../pgmaps-tree-health/SKILL.md).

## Choose the cheapest sufficient input

- For a count or tallest tree, first look for a verified selected/treetops.parquet, its matching labels.tif and peak mask, or the compiled atlas. Read coordinates at 1 m cell centres. Never join IDs between settings. Compare municipal points with the municipal boundary, not the rectangular raster extent.
- For a new canopy run follow the README in a fresh working directory. Run the Rust tests and check.py before the reference, field, maps, accuracy, species and export stages. Repeat check.py with the city root. Preserve the 5 m fixed disk baseline. The PG choice is a 3 m minimum with variable radius and exclusions. Repeat geographic selection for a new area. Mask value 2 is incomplete support. Zero crown label is unassigned. Verify every seed ID, pixel area and exported coordinate after reopening.
- For gaps, fixed peaks or TRI use the [paired screen](../../../scripts/lidar/pavics-pilot/README.md). Exclude open patches touching missing support. Report the minimum height, area and neighbourhood definition. A peak is a candidate, a gap is a low-canopy patch and TRI measures terrain. None alone establishes a stem count, harvest or volume.

## Rank and identify

For [citywide model suggestions](../../../docs/research/prince-george-species-2026-12-20.md), use the separate species and group scores. Report the score cutoff, qualifying peaks, geographic coverage and held-out matches for the requested label. Scores are uncalibrated. Treat unrepresented forest species, extreme peaks and classes with no successful held-out examples as unresolved. Keep the original five-species trial distinct from this run.

1. Fix the scope before zooming. Select peak centres within the requested polygon in the grid CRS. For atlas rectangles use Count area. Filter valid heights first, order by height descending and crown ID ascending at the stated precision. Include ties, runner-up candidates, coordinates, support and evidence source. Retain the original scope after jumping. For extremes inspect neighbouring CHM and BEM, nearby structures, return profiles and imagery or field evidence. Flag unresolved objects.
2. Separate municipal names, held-out guesses and stand context. A City link requires a unique eligible record within 2.5 m. A matched location can still be the wrong crown. Exclude missing heights and missing names from named ranks. Group by recorded genus. Larch belongs in conifer and deciduous queries. Keep broadleaf distinct. Report the eligible count and any missing coverage. Never infer individual names from VRI, BEC or a nearby plot.
3. For trial predictions join held_out.csv by apex_cell = row × raster width + column using the matching full grid. Require a unique linked peak and reference agreement. Compare Extra Trees, the linear classifier, the group prediction and the seasonal alternative separately. Retain review and group-only decisions. Report coverage alongside accuracy for any abstaining rule.
4. For new models, split by geography before fitting or feature selection. Use shifted matches as a chance control. Benchmark CHM, return profiles, flight-normalized intensity, BEC and seasonal imagery on the same cohort. Absolute intensity needs independent flight validation. Exclude reference fields from predictors. Use new spatial holdouts before extrapolating beyond the five urban species. Preserve fold identifiers and per-tree predictions privately.
5. Test difficult overlapping crowns on padded raw clouds. Compare the same interior, masks and one-to-one matching distances with the grid detector. Keep GPU-only additions and disputed links separate. Instance detection alone supplies no species.
