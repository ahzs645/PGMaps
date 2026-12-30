# Regional bedrock on the five mine plates

The generated files are in the `vendor/bcdatamapper` submodule, under `datascrapers/corridor/output/tabletop/bedrock`, and load from `/data/corridor/tabletop/bedrock/`.

The British Columbia Geological Survey (BCGS) compiles bedrock mapping at **1:50,000 to 1:250,000** from sources of varying age and detail. A pick describes the mapped unit at a nearby model node. The terrain spacing does not improve the geological resolution. Contacts are approximate. These data cannot establish local exposures, bedrock depth, ore, a fault or the conditions in a particular bench.

## Source and dates

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). See the provincial [Bedrock Geology record](https://catalogue.data.gov.bc.ca/dataset/ef8476ed-b02d-4f5c-b778-0d44c9126144) for mapping scale, sources and compilation history.

The generator uses the same [WFS reader](../../../../../scripts/corridor/geology.py) and source cache as the provincial overview. It queries the original polygons in `WHSE_MINERAL_TENURE.GEOL_BEDROCK_UNIT_POLY_SVW`. The source response timestamp was 29 December 2026. This gives the extraction date in `asOf`. Geological age is the separately published stratigraphic age of each rock unit. Individual field mapping dates are unknown.

The cached response has 2,668 records. The compiler checks the WFS total, unique object and bedrock IDs, shape count, source CRS, published classes and the correspondence of geometry, unit ID and age code. The two original files have these SHA-256 digests.

| Cached source | SHA-256                                                            |
| ------------- | ------------------------------------------------------------------ |
| `labels.json` | `130383d746bfc27664f5040ff0bf1942340ee5a6b3d95b78314dd821a0bd6a71` |
| `shapes.zip`  | `12937ac13e4ca2dcc1710c98915ec054cf49325a5dfa073322825962f3a0a4f9` |

## Sampling and reading

Each model uses metres in NAD83(CSRS) / UTM zone 10N (EPSG 3157), except Fording River in zone 11N (EPSG 2955). Node `[column,row]` has easting `west + column × step` and northing `north − row × step`. The first node is at the centre of its support window.

The compiler transforms the centres into the original NAD83 / BC Albers polygons (EPSG 3005), keeping polygon interiors and holes intact. PROJ used its approximate geographic offset between NAD83(CSRS) and NAD83 here. The round-trip check tests the coordinate arithmetic. Absolute position near mapped boundaries remains uncertain.

A node needs terrain support and a unique classified polygon containing its centre. Missing terrain, unclassified units, gaps, overlaps between different records and exact boundary hits receive zero. Each row stores pairs of exclusive column end and local unit index. Index `n` selects `units[n − 1]`. The full unit label retains the published spelling and code. `id` is the BCGS `BEDROCK_UNIT_ID`. Missing rock descriptions and ages stay null.

[The reader](grid.ts) checks the active grid, runs, counts and viewpoints. It uses the nearest node without interpolating classes. Each keyboard stop maximizes the square neighbourhood within the same supported unit. Ties favour the node nearest the unit's centroid. Colours come from [the provincial bedrock palette](../../resources/geology/grid.ts). Optional one-pixel lines mark transitions between mapped unit IDs, including two units of the same class. Terrain gaps contribute no line. The RGBA texture starts at the north-west node and requires nearest sampling.

## Checked snapshot

| Plate                  | Step | Mapped nodes | Terrain gaps | Units | Classes | Example stop | BCGS code |
| ---------------------- | ---: | -----------: | -----------: | ----: | ------: | ------------ | --------- |
| Gibraltar              | 16 m |       46,898 |           80 |     2 |       1 | [204, 116]   | EJGMM     |
| Highland Valley Copper | 30 m |       52,205 |            0 |     6 |       3 | [66, 129]    | LTrJGB    |
| Fording River          | 14 m |       43,120 |            0 |     3 |       1 | [120, 133]   | JFe       |
| Mount Milligan         | 12 m |       64,743 |        3,182 |     5 |       3 | [47, 71]     | uTrTW     |
| Willow Creek           | 12 m |       59,605 |           43 |     6 |       1 | [99, 150]    | lKBuGe    |

The five JSON files total 30,588 bytes. All 266,571 supported nodes were classified. A second check projects the original polygon rings to UTM, subdividing long segments at 100 m, and rasterizes them at the plate centres using GDAL. Its raw unit IDs and mask agreed with the point queries at all 269,876 nodes. Future disagreement, including points on shared boundaries, needs review before replacing the files.

## Rebuild

From the repository root, set `PRIVATE_CACHE` to a directory outside the checkout. Reuse the provincial overview's two cached source files for an exact repeat. An empty cache asks the WFS for a new snapshot. The verifier uses only local files. The checked environment used GDAL 3.10.3, NumPy 2.2.4 and pyproj 3.7.1.

```sh
directory=src/pages/dev-corridor/tabletop/bedrock
export OPENBLAS_NUM_THREADS=1 GDAL_NUM_THREADS=1
/usr/bin/python3 -B "$directory/build.py" "$PRIVATE_CACHE"
/usr/bin/python3 -B "$directory/verify.py" "$PRIVATE_CACHE"
npx vitest run "$directory/grid.test.ts" --maxWorkers=1
```
