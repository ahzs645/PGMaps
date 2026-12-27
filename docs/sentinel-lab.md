# Sentinel-2 Lab

Open **Dev → Sentinel-2 Lab** at `/dev/sentinel-lab`. Drag the divider to compare the two classifications. Switch to **Difference** to see cells flagged by one method alone. Select a pixel for its readings or choose **Draw area** and mark two corners. A rectangle includes both corner cells and snaps to the original 10 m grid. The sidebar and download cover that rectangle or the full study square, regardless of camera position.

## What the comparison shows

This is a local experiment inspired by [Donike et al.](https://doi.org/10.3390/geomatics6050097). It uses two adjoining 400 ha squares near Lytton, BC. The paper covers other scenes and models. This comparison measures how much a screening result changes. Independent labels would be needed to decide which result is more accurate.

For the town at dNBR ≥ 0.27, 392.32 ha are comparable. The original flags 195.62 ha and SEN2SRLite at 2.5 m flags 194.84 ha. The totals differ by just 0.78 ha, yet classifications differ over 12.33 ha because changes in opposite directions cancel. Check **Exclude water on both dates** before interpreting change. The original flags overlap 25.00 ha of that water mask. In the western square they overlap 3.99 ha out of 5.26 ha flagged.

- **Burn change** uses earlier minus later NBR, with NBR = (B08 − B12) / (B08 + B12). Thresholds run from 0.10 to 0.66 in steps of 0.01. Haze in the earlier scene, seasonal change, clearing, water and image displacement can affect the result.
- **Surface water** uses (B03 − B11) / (B03 + B11) on 7 September 2021. Thresholds run from −0.20 to 0.30 in steps of 0.01, starting at zero. One scene cannot establish flooding.
- The original uses B08 or B03 on the 10 m grid with nearest 20 m SWIR and scene classification. Only classes 4–7 are accepted on each required date. The optional burn mask excludes class 6 on both dates. Each comparison uses the same inclusive cutoff on valid pairs.
- The two [SEN2SRLite](https://huggingface.co/tacofoundation/SEN2SR/tree/main/SEN2SRLite/main) choices use the intermediate 10 m and final 2.5 m outputs from the ten-band SPAN model run offline. The bilinear control resamples bands to 2.5 m before calculating the index. The original 10 m decision covers all 16 corresponding fine cells. **Imagery** compares original RGB with final model RGB. **Dates** compares the two original observations.

## Sources and files

Contains modified Copernicus Sentinel data 2020, 2021. Sentinel-2B L2A, tile 10UEA, orbit 056, from Earth Search. The items are `S2B_10UEA_20200912_1_L2A` and `S2B_10UEA_20210907_1_L2A`. The experiment retains the delivered registration. The upper left corners in WGS 84 / UTM zone 10N (EPSG:32610) are (600840, 5566120) for town and (598840, 5566120) to the west.

The page reads the compact trial data from `public/data/sentinel-lab`. Each site's gzip-compressed JSON contains the original bands and scene classes as base64-encoded unsigned 16-bit grids, plus four WebP images. Each `{side}-{metric}{method}.f32.gz` contains one little-endian float32 grid, north to south, with missing values as NaN. The dimensions are 200 × 200 for `lite10` and 800 × 800 for `lite25` and `interp`. Context images span 10 × 6 km. Only the selected comparison is requested. Initial town data total about 3.05 MB, including the 2021 context image. Panning and changing thresholds reuse loaded data. Zoom is limited to 12.5–18 and constrained to the context bounds. See the [map loading check](map-layer-loading.md#sentinel-2-lab).

The ZIP contains a categorical GeoTIFF in EPSG:32610, a CSV with areas in hectares, a WGS 84 GeoJSON boundary and a key. Values are 0 for neither, 1 for original only, 2 for comparison only, 3 for both, 254 for excluded water and 255 for missing pairs (NoData). The tests in `src/pages/dev-sentinel-lab/analysis.test.ts` and `tests/e2e/sentinel-lab.spec.ts` exercise the calculations and browser workflows.
