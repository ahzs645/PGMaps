# Mount Milligan survey comparison

The generated files are in the `vendor/bcdatamapper` submodule, under `datascrapers/corridor/output/tabletop/surveys`, and load from `/data/corridor/tabletop/surveys/`.

Only the western edge of this tabletop window has two independently dated terrain surveys. Use the paired section to inspect their published heights. Neither a difference in height nor the absence of data establishes excavation, a water level, a change in operations or a volume.

## Surveys

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). GeoBC provides the [LidarBC data](https://catalogue.data.gov.bc.ca/dataset/lidarbc-open-lidar-data-portal). The [official index](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) links each sheet to a contract through the DEM and point-cloud records in layers 5, 6 and 4.

| Survey                         | Date evidence                                                                                                                    | Source                                                                                                                                                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BCTS Skeena and Stuart-Nechako | 19 June to 6 October 2021 for the project. The exact flight day at each sample is unknown.                                       | [OP22BMRS011](https://nrs.objectstore.gov.bc.ca/gdwuts/metadata/accuracy_rpts/2021/op22bmrs011_summary.pdf) and [093n020 terrain](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093n/2021/dem/bc_093n020_xli1m_utm10_2021.tif) |
| Provincial Lidar Program       | 22 August to 5 September 2025 across the plate's files. The programme report directs readers to the date pairs in the filenames. | [OP24BMRS001](https://nrs.objectstore.gov.bc.ca/gdwuts/metadata/accuracy_rpts/2024/op24bmrs001_summary.pdf) and 12 sheets listed in [the source manifest](sources.sha256)                                                     |

The two projects report NAD83(CSRS), the CGVD2013 vertical datum and the CGG2013 geoid. The 2025 programme explicitly identifies epoch 2010. The 2021 project report does not specify the same epoch. Both DEMs have 1 m area cells on the same UTM zone 10N lattice (EPSG 3157). The 2021 GeoTIFF records only the horizontal CRS and metre units. The contract report and the companion 2021 LAZ headers for `093n020_2_1_2`, `093n020_2_1_4` and `093n020_2_3_2` support the vertical identification. Their GeoKey 4096 is 6647, which also appears in the 2025 DEM vertical CRS.

The reports give 95% non-vegetated vertical accuracy of 0.02–0.08 m for the older project and at most 0.196 m for the newer programme. Those figures do not quantify local accuracy on these slopes. Vegetation, classification, survey registration and the sampling method affect the heights.

## Grid and limits

- The first centre is at E 433005 m, N 6110445 m. Columns increase east and rows increase south, with 12 m between centres. The native support window runs from E 432999 to 436299 and N 6107487 to 6110451. No reprojection, warping or vertical adjustment is applied.
- The older tile declares −32767 as NoData. Its decoded window contains 9,221,752 cells at the minimum Float32 value. The compiler masks both sentinels explicitly. The paired footprint contains 559,448 common native cells out of 9,781,200 (5.72%).
- A block needs all 144 source cells in both surveys. Exactly 3,783 of 67,925 nodes qualify (5.57%, representing 544,752 native cells). The remaining 64,142 nodes are unknown in both displayed series, including partly covered nodes. Both series use block means rounded to the nearest decimetre. The separate single-date plate admits partly covered blocks.
- Each row run in `milligan.json` stores a zero-based starting index followed by two arrays of heights in decimetres. The second array lets `checkedPair` reject a stale active plate. Sampling reuses the plate's triangles, horizontal distances and gap handling. A sample that needs a missing vertex is unknown. Avoid any display infill on these paired grids.
- The initial 144 m section follows row 115 from column 6 to 18. The long section follows column 10 for 1,776 m. Both stay inside the common support.

**Alignment check.** The compiler regresses the unrounded signed height difference on an intercept and the east and south slopes of the mean surface. Central differences need the centre and four valid cardinal neighbours. On 3,441 such nodes the fit has R² = 0.923. Height differences strongly follow terrain orientation, consistent with possible registration or sampling effects. This diagnostic cannot identify their cause. The compiler leaves both surfaces unchanged. Inspect the published heights separately and avoid attributing the differences to an event.

## Rebuild

Use a private cache outside the repository. The compiler can reuse the same cache as `../prepare.py`. It requests only the 2021 source window through GDAL range reads. It uses the 2025 plate's existing nearest-tile-centre rule, then checks the source tile order, reference frame, support counts and every 2025 value against `../grids/milligan.json`. A failed check leaves the existing dataset in place.

From the repository root with Python, GDAL, NumPy, Pillow and pyproj available, run

```sh
directory=src/pages/dev-corridor/tabletop/surveys
python3 -B "$directory/build.py" "$PRIVATE_CACHE"
manifest="$PWD/$directory/sources.sha256"
(cd "$PRIVATE_CACHE" && sha256sum -c "$manifest")
npx vitest run "$directory/pair.test.ts" --maxWorkers=1
```

The manifest records the 12 complete 2025 TIFFs. The compiler pins the 2021 crop by SHA-256 of the native decoded Float32 values, little-endian, before masking. It reads the written GeoTIFF back before combining the surveys. Two independent crop reads with GDAL 3.10.3, NumPy 2.2.4, pyproj 3.7.1 and Pillow 11.1.0 produced the same 48,141-byte JSON with SHA-256 `3ce46cac46b23cc0f16a3b5a71c9db582018aba6e070b8c865bb3004ea2fcc34`.
