# Opening LiDAR surveys locally

Start at `/dev/lidar/explorer/` in PGMaps. The ordinary app opens BC core 1-19 and offers all seven registered inventory cores. Use the plot selector to open LAS, LAZ, [Potree 2](../../../../docs/research/lidar-potree-converter.md) or an optional review file. No account is required. Files stay in the browser tab. The map options labelled online request tiles only after you choose a provider for a registered public plot.

A private review build with local products starts at [Revelstoke 3792](https://3dtrees.earth/datasets/3792). Select **Compare dates** in the collection card to see both flights, or turn on other layers beside the points. Use **Raster → Source voxels** to inspect the published count grid independently of the current selection. At Nazko, choose **Raster → Tile metrics** and pick a square. Attach the review file from the tile's card to open its denser sample. The tile includes the preview returns in that area. Adding their counts together would double-count them.

## Explore the survey

- The **magnifying glass** searches the views, available point fields, surface products and tile measurements for the selected plot. Try **GPS**, **canopy gaps**, **predicted species** or **voxel profiles**. Only the paired Revelstoke surveys have date comparisons. The count in the finder includes different measurements of the same view.
- **Canopy perspective** opens the three forest overviews with depth shading and height colours. The camera menu switches between Canopy and the fitted orthographic views. **Settings** also lets you switch projection without changing the angle. The camera uses a 60° vertical field of view at 1×. Point and sheet picks use the displayed projection. Cube and surface views stay orthographic. Saved, versioned view codes keep their original projection.
- **Find plots** opens a map of the plots over the scene, with a list and a 3D preview of the selected plot. See the [catalogue guide](catalog/README.md).
- **Raster** turns every kind of grid on or off beside the points: terrain, surface and canopy sheets, tile metrics, source voxels, and the voxels and surface made from the filtered returns. Turning one on opens its settings in **Layers**. Use **About survey products** to check what each value represents.
- **Tools** holds measuring, the clip box, the cross-section, plot boundaries, and notes with their tour. The first two and the notes open a card over the scene, one at a time, as on the other maps. The **Measure** button is also beside the scene. **Settings** holds what applies to the whole scene: point shape and size, filling gaps, draw limit, projection, eye-dome lighting and background.
- **Measure** takes the returns you click: a distance along any number of them, an area, a height with its slope, or an angle at the second of three. Distances are in 3D with the horizontal part beside them. An area is given as seen from above and on the flat surface nearest the points. On a height-normalized plot the slope of the ground is left out. Measurements last until the card closes and appear in an exported image.
- **Clip box** keeps the returns inside a box, or all the others. Drag its six handles or use the card. It is a filter: counts, voxels, surfaces, sections, exports and links use it, and it stays when the card closes. Reference sheets, native rasters and tree models are not cut.
- **Notes and tour** pins a note to a return and keeps the view it was written in. **Add view** keeps a view without a pin. The tour goes through both in order, with the text in the card, and waits when you take the camera. It cuts between views for people who ask their device for less motion. Notes stay in this browser, per plot or opened file, and are not in a link. **Save to file** writes a JSON file to keep or pass on.
- **Fill gaps between points** (Settings) lets points grow until they meet, so sparse crowns look solid up close. It changes only the picture, and can cover real gaps.
- The **colour buttons** above the scene choose what colours the points. Their palette and range are in the **Points** row of **Layers**.
- **Points** lets you select an individual return, inspect the original ID and fields, select a model and isolate a segment. Return from isolation to recover your previous camera, field and filters. ForestMamba’s **Dim low scores** draws assigned returns at or below 0.6 in grey while viewing tree segments. A mixed-score segment can have both grey and coloured returns. This is a display aid, independent of the tree screening procedure.
- **Finer detail** is available on the Nazko overview after attaching `Forest-surveys.pgmaps` and on [eligible local Potree overviews](../../../../docs/research/lidar-potree-converter.md). Pick a return, then choose **Inspect finer detail** or **Attach survey for finer detail…**. Choose a 10 m or 5 m square. Adjust style, switch between points, voxels, surface and a profile, or download the selected detail as CSV. **Overview** returns to the previous view. The crop is centred on the return at full height. West and south edges are included, east and north edges are excluded. At plot edges the square can extend beyond measured data. Neither the Revelstoke roots nor the BC cores contain an additional finer level.
- **Loaded returns** and **Surface** use all matching rows before any point drawing limit. **Source voxels** uses the published counts. Each occupied voxel can appear as a cube or one coloured centre. Turn on **Points** to see the loaded returns over the cubes. They never change the counts. A return can fall outside the product grid or lack a valid height band.
- **Layers** lists everything in the 3D scene: points, voxels, a surface, stacked raster grids, one reference sheet and the guides. Show any of them together. Expand a layer to change how it looks. **Filter returns** sets which returns the points, voxels and surface are made from. **Tree models**, **Scanner path** and **Occlusion voxels** join the same scene. **Basemap** puts a published plot on a live map with terrain and dated imagery ([how it works](basemap/README.md)). A reference sheet lies directly under the scene. To inspect the sheet alone, hide the layers above it and click a cell. An optional north-up RGB or RGBA GeoTIFF needs the same projected CRS and an overlapping extent. Supply the capture date when known. The preview uses averaged pixels, so inspect the original file for full radiometric detail. Only the 3D image export can include this local imagery.
- **Share view** saves the main display, cross-section, native raster stack, source voxel settings or active date product. Choose **Open a view code** on the corresponding plot to restore it. Files, local image paths, imported rasters and date comparison selections stay local. Before changing plots, save any view codes and export any local edits you need. Switching between panels on the same plot remembers raster layers, voxel selections and comparison settings in memory.
- **Keyboard and touch**. Focus the 3D scene. Arrow keys orbit, Shift and arrows pan, + and − zoom, Home resets the camera and N faces north. Use 1–6 for axis views, D to measure, B for the clip box and T for the cross-section. Enter selects the centre, also for a measurement or a note. While measuring, Backspace takes a point back and Shift + Enter finishes. Escape first closes the open tool, then clears the pick. On touch screens drag to orbit and use two fingers to pan and zoom.
- **Scanner path**, **Occlusion voxels** and **Tree models** start with labelled examples and accept local products. Neither example is a measurement of a displayed study plot.

## What each number means

| Source                       | Horizontal frame | Survey returns | Overview | Structural grid | Native occupied cubes |
| ---------------------------- | ---------------- | -------------: | -------: | --------------- | --------------------: |
| Revelstoke 3792, 6 Apr 2024  | EPSG 26911       |     24,348,492 |  162,146 | 4 × 4           |               538,823 |
| Revelstoke 3793, 10 May 2025 | EPSG 26911       |     36,579,544 |   84,865 | 4 × 4           |               284,843 |
| Nazko 3794, 5 Oct 2024       | EPSG 3005        |     20,327,256 |  199,717 | 5 × 5           |               233,002 |

- The three overviews contain 446,728 measured returns. The paired overviews use the complete root of each displayed octree. Nazko uses levels 0–1. The independently compressed detail tiles cover levels 0–3 with 3,242,039 unique points. Level 4 has gaps in the supplied capture.
- All three retain 27 numeric columns, including original return ID, normalized Z, local XY, 8-bit RGB, LAS fields, model assignments and display groups. The [column and conversion guide](../../../../docs/research/lidar-potree-converter.md) identifies the transformations and missing sentinels. Storage is distinct from the 27 **measurements per structural tile**.
- The native DTM at 1 m is a residual on ground-normalized data. The DSM and CHM are 0.5 m grids. None supplies an absolute height datum. Raster missing cells, missing bands and unobserved voxels stay distinct from measured zeros. The [reference matrix](../../../../docs/research/lidar-3dtrees-reference.md) records transforms, accounting and coverage. Filtering the sampled returns leaves the published products unchanged.
- The model tree counts describe algorithmic screening. Segment IDs and colours can change between products. Species IDs are experimental. Grid correspondence between the flights does not verify flight registration or establish a causal effect of thinning.
- The seven Prince George cores under [inventory/points](../inventory/points) retain their original run and 607,489 returns in EPSG 3157. Elevations use CGVD2013. Local files use their declared coordinate interpretation. The [tree model](structure/README.md) and [scanner](acquisition/README.md) layers have labelled examples and accept separate local inputs.

## Private review files

The ordinary app and the ordinary LiDAR build exclude the review products. The private HTML builder takes only the four named local assets. These assets, the source request capture, external products and build output stay outside source control. Do not place the capture or a folder of raw source responses under the application.

`Forest-surveys.pgmaps` contains a 512-byte directory followed by 29 independent gzip members. The first two hold Nazko and its terrain raster. The next 25 hold detail tiles in increasing tile ID, then the two Revelstoke products follow. A Nazko-only package contains 27 members. The reader validates size bounds, member count, and uncompressed SHA-256 fingerprints in [reviewHashes.ts](reviewHashes.ts). It validates a detail member on demand. This is a fixed review format, not a general-purpose point file interchange format.

### Rebuild Nazko from the supplied archive

From the PGMaps root, with NumPy, Python Brotli and GDAL 3.8+ bindings installed, use a private, empty working directory. Set `HAR` to the path of the original capture and `WORK` to the working directory. These scripts operate offline. Each checks the captured source and selects only allowlisted responses.

```sh
umask 077
python3 scripts/lidar/prepare_nazko_preview.py --source "$HAR" --output "$WORK/nazko.json.gz"
python3 scripts/lidar/prepare_nazko_terrain.py --source "$HAR" --output "$WORK/terrain.gz"
python3 scripts/lidar/prepare_nazko_detail.py --source "$HAR" --detail-dir "$WORK/detail"
python3 scripts/lidar/pack_nazko_survey.py --overview "$WORK/nazko.json.gz" --terrain "$WORK/terrain.gz" --detail-dir "$WORK/detail" --output "$WORK/Nazko.pgmaps"
```

Open the last file in the plot selector. The intermediate `detail/Nazko-detail.pgmaps` is a stream of members without an application directory. Archive-only processing provides the Nazko points, tile metrics and terrain. It cannot reconstruct later product measurements or the two Revelstoke surveys.

### Assemble the additional numeric products

Use `prepare_review_products.py` only with the corresponding decoded, verified local inputs. The repository contains their fingerprints and no downloaded responses. Under `$INPUTS`, place `terrain.gz` and directories `3792`, `3793` and `3794`. Each directory needs `points.gz`, `grids.json` and `voxels.json`. The two Revelstoke directories also need `fm.json` and `sat.json` for the 16-row tables, assigned by model name. The grid object contains `rasters` keyed by `dtm`, `dsm`, `chm`. Nazko takes `dtm` from the separate terrain member. The voxel object contains the source summary and sorted, alternating flat cell indices and counts. The script preserves the recorded point decimals. It rejects changed products before writing.

```sh
python3 scripts/lidar/prepare_review_products.py --inputs "$INPUTS" --output "$WORK/ready"
python3 scripts/lidar/pack_nazko_survey.py --overview "$WORK/ready/nazko.preview" --terrain "$WORK/ready/terrain.preview" --detail-dir "$WORK/detail" --pair-dir "$WORK/ready" --output "$WORK/Forest-surveys.pgmaps"
```

For a standalone field review, copy `nazko.preview`, `terrain.preview`, `3792.preview` and `3793.preview` from that output to this directory and run `npm run lidar:explorer:build` from the PGMaps root. It writes `dist-lidar-local/PGMaps-LiDAR.html`. Without the optional files the standalone build includes the seven existing cores. Use a WebGL 2 browser with gzip streams and Web Crypto. If local HTML navigation is restricted by the browser, the normal PGMaps explorer can open the same review file.

## Attribution and use

Liam Irwin, [UAV Laser Scanning, managed forest before and after commercial thinning](https://doi.org/10.5281/zenodo.16413783), and Liam A.K. Irwin, [Nazko beetle-disturbed natural forest](https://doi.org/10.5281/zenodo.16413742), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 3Dtrees supplied the processed displays, predictions, native grids, occupied counts and tile metrics. PGMaps sampled and transformed the data for local review. Consult the [processing terms](https://3dtrees.earth/legal/terms) before redistribution. Commercial use of the processing results requires provider approval. See the [dataset walkthrough](../../../../docs/research/lidar-dataset-entry.md) for source dates and limitations.
