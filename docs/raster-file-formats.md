# Raster file formats

What GeoTIFF formats PGMaps writes and reads, how the format picker rates them, and where the
ratings come from. Code: `src/lib/geotiff/` (writer, encoders, decoders, catalogue) and
`src/components/ui/raster-format-field.tsx` (the picker).

## Writing

Every format is a tiled GeoTIFF (256-cell tiles) that ArcGIS, QGIS, GDAL and geotiff.js open, on the
raster's own grid and CRS, with GDAL_NODATA and the band's description, unit, scale and offset as
GDAL_METADATA, and a vertical CRS where the source states one (the HRDEM download's CGVD2013).
`writeGeoTiff` writes them all; the encoders are PGMaps' own except DEFLATE (fflate) and ZSTD:

| Format         | TIFF code                    | Encoder                                                                    | Cells kept                                     |
| -------------- | ---------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------- |
| Uncompressed   | 1                            | —                                                                          | exact                                          |
| PackBits       | 32773                        | `tiffEncode.ts` `packBits`                                                 | exact                                          |
| LZW            | 5                            | `tiffEncode.ts` `lzw` (libtiff's early change, cleared before code 4094)   | exact                                          |
| DEFLATE        | 8                            | fflate                                                                     | exact                                          |
| ZSTD           | 50000                        | `@bokuweb/zstd-wasm`, level 9 (GDAL's default), passed in                  | exact                                          |
| … + predictor  | 317 = 2 or 3                 | `differenceRows` (integers), `floatPredictRows` (floats, Technical Note 3) | exact                                          |
| LERC           | 34887                        | `lercEncode.ts` (`NOTICE-LERC.md`)                                         | integers exact; floats within the kind's error |
| LERC + DEFLATE | 34887, LercParameters [4, 1] | LERC then fflate's zlib                                                    | as LERC                                        |
| LERC + ZSTD    | 34887, LercParameters [4, 2] | LERC then ZSTD                                                             | as LERC                                        |

A float band's NaN cells go in LERC's mask. A numeric no-data value (−9999) is stored as a value,
as GDAL writes it, because GDAL reads every masked float cell back as NaN whatever GDAL_NODATA says.
No overviews are written: ArcGIS builds pyramids on first open, QGIS when asked.

ZSTD's encoder is about 250 kB of WebAssembly, so `writeGeoTiff` takes it as an argument
(`TiffCodecs`) and stays synchronous and DOM-free; `loadTiffCodecs(format)` (`src/lib/geotiffCodecs.ts`)
fetches it only when a ZSTD format is chosen, on the page or in a worker. Its address is imported
with `?url` by path, because the package's exports name no path to the file and its own lookup does
not survive Vite's dependency pre-bundling. LZMA and JPEG XL are not written.

## Reading

geotiff.js reads none, PackBits, LZW, DEFLATE, JPEG, WebP and LERC itself. `decoders.ts` adds:

- **ZSTD** (50000), any cell type and predictor, through `zstddec`;
- **LERC with its mask**: geotiff.js's own LERC decoder drops the mask and reads every masked cell as
  0, a height of zero metres. PGMaps' decoder reads it as the file's no-data value, or NaN for a
  float band without one, as GDAL does. LERC + DEFLATE and LERC + ZSTD both read;
- **LZMA** (34925) as libtiff writes it (`xzTiff.ts`): one xz stream a block, a delta filter
  (distance 1) ahead of LZMA2, no check. `xz-decompress` decodes LZMA2 but has no delta filter, so
  the block header is rewritten to list LZMA2 alone, at the same size so the stream's index still
  holds, and the delta is undone afterwards: exact. A stream carrying a check, or another filter, is
  refused with its reason;
- **JPEG XL** (50002, 52546) as `UnreadableCompression`, which tells the person to save the file
  again as DEFLATE, LZW or LERC, in place of "Unknown compression method".

geotiff.js keeps one decoder registry a JavaScript realm. Every place that reads a person's
GeoTIFF registers first: a module that imports geotiff.js statically calls
`registerGeoTiffDecoders` at its top, one that loads it on demand calls `openGeoTiffModule()` in
place of `import('geotiff')`. A worker that reads a person's GeoTIFF registers in the worker.

## Kinds and the picker

The picker lists the formats offered for the kind of raster being saved (`RASTER_KINDS`,
`tiffFormats.ts`), the recommended one first, then smallest first. Each row shows how much smaller
the file is than the same file uncompressed, one to three marks for how quickly it saves, and
whether every cell is kept exactly. Under the field, the chosen format's marks for saving and for
opening in the browser, and what it needs to open.

| Kind      | Used for                 | LERC's error |
| --------- | ------------------------ | ------------ |
| Elevation | bare earth, DEMs         | 5 mm         |
| Height    | canopy height            | 5 mm         |
| Classes   | class codes, land cover  | exact        |
| Values    | any other measured value | exact        |

The recommended format is the smallest file among those that write and read at
`SLOWEST_RECOMMENDED` (4 million cells a second) or faster and that ArcMap opens. ZSTD and
LERC + ZSTD are offered but never recommended (`notInArcMap`): they need GDAL 2.3 or 2.4, and ArcMap
cannot open them, whatever they save. Marks are 3 from 25 million cells a
second, 2 from 8, else 1 (`SPEED_MARKS`). The choice is remembered in this browser
(`useRasterFormatChoice`, `pgmaps-raster-format-<tool>`), never in a project or a file.

Where it is offered:

| Tool                                                                | Kind                             | Choice kept as       |
| ------------------------------------------------------------------- | -------------------------------- | -------------------- |
| _Canopy from your tiles_ (`/dev/lidar/tiles`)                       | height                           | `lidar-chm`          |
| [Terrain & watersheds](lidar-terrain.md) (`/dev/lidar/terrain`)     | values                           | `lidar-terrain`      |
| Save for GIS on any raster source (`RasterSaveSection`)             | from the source (`rasterKindOf`) | `raster-save-<kind>` |
| Road designer, Load 1 m DEM → NRCan, _Download 1 m DEMs_            | elevation                        | `road-hrdem`         |
| Castor, map's _Download GeoTIFF_ and the report bundle's `rasters/` | values                           | `castor`             |

A tool that saves a raster adds a `RasterFormatField`, loads `loadTiffCodecs(format)` and writes
through `writeGeoTiff` with `formatFor(kind, id)`. A compressed file goes into a ZIP stored, not
deflated again. The georeferencing tool is not listed: it writes a DEFLATE Cloud Optimized GeoTIFF
through GDAL, and its scanned colour maps are not a kind these measurements cover.

## What was measured

`npx tsx scripts/geotiff/measure-formats.ts <bem_chm.tif> …` runs the browser's own
encoders in Node over FAIB bare-earth/canopy tiles and writes `formatMeasurements.json`. Measured
10 December 2026 on two LidarBC tiles (092K004211 and 093B097433), 5.1 million cells each kind; the
classes are canopy height classes made from the CHM, the values slope in degrees made from the bare
earth. Saving is against the same file uncompressed:

| Format              | Elevation | Height   | Classes  | Values   |
| ------------------- | --------- | -------- | -------- | -------- |
| LERC + DEFLATE      | **81 %**  | **72 %** | 79 %     | 53 %     |
| LERC + ZSTD         | 81 %      | 72 %     | 80 %     | 51 %     |
| LERC                | 80 %      | 71 %     | 70 %     | 18 %     |
| ZSTD                | 69 %      | 61 %     | 82 %     | 56 %     |
| ZSTD + predictor    | 66 %      | 44 %     | 80 %     | 33 %     |
| DEFLATE             | 68 %      | 60 %     | 81 %     | **53 %** |
| DEFLATE + predictor | 65 %      | 43 %     | 79 %     | 32 %     |
| LZW                 | 58 %      | 51 %     | **82 %** | 25 %     |
| LZW + predictor     | 58 %      | 31 %     | 81 %     | 10 %     |
| PackBits            | −1 %      | −1 %     | 53 %     | −1 %     |

Bold is the recommended format. Two things the GDAL storage test did not show: on FAIB's tiles,
which are already on a 1 cm lattice, the floating-point predictor makes DEFLATE larger, not smaller,
and geotiff.js reads LZW at about 3 million cells a second, a sixth of DEFLATE's (GDAL reads it
quickly). ZSTD at level 9 saves no faster than DEFLATE here (5.5 million cells a second on bare
earth) but opens a little quicker; it is the smallest exact file for measured values (56 % against
DEFLATE's 53 %), and LERC + ZSTD matches LERC + DEFLATE, as the GDAL storage test found. Measure again after changing an encoder, a kind's formats or its error, and update this
table.
