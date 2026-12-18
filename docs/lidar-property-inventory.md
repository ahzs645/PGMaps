# Property inventory in PGMaps

Open [Tree inventory](/dev/lidar/inventory/?property=1). Choose one of the three 9 ha public examples and **Run inventory**. The application downloads a reduced pair of 1 m grids, a clipped rank-one VRI layer and the fitted BC model. The browser worker detects and segments the crowns, estimates the inventory, builds proposed stands and cuts logs on each run. The examples are test windows, with no assertion about ownership.

## Use another boundary

1. Draw a polygon, import one WGS84 GeoJSON polygon or multipolygon, or use **Pick parcel** and click inside a ParcelMap BC feature. Review the rose boundary. A click sends the point to DataBC. Use a file or a drawing if there are stacked parcels or the service is unavailable.
2. For measured data select **Local · DSM and DEM** and choose a matched pair of north-up GeoTIFFs. Use the same survey, vertical datum and metre units. Alternatively supply a canopy height GeoTIFF, including one from [Canopy from your tiles](/dev/lidar/tiles/). Use 1 m or finer grids with 30 m of context. The buffered bounding rectangle is limited to 1.6 million square metres and 5 km per side. Mosaic tiles in advance for multi-sheet work. Smaller blocks are faster.
3. **Find LidarBC files here** checks the provincial tile index and gives download links. The index is a footprint. The file host may require saving the GeoTIFF locally. Files selected here remain on the device. If desired enable the VRI box query for local stand attributes and BEC. If the browser refuses the read, use **Download VRI for this box**, save the WGS84 GeoJSON and select **Import VRI**. A failed parcel lookup similarly offers the point query as a download. A parcel import must contain a single polygon feature. No access token is required. Remote services can fail independently.
4. **Online · Meta canopy estimate** requests the relevant tile windows from Source Cooperative. This is an imagery prediction, largely from 2018–2020. A zero may indicate open ground or missing data. It has no bare earth. The inventory calibration was built on LiDAR and does not transfer with known accuracy to these predictions.
5. Review the assumptions under **Model and log settings**. With no conventional inventory the model can still estimate structure. A species group and BEC override lets you test a hypothetical cut. Overrides apply to the entire area. Verify coverages and inspect the calibration map before relying on a total.
6. Select cells, stands or treetops on the map or through **Table**. Choose a report for height classes, species cohorts, log breakdowns, structure or winter cover. **Download results** builds CSV and GIS files for the full property, including the settings and source names. A profile, when drawn, is included. Use the same rasters, boundary, settings and model revision for repeats. Online inputs can change.

## Workshop crosswalk

These are PGMaps analogues of the 2019 [Forsite workshop](https://www.cif-ifc.org/wp-content/uploads/2021/11/Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf). The presentation does not publish the original training data, equations, grades, breaks or camera parameters.

| Pages | Where to look | Limits |
|---|---|---|
| 7–13 | Exploded surfaces, surface comparison, contour intervals, slope, D8 drainage, canopy and profile | The stack projects three gridded surfaces with exaggerated relief. The 1 m and 20 m contours derive from the same ground. Flow follows steepest descent to a pit or raster edge. An outlet selects contributors inside this window. No historical reconstruction, depression filling, diversion confirmation or true 3D returns in this run. |
| 15–18 | Winter cover, age, closure, height, leading species and hectares by screen class | Editable sensitivity screen, default age 80 years, height 15 m and closure 40%. The alternate screen uses P95 and cover above 3 m. Neither is the unpublished cc_50 function or a wildlife determination. |
| 20–25 | Squares or hexagons, estimation methods, crown outlines, height and DBH chart | Individual locations are raster peaks. Local species are stand proxies. No physical stem IDs, intensity or stereo training library, pathology, subcanopy species classifier or species-coded LAS. |
| 26–32 | Select a crown for taper and cuts. Log products and value compares two distinct schedules | KBEC taper and illustrative optimized cuts. Test operating cost in the sidebar. No defect model, cruise sign-off, appraisal or mill reconciliation. |
| 34–41 | Inventory, timber and crown comparisons, attributes, 2 m classes and species cohorts | Fitted plot donor scenario. No mapped coordinates for expected missing trees. |
| 43–50 | Species shares, top height, density and stand boundaries | Purple VRI and cyan proposed polygons. SX remains separate from SB and SW. Stands can cross roads, water and administrative lines. |
| 52–59 | Draw profile, 20 m intervals, grade, terrain length and nominal corridor footprint | Width × horizontal length before overlaps. No productive-area deduction, automatic route optimization or safety certification. Road design, field checks and visibility studies are separate tasks. |
| 60–66 | GIS and CSV handoff | Deployment decisions, ROI and strategic planning require operating records. |

## Computation and evidence

BC Albers EPSG:3005 with a fixed 400 m² lattice. Polygon clipping preserves holes and separates disconnected pieces. Full cells provide predictor context. Observed area excludes missing pixel intersections. A cell needs at least 95% valid context and 95% valid clipped ground. Cells with no full-cell height above 10 m do not receive transferred stems. A scored cell outside any predictor range remains in totals and is flagged. The cover field counts pixel centres in the clipped piece. Tiny slivers can have no centre. Totals apply to model hectares. A blank means unknown.

The 0.4 m Gaussian, eight-neighbour markers and watershed operate before boundary clipping. Each eligible basin contributes its highest raw pixel above 10 m and its buffered crown area. One candidate per apex is assigned by pixel centre. Classifier inputs are cover above 3 and 10 m, P95, mean and standard deviation, peaks per ha, average peak height and crown area, and peak height standard deviation. The forest averages 160 terminal-node donor distributions trained on 130 public plots. The area-only comparison uses four weighted neighbours in the first five descriptors. See [calibration](../scripts/lidar/hybrid/README.md) and [validation](../scripts/lidar/hybrid/validation.md).

Each donor stem represents donor weight × valid cell ha / donor ha. Mean DBH is weighted by stems, QMD is its root mean square, Lorey height is basal-area weighted and top height uses up to 100 largest diameters per ha. DWB is net divided by gross. Net piece is net volume per merchantable stem. Rank cohorts divide merchantable stems by height into 20%, 30% and 50% with fractional ties. Donor species are separate from VRI. Carbon uses majority VRI polygon biomass (stem, bark, branches and foliage) times the selected fraction. No crown-level status is inferred from dead stem density.

Spatial merges require a shared edge. The Ward cost uses area, VRI shares, stems/ha divided by 1,000 and top height divided by 25. Defaults aim at 0.4–2 ha and allow isolated small stands. The diameter equation is a ridge fit of log DBH to log height and log equivalent crown diameter with smearing correction. Candidate bucking uses individual estimates. Reconstructed bucking uses mean height and diameter in each merchantable height class times VRI shares. Both maximize gross value with a 30 cm stump, a 10 cm inside-bark top and unpriced trim. Never sum the two ledgers.

## Reproduction checks

| Public test window | Centre E, N in m | Model ha | Outside ha | Apexes | Expected stems >10 m | Net m³ | Candidate logs |
|---|---|---:|---:|---:|---:|---:|---:|
| Quesnel 093B096 | 1213962, 892019 | 8.265 | 1.054 | 1,821 | 4,508.5 | 1,441.4 | 4,776 |
| Thompson 092P019 | 1395149, 699692 | 9.000 | 0.072 | 3,842 | 8,571.7 | 1,547.5 | 8,698 |
| Omineca 093N047 | 1087575, 1161622 | 9.000 | 0.000 | 4,658 | 8,281.0 | 1,291.3 | 10,074 |

These are repeatability tests. The Python detector in calibrate.py returned the same counts for the same input arrays. The earlier 1,841 Quesnel result used a different raster in EPSG:3153. Do not use the difference as evidence for or against accuracy. Separate local raster trials included a low canopy block with no detected trees, a partially covered block with 4.269 of 9 ha observed, and all-nodata input rejected.

Run `node_modules/.bin/vitest run src/pages/dev-lidar/inventory/property/property.test.ts` for the packaged checks. Use `python scripts/lidar/hybrid/property_assets.py --replay PATH --examples DIR` for refitting and packaging. The replay directory follows the expanded calibration format. Each public example uses a matching stem (quesnel, thompson or omineca) with .npz and .vri.json. Store the integer centre as xy, nearest-neighbour north-up 360 × 360 m DSM and DEM as h and d with NaN for gaps, and both original LidarBC links in url. Request rank-one polygons in BC Albers for the same square. The exporter retains centimetre grids, a VRI attribute subset, and coordinate-free weighted stem lists and forest parameters. No raw plot locations, survey tags or uploaded property files are included.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Sources include LidarBC, Vegetation Resources Inventory and provincial sample plots. Canopy height © Meta Data for Good (CHM v2, CC BY 4.0), cloud-native copy by Taylor Geospatial Engine Labs. No endorsement is implied.
