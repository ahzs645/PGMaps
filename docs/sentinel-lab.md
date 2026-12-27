# Sentinel-2 Lab

Open **Dev → Sentinel-2 Lab** at `/dev/sentinel-lab`. Drag the divider to compare the two classifications. Switch to **Difference** to see cells flagged by one method alone. Select a pixel for its readings or choose **Draw area** and mark two corners. A rectangle includes both corner cells and snaps to the original 10 m grid. The sidebar and download cover that rectangle or the full study square, regardless of camera position.

## Rebuild the demo

The website ships the prepared Lytton files. Running the website only needs the [usual PGMaps web setup](../README.md#local-setup). For a fresh web checkout use Node 22, Git and npm.

```sh
git submodule update --init --recursive
npm run worldgen:checkout
npm ci
npm run dev
```

To regenerate the data, install [uv](https://docs.astral.sh/uv/getting-started/installation/) and run the following from the PGMaps root. The build script declares its Python dependencies. The tested environment used Python 3.12 and CPU PyTorch. It requires neither a GPU nor a Sentinel account.

```sh
npm run sentinel-lab:test
```

This downloads the two Earth Search items, crops the reflectance bands, scene classes and context from public Cloud Optimized GeoTIFFs, verifies the [pinned model loader and weights](../scripts/sentinel-lab/model-files.sha256) before loading them, runs inference and reconstructs all 16 web files. It checks the result against the packaged bands, decoded images, numerical grids and default classification masks, then runs the PGMaps analysis tests. It leaves the website files untouched. The [builder](../scripts/sentinel-lab/build.py) can also run without the web dependencies via `uv run --script scripts/sentinel-lab/build.py --check`.

The model comes from [this revision](https://huggingface.co/tacofoundation/SEN2SR/tree/469e9b3a049f9320ba66b3a39b9655dbd31480b3/SEN2SRLite/main). If verification fails, inspect the cached file and upstream revision before changing anything. Each site and date uses four 128 × 128 patches, with 14 native pixels removed from every edge. The fine output trims the equivalent 56 pixels. This uses real neighbouring observations and keeps the two grids aligned. The bilinear control interpolates reflectance at cell centres before computing the indices.

Each run writes `data/`, `areas.csv`, `manifest.json` and a copy of the configuration to `tmp/sentinel-lab/output/<slug>/`. The manifest records the model revision, dates, credit and output SHA-256 values. The CSV includes the original, intermediate, final and bilinear results for both squares and both metrics. Model assets and cropped scenes stay in `tmp/sentinel-lab/cache/`. The website build and deployment never run inference.

### Use a different study

Copy [study.json](../src/pages/dev-sentinel-lab/study.json) to a new file. Choose a different lowercase slug, place name, east and west labels, and observation note. Keep the file separate until you have reviewed the results.

- Set `before` and `after` to chronological [Earth Search Sentinel-2 L2A](https://earth-search.aws.element84.com/v1/collections/sentinel-2-l2a) item IDs from the same tile. Prefer matching orbits and similar seasons. Check the dates for haze and cloud. The builder requires harmonized reflectance and an aligned grid.
- Supply the WGS 84 UTM code for the BC site in `epsg` (32607–32611). Set `west` and `north` to the upper left of the **western** square in metres, each a multiple of 20. The east square starts 2,000 m to its right. The tile must cover the 10 × 6 km context, and all ten model bands must cover the 4,280 × 2,280 m input window.
- The [second example](../scripts/sentinel-lab/north-lytton.json) keeps the Lytton items and moves both squares 2 km north. At the default burn threshold the original flags 165.76 ha and the 2.5 m model flags 166.40 ha in the eastern square.

```sh
npm run sentinel-lab:build -- --study scripts/sentinel-lab/north-lytton.json
```

Inspect the CSV and configuration first. To switch the **local** website, run the command below in a clean checkout. It replaces the active configuration and corresponding web data after processing succeeds. It uses cached source windows from the first run. Keep a copy of the previous configuration to switch back using the same command. For a fully disconnected rerun after the Python environment has been provisioned, also set `UV_OFFLINE=1`.

```sh
npm run sentinel-lab:build -- --study scripts/sentinel-lab/north-lytton.json --offline --install
```

If you ran the Lytton test first, restore those windows with `npm run sentinel-lab:build -- --study tmp/sentinel-lab/output/lytton/study.json --offline --install`.

The app reads the study configuration for dates, attribution, file keys, labels, camera bounds, coordinate conversion and GIS export. Each build supports one pair of adjoining squares. A permanent change of site needs its own reference counts in the Lytton regression tests and a review of any unused context images. To run the desktop and touch workflows, use `npx playwright test tests/e2e/sentinel-lab.spec.ts --workers=1` with the project's Chromium setup.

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
