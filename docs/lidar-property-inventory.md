# Property inventory in PGMaps

Read [How the hybrid forest inventory works](lidar-hybrid-inventory.md) for a worked example, the reasons for combining area and crown measurements, and the limits of the BC field checks.

Open [Tree inventory](/dev/lidar/inventory/?property=1). Choose one of the three 9 ha public examples and **Run inventory**. The application downloads a reduced pair of 1 m grids, a clipped rank-one VRI layer and the fitted BC model. The browser worker detects and segments the crowns, estimates the inventory, builds proposed stands and cuts logs on each run. The examples are test windows, with no assertion about ownership.

## Repeat a forest inventory scenario

The gallery and tool are called **Forest inventory**. Saved `/dev/lidar/forsite/` links still work. Open **How the hybrid inventory works** at the bottom of the gallery or the property sidebar to review the method and the selected cell.

**Legends** starts at **On each map**. Only maps with a key get one. Open the colour strip on a small pane to read the full classes. Choose **Together in sidebar** to read all the keys without covering the survey, or **Hidden** to clear them. On the slope map each limit is the upper bound in percent. For example, the band labelled ≤ 20 covers slopes above 10% through 20%. Grey means unknown.

**Tilt map** moves the linked cameras between 0° and 50° over 650 ms, or immediately with reduced motion. Automatic framing leaves room for the nearer edge. After zooming or panning, tilt keeps your view centred at the same zoom. **Fit property** returns to automatic framing.

The [workshop gallery](/dev/lidar/forsite/?site=omineca) has 21 scenarios and a separate index to all 66 slides. Each scenario starts with a named baseline. Select a study area, open an example and read the current measurement or view under **Scenario controls**. The button below it runs a defined test. Use **Return to baseline** to reverse the test or **Reset** to restore the original map, selection, settings and inputs. **Previous** and **Next** start adjacent examples on the same BC property. The drone example uses its own northern BC plot selector. It retains the property choice for the return journey.

Share the URL to repeat a preset. For example, compare the [carbon baseline](/dev/lidar/forsite/?example=carbon&site=omineca) with the [50% sensitivity test](/dev/lidar/forsite/?example=carbon&site=omineca&variant=test). The site, test and selected drone plot travel in the URL. A temporary selection, local files and hand-drawn geometry stay in the current session. A link can request a particular fine peak on the default search, as in [Quesnel RP2007](/dev/lidar/forsite/?example=search&site=quesnel&peak=RP2007). The ID applies only to that site, run and method.

The 20 property examples use the same three 9 ha windows. The baseline uses 400 m² hexagons, except for the area and crown comparison that starts with 20 × 20 m squares. The other defaults come from the property runner. The tests below are illustrative sensitivity checks, with no claim that any changed setting improves accuracy.

| Example | Starting point | Test | What to compare |
| --- | --- | --- | --- |
| Find missing trees | Original and review dots | Add canopy height | Select the same peak and inspect its support |
| Drone imagery | All candidates | Reference apices | Compare locations over visible and infrared images from the same plot |
| Ground, surface and canopy | Three stacked surfaces | Four linked maps | Click to compare elevations and slope |
| Terrain detail | 20 m and 1 m contours | Slope | Click the same hillside to check local grade |
| Drainage | Terrain, flow, slope and imagery | Flow only | Pick an outlet and inspect contributing area |
| Canopy and crown cover | Imagery, height, outlines and species proxy | Area above 3 m | Compare cell cover with the visible crowns |
| Winter habitat | 40% closure | 60% closure | Hectares passing both screens |
| Area and crown inventory | Squares | Hexagons | Cell count, boundary effects and density |
| Segmentation and species | 0.4 m smoothing | 0.8 m smoothing | Crown count and boundaries. The field calibration uses 0.4 m |
| Diameter and height | Mean diameter | Top height | Compare cell values and distributions |
| Bucking | Long, saw and pulp | Saw and pulp only | Mapped logs, cuts and gross value |
| Products | Example prices | All prices up 10% | Gross CAD from mapped logs |
| Hybrid record | Net volume | Calibration coverage | Check whether the cell resembles training plots |
| Basal area and composition | Inventory comparison | Mean diameter | Look for stands with similar density and different sizes |
| Stocking and yield | Net yield and piece size | Gross volume | Compare volume per hectare |
| Height classes | Top height | Suppressed stems | Check class counts for each cell |
| Stands | 2 ha maximum | 1 ha maximum | Proposed stand count and boundaries |
| Species by stand | Four species shares | Hybrid spruce | Keep hybrid and white spruce distinct |
| Height and density | Height and hybrid stems | Crown peaks | Check discrepancies in stems per hectare |
| Road profile | 6 m corridor | 10 m corridor | Nominal area along the same line |
| Biomass and carbon | 47% carbon | 50% carbon | Hybrid tonnes of carbon on modelled hectares |

View changes reuse computed results. The width test recalculates the nominal corridor area. Changes to inventory settings rerun the worker. Check **Download results** for inputs and outputs of the current run. The [hybrid guide](lidar-hybrid-inventory.md) explains why the total and the dots must be read separately.

### Reading drainage and catchments

In [Omineca drainage](/dev/lidar/forsite/?example=drainage&site=omineca), select a blue path in the upper right map. Orange marks the upstream cells that drain to the selected outlet. The readout gives the contributing area in square metres. A one-metre cell counts itself. The same point is marked in each linked view.

Blue starts at 100 m² and navy at 500 m². Omineca reaches 475 m². **Smaller paths** adds teal for 50–99 m² without recalculating flow. Lines join the centres of neighbouring downhill cells. An isolated dot is a local endpoint with no incoming line at this threshold. Line widths are screen symbols. D8 routes each cell to its steepest lower neighbour, stopping at pits, flats or the edge of the available terrain. These are potential flow paths. A field visit is needed to confirm a stream or crossing.

Within the drainage map, a click just beside a line can select its nearest highlighted cell within three display pixels. For an exact terrain sample, click the corresponding point in the relief map. Use **Fit property** to restore the original framing after a pan or zoom. Small maps put zoom, compass, layers and supported fullscreen actions in the **…** menu. Open the information button for map credits.

## Use another boundary

1. Draw a polygon, import one WGS84 GeoJSON polygon or multipolygon, or use **Pick parcel** and click inside a ParcelMap BC feature. Review the rose boundary. A click sends the point to DataBC. Use a file or a drawing if there are stacked parcels or the service is unavailable.
2. For measured data select **Local · DSM and DEM** and choose a matched pair of north-up GeoTIFFs. Use the same survey, vertical datum and metre units. Alternatively supply a canopy height GeoTIFF, including one from [Canopy from your tiles](/dev/lidar/tiles/). Use 1 m or finer grids with 30 m of context. The buffered bounding rectangle is limited to 1.6 million square metres and 5 km per side. Mosaic tiles in advance for multi-sheet work. Smaller blocks are faster.
3. **Find LidarBC files here** checks the provincial tile index and gives download links. The index is a footprint. The file host may require saving the GeoTIFF locally. Files selected here remain on the device. If desired enable the VRI box query for local stand attributes and BEC. If the browser refuses the read, use **Download VRI for this box**, save the WGS84 GeoJSON and select **Import VRI**. A failed parcel lookup similarly offers the point query as a download. A parcel import must contain a single polygon feature. No access token is required. Remote services can fail independently.
4. **Online · Meta canopy estimate** requests the relevant tile windows from Source Cooperative. This is an imagery prediction, largely from 2018–2020. A zero may indicate open ground or missing data. It has no bare earth. The inventory calibration was built on LiDAR and does not transfer with known accuracy to these predictions.
5. Review the assumptions under **Model and log settings**. With no conventional inventory the model can still estimate structure. A species group and BEC override lets you test a hypothetical cut. Overrides apply to the entire area. Verify coverages and inspect the calibration map before relying on a total.
6. Select cells, stands or treetops on the map or through **Table**. Choose a report for height classes, species cohorts, log breakdowns, structure or winter cover. **Download results** builds CSV and GIS files for the full property, including the settings and source names. A profile, when drawn, is included. Use the same rasters, boundary, settings and model revision for repeats. Online inputs can change.

## Compare stems

Open [Property stem comparison](/dev/lidar/inventory/?property=1&stems=1), run a property and select a crown on either map. You can also choose **Compare stems** after a normal run. The property inventory already uses the BC height and crown equation. The comparison holds the same crowns fixed and shows the alternative minus Jucker in centimetres. **Next change** steps through candidates whose H/D crosses 100.

Surface grids cannot supply a stem cross-section. Under **Match a dense scan**, match one isolated stem in metres with height above its base. **Field observations** and matched fits follow the current run and clear on a new run. Download the results before changing properties. The extra evidence appears in the crown and treetop exports and leaves the current stock, log and stand estimates intact. See [the evidence requirements and examples](research/lidar-stem-comparison.md).

## Tree dots and hybrid biomass

See [Searching for additional crowns](lidar-crown-search.md) for the **Find more trees** review layer and [Forest inventory](/dev/lidar/forsite/) for the slide index and live property views. The three example runs also request a compact set of peaks extracted from LidarBC returns. A failed peak download leaves the canopy shoulder search available.

Open the [four maps](https://pgmaps.ahmadjalil.com/dev/lidar/inventory/?property=1&stock=biomass) or the [carbon overlay](https://pgmaps.ahmadjalil.com/dev/lidar/inventory/?property=1&stock=carbon), then **Run inventory**. In an existing run choose **Biomass and carbon**. The left column shows individual crown candidates in kg and the right shows hybrid cell estimates in tonnes per modelled hectare. The green row is aboveground dry biomass and the blue row is elemental carbon. **Tree dots**, **Hybrid** and **Overlay** open single maps. Choose a biomass or carbon layer in **Map attribute**. Choose **Hybrid and VRI** in **Comparison** to compare the two cell surfaces with the same breaks. Click a dot to see the tree and its cell, or a cell for the stock report. **Clear selection** returns to the property.

The following are alternative stocks. Adding them would count the same trees more than once.

- **Dots** use the measured canopy peak and fitted crown diameter model for DBH. Each detected candidate's component masses are averaged across its cell's supported donor species, weighted by expected stem counts. The VRI species label and taper override play no role. A dot is a local crown candidate, with no conclusive stem identity, species or live status. With no supported mix, mass is blank. Symbol radius varies with the square root of kg, bounded to 1.6–9 px at zoom 19 and scaled down at smaller zooms. On an overlay dark dots carry individual values and cell colour carries the corresponding per-hectare value.
- **Hybrid** applies the curves to each eligible live, standing field stem over 10 m, including nonmerchantable stems. Each mass is multiplied by the donor weight and modelled cell ha divided by donor ha. Summing the results gives the cell total. The estimate includes potential hidden trees without assigning coordinates. Per-hectare rates use modelled area. The model transfers forest structure and species from similar plots. It can understate or overstate local stocks.
- **VRI** retains the separate reference based on stand components. Its footprint, dates and population may differ. The original CSV columns `Carbon t`, `Carbon ha` and `Carbon t C/ha` refer to VRI. Use the explicitly labelled hybrid and dot columns for the new estimates.

Each fit uses synthetic dimensions with [Canada's NFI individual tree calculator](https://nfi.nfis.org/en/biomass_calc). These PGMaps approximations use BC ecozone 14 as a fixed reference, except jack pine (9). AC uses balsam poplar and FD uses interior Douglas-fir. The formula for each of wood, bark, branches and foliage in dry kg is `max(0, k + exp(a + b ln(DBH cm) + c ln(height m)))`. The coefficient order in treeMass.json is a, b, c, k. The four components sum to aboveground biomass. The editable fraction (default 0.47) gives tonnes of carbon per dry tonne. Roots, soil, dead wood, sequestration and avoided emissions are outside this calculation. A taper species override only affects timber.

The fitted inputs span 5–115 cm DBH and 10–50 m height. Values outside those marginal ranges are retained and counted. The envelope does not guarantee a realistic height and diameter pair for every species. Of 7,745 field stems, 29 cascara (KC) lacked a supported equation. Hybrid mass excludes them, while total stem counts retain them. Dot shares are normalized over supported stems. Exports include the model hectares, coverage counts, component stocks, fraction and equation source. The field **Mass donor mix** on the cell supplies the weights for a dot. No property or plot data are sent to NFI by the application.

| 9 ha sample | Dots dry t | Dots t C | Hybrid dry t | Hybrid t C | VRI t C |
|---|---:|---:|---:|---:|---:|
| Quesnel | 527.1 | 247.7 | 1,016.4 | 477.7 | 316.1 |
| Thompson | 572.5 | 269.1 | 1,242.2 | 583.8 | 625.4 |
| Omineca | 561.1 | 263.7 | 1,006.5 | 473.1 | 341.2 |

Removing VRI left both sets of results unchanged. See the model hectares below. These sample totals are experimental.

### Reproduce the checks

From the repository root run `python scripts/lidar/hybrid/tree_biomass.py --input synthetic.csv`. Submit the generated dimensions using the NFI calculator's file option. Save its CSV and run `python scripts/lidar/hybrid/tree_biomass.py --results results.csv --output fitted.json`. The first 28 combinations per species fit the power terms by least squares in kg. A maximum training residual over 1 kg enables a fitted intercept. The other 12 pairs per species give 216 held-out cases. Mean absolute error against the sum of the calculator's four rounded outputs was 0.499 kg per tree, maximum 1.658 kg. This checks reproduction of the calculator.

### Comparing the three estimates on BC plots

Run `python scripts/lidar/hybrid/check_biomass.py PATH_TO_REPLAY --dots --output scores` with the [expanded calibration folder](../scripts/lidar/hybrid/README.md). This writes two aggregate CSVs. Omit `--dots` to skip raster processing.

The test holds out one geographic group at a time across 130 plots in 78 groups. The dots use 3,831 LiDAR peaks, with diameter and species weights fitted without the held-out group. Each circular plot is one estimation unit. Seven plots have no peaks and contribute an empty sum for the detection test. The app leaves unsupported property estimates blank. The area-only method uses five canopy metrics. The hybrid also uses peak density, height and crown area descriptors.

| Aboveground dry biomass | Mean estimate (t/ha) | Mean absolute error (t/ha) | Mean error (t/ha) | Mean absolute error outside pilot regions (101 plots) |
|---|---:|---:|---:|---:|
| Sum of tree dots | 118.14 | 71.85 | −66.12 | 73.17 |
| Weighted area only | 178.23 | 47.02 | −6.02 | 50.40 |
| Hybrid | 184.06 | 42.61 | −0.19 | 45.92 |

The field lists averaged 184.25 dry t/ha. Hybrid estimates were closer than the dot sums on 90 of 130 plots. The reduction in mean absolute error was 29.24 t/ha (95% paired bootstrap interval 21.08–36.90, resampling geographic groups 10,000 times). Against the area-only estimate, the reduction was 4.41 t/ha (1.10–7.80). Intervals describe the held-out errors with fixed predictions. These plots have informed method development.

This measures how well the inventories reproduce biomass calculated from field tree lists with the same equations. It cannot verify individual stem identity, physical dry mass, the carbon fraction or accuracy on a new property. Use the hybrid for a provisional area total and the dots to review visible crown candidates.

## Workshop crosswalk

These are PGMaps analogues of the 2019 [Forsite workshop](https://www.cif-ifc.org/wp-content/uploads/2021/11/Craig-Robinson-LiDARForestOpertations-FPICIF-2019_v22-compressed.pdf). The presentation does not publish the original training data, equations, grades, breaks or camera parameters.

| Pages | Where to look | Limits |
|---|---|---|
| 7–13 | Exploded surfaces, surface comparison, contour intervals, slope, D8 drainage, canopy and profile | The stack projects three gridded surfaces with exaggerated relief. The 1 m and 20 m contours derive from the same ground. Flow follows steepest descent to a pit or raster edge. An outlet selects contributors inside this window. No historical reconstruction, depression filling, diversion confirmation or true 3D returns in this run. |
| 15–18 | Winter cover, age, closure, height, leading species and hectares by screen class | Editable sensitivity screen, default age 80 years, height 15 m and closure 40%. The alternate screen uses P95 and cover above 3 m. Neither is the unpublished cc_50 function or a wildlife determination. |
| 20–25 | Squares or hexagons, estimation methods, crown outlines, height and DBH chart | Individual locations are raster peaks. Local species are stand proxies. No physical stem IDs, intensity or stereo training library, pathology, subcanopy species classifier or species-coded LAS. |
| 26–32 | Select a crown for taper and cuts. Log products and value compares two distinct schedules | KBEC taper and illustrative optimized cuts. Test operating cost in the sidebar. No defect model, cruise sign-off, appraisal or mill reconciliation. |
| 34–41 | Inventory, timber and crown comparisons, attributes, 2 m classes and species cohorts | Fitted plot donor scenario. New review dots must have separate peak evidence. Expected missing trees have no confirmed coordinates. |
| 43–50 | Species shares, top height, density and stand boundaries | Purple VRI and cyan proposed polygons. SX remains separate from SB and SW. Stands can cross roads, water and administrative lines. |
| 52–59 | Draw profile, 20 m intervals, grade, terrain length and nominal corridor footprint | Width × horizontal length before overlaps. No productive-area deduction, automatic route optimization or safety certification. Road design, field checks and visibility studies are separate tasks. |
| 60–66 | GIS and CSV handoff | Deployment decisions, ROI and strategic planning require operating records. |

## Computation and evidence

BC Albers EPSG:3005 with a fixed 400 m² lattice. Polygon clipping preserves holes and separates disconnected pieces. Full cells provide predictor context. Observed area excludes missing pixel intersections. A cell needs at least 95% valid context and 95% valid clipped ground. Cells with no full-cell height above 10 m do not receive transferred stems. A scored cell outside any predictor range remains in totals and is flagged. The cover field counts pixel centres in the clipped piece. Tiny slivers can have no centre. Totals apply to model hectares. A blank means unknown.

The 0.4 m Gaussian, eight-neighbour markers and watershed operate before boundary clipping. Each eligible basin contributes its highest raw pixel above 10 m and its buffered crown area. One candidate per apex is assigned by pixel centre. Classifier inputs are cover above 3 and 10 m, P95, mean and standard deviation, peaks per ha, average peak height and crown area, and peak height standard deviation. The forest averages 160 terminal-node donor distributions trained on 130 public plots. The area-only comparison uses four weighted neighbours in the first five descriptors. See [calibration](../scripts/lidar/hybrid/README.md) and [validation](../scripts/lidar/hybrid/validation.md).

Each donor stem represents donor weight × valid cell ha / donor ha. Mean DBH is weighted by stems, QMD is its root mean square, Lorey height is basal-area weighted and top height uses up to 100 largest diameters per ha. DWB is net divided by gross. Net piece is net volume per merchantable stem. Rank cohorts divide merchantable stems by height into 20%, 30% and 50% with fractional ties. Donor species are separate from VRI. The VRI carbon comparison uses majority VRI polygon biomass (stem, bark, branches and foliage) times the selected fraction. No crown-level status is inferred from dead stem density.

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
