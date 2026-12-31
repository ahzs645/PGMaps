# Corridor maps and tabletop models

> **Generated files.** The generators below write into the `vendor/bcdatamapper` submodule, under `datascrapers/corridor/output`, and the site loads them from `/data/corridor/` ([data hosts](data-hosts.md)). A file name without a folder means the one there. Commit and publish a new edition in bcdatamapper before PGMaps asks for it. The small manifests and `parcel-years.json` stay beside their readers in `src/pages/dev-corridor`.

Use **Explore BC maps** in the [corridor](/dev/corridor) sidebar, **More** on a phone, or the search palette. Leaving the [corridor replay](corridor-twin.md) also leaves its scenario clock.

| View                                             | Start here                                                                          | Try this                                                                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [Live city](/dev/corridor?view=city)             | Downtown Prince George, local time, independent readings and infrastructure cutaway | [Pin the lens](corridor-live-city.md), find City Hall or compare inventories.                                                              |
| [Site diagram](/dev/site-diagram/)               | A 3D site, sun paths, shadows, wind, objects and 27 colour palettes                 | [Make a seasonal comparison](corridor-site-diagram.md) or open a Live city selection as a study.                                           |
| [Mining](/dev/corridor?view=mining)              | BC inventory, site records and bedrock                                              | Choose [Mount Milligan](/dev/corridor?view=mining&feature=mount-milligan), then open the terrain model.                                    |
| [Forests](/dev/corridor?view=forests)            | Gross harvest, recorded planting, fire history, current reports and satellite loss  | Inspect an individual mapsheet. Compare [2023 perimeters](/dev/corridor?view=forests&mode=fires&fire=perimeters&year=2023) with incidents. |
| [Energy](/dev/corridor?view=energy)              | Plants, turbines, dams, transmission, solar, hydro agreements and awards            | Compare the [Prince George solar point](/dev/corridor?view=energy&mode=solar&feature=prince-george) with regional estimates.               |
| [Wind and solar](/dev/corridor?view=screening)   | Six stages of an area calculation                                                   | Change the wind threshold or permitted distance to a line. Pick a location on the plan view.                                               |
| [Tabletop](/dev/corridor?view=tabletop)          | Five mine landscapes, downtown, a tower and a span                                  | Choose a map feature, compare dated images or export an elevation model.                                                                   |
| [Transmission](/dev/corridor?view=prince-george) | Existing [line studies](corridor-data.md)                                           | Inspect a fitted span, profile and 3D parts.                                                                                               |

## Returning to work in progress

While you stay on this Corridor page, a visit to another view keeps your replay branches and named simulations in memory. Returning to the same site restores the clock paused. A different site starts at its own simulated now. Prince George and McBride retain their own reading pins, plans, acknowledgements, selections and timeline steps. The LiDAR span and satellite pass selections are independent. You can [study their locations](corridor-site-diagram.md#move-between-corridor-views) and return to the same records. A full reload or leaving Corridor ends this in-memory visit. The [replay](corridor-twin.md) separately keeps its tab-scoped mission and decision records.

## Common tools

The provincial views use the GeoToolkit MapLibre workspace. The active topic, year, filters and selection are in the URL. Move among locations with the map, list, table, tour or previous and next controls. The Gallery supplies related layers with their own coverage and licences. Their dates stay fixed as the history slider moves.

For a ground section, choose **Measure** and finish a line with terrain enabled. The 81 samples and GraphKit cursor refer to the same line. The profile removes the visual terrain multiplier. Missing or zero heights leave gaps. Climb and descent stop at each gap. Elevation resolution depends on the zoom. Use the profile for orientation.

The explorer's Effect registry loads individual registers on demand. It reuses parsed data while mounted, including across time and camera changes. Missing imagery, terrain or live services can limit the display independently of the local registers.

## Mining and bedrock

The 2025 NRCan register contributes 25 producing records, 23 exploration projects and three smelters. A point does not delineate permitted works. [Geology](/dev/corridor?view=mining&mode=geology) gives a five-class overview of BC Geological Survey bedrock. The surface samples the 2,668 original bedrock units on a 2,048 × 1,664 grid in Web Mercator. Cell width varies with latitude from about 690 to 920 m. Unclassified cells stay transparent. Mine cards use the original point lookups. Three producing points have different rock classes from the centres of their map cells. Five differ by unit. Use the point record for the specific location.

**Inspect a mine.** The five **3D** links in the bottom rail and the active record open a closer terrain view. The links from Bedrock retain a geological surface. On [Mount Milligan](/dev/corridor?view=tabletop&model=milligan&site=1&layers=water,service), choose a surface and a viewpoint, tap the ground or measure a line. The card gives relief across the entire sample window, independent of the camera. **Tabletop & AR** returns to the physical model with the same surface, layers and named viewpoint. **BC map** returns to the provincial record.

The five [local bedrock extracts](../src/pages/dev-corridor/tabletop/bedrock/README.md) use the original BC Geological Survey polygons. They cover 266,571 supported nodes, with 3,305 terrain gaps. Each rock-unit viewpoint selects a supported location in a mapped unit. The [Late Triassic example](/dev/corridor?view=tabletop&model=milligan&site=1&surface=bedrock&focus=unit-4536) is one of five units in the Mount Milligan crop. Original map scales range from 1:50,000 to 1:250,000. The grid does not determine which material is exposed at a particular face.

## Forests

Choose a year, then switch topics to compare the province in that year. Try [2017 fires](/dev/corridor?view=forests&mode=fires&year=2017), **Satellite**, then **Harvest**. Satellite stops at 2025 and starts with the 2000 canopy baseline. Wildfire opens the earliest perimeter year for dates before 1917, the perimeter archive through 1949, incidents from 1950 to 2025 and the separate season snapshot for 2026. Current reports have no historical cursor. Opening a topic directly without a chosen year keeps its own starting view.

- **Harvest.** The playhead spans 1900–2026. Each of 3,972 BCGS mapsheet columns grows with cumulative gross opening area. Colour is the share of counted openings with a first planting by that year. The source is RESULTS first denudation code L. The sheet also reports the most common biogeoclimatic zone and previous age classes 8–9 where at least 60% of the area has a reported class. An opening can include uncut areas. Planting records alone cannot establish regrowth.
- **Incidents.** The [BC Wildfire Service incident register](https://catalogue.data.gov.bc.ca/dataset/e2dadc60-292f-4d98-b42b-56ca9e4fe694) covers 1950–2025. It opens with 4,481 fires of at least 100 ha. [Include fires from 10 ha](/dev/corridor?view=forests&mode=fires&minHa=10) for 12,361 records, or [exclude exactly 10 ha](/dev/corridor?view=forests&mode=fires&minHa=over10) for 12,007. In 2023 these choices give 252, 409 and 401 fires respectively. Missing sizes cannot qualify for a threshold.
- **Perimeters.** A [separate register](https://catalogue.data.gov.bc.ca/dataset/22c7cb44-1463-48f7-8e47-88857f207702) covers 1917–2025. It has 8,585 outlines from 100 ha, [18,517 from 10 ha](/dev/corridor?view=forests&mode=fires&fire=perimeters&minHa=10) and 18,477 over 10 ha. Each register applies the threshold to its own reported areas. The smaller records load only on request. If a file fails, the larger records stay available with a retry. The map fades the previous five years and simplifies outlines by up to 250 m for regional display.
- **Compare a fire.** Select an [incident](/dev/corridor?view=forests&mode=fires&year=2023&feature=G90288) or an outline and follow its matching year and fire number to the other register. The incident for G90288 reports 290,073.32 ha and the perimeter reports 768,915 ha. Some incidents have multiple outlines, others none. Overlap and repeated fire numbers make the sum of perimeter areas unsuitable as a net burn estimate. Fixed-size rings locate perimeters under 100 ha at province scale. Select a ring to see its outline. If a higher size threshold removes the selected record, the map returns to the province.
- **[2026 so far](/dev/corridor?view=forests&mode=fires&fire=season).** The [BCWS season snapshot](https://catalogue.data.gov.bc.ca/dataset/2790e3f7-6395-4230-8545-04efb5a18800) taken 29 December 2026 includes all 1,482 reports classified as Fire, of which 1,478 were marked Out. Reported incident sizes total 477,829.04 ha. Select a status to filter the map and totals. The fire year comes from BCWS. Dates that conflict with the fire year or the reported end date are flagged for review. The separate current-season outline overlay in Layers has its own date and coverage.
- **Current.** [Active reports](/dev/corridor?view=forests&mode=fires&fire=current) include all sizes with a status other than Out. The last dated result remains visible if a refresh fails. The 29 December 2026 fallback had four open reports, all under control. Check the [official map](https://wildfiresituation.nrs.gov.bc.ca/map) for safety information.
- **Satellite.** The [BC overview](/dev/corridor?view=forests&mode=loss&scale=bc) starts from land with over 30% canopy in 2000, using [Hansen Global Forest Change v1.13](https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html). Native pixels in the BC mask give a baseline of roughly 67.16 million ha and 12.35 million ha lost in 2001–25. The largest year is 2023 at about 1.36 million ha. On the map, 487,525 overview cells show the largest annual loss through the chosen year, with ties assigned to the earlier year. Select a GraphKit bar or move the playhead to see the corresponding area. At zoom 11 and above, the [local viewer](/dev/corridor?view=forests&mode=loss) reads unfiltered native loss pixels, including low-canopy areas and places outside BC. Blanks can be missing observations. Fire, harvest and loss can describe the same ground. Do not add these measures.

## Energy

Use [Open wind & solar screening](/dev/corridor?view=screening&resource=wind&plan=1) below the topics for the province-wide wind result. The map combines the 100 m wind test with line reach, slope and protected-land settings. Choose **Solar** or **Either** there to change the resource test. The separate [six-stage overview](/dev/corridor?view=screening) opens with both resources in 3D.

In **Plants**, turn on [Existing grid](/dev/corridor?view=energy&network=1) to inspect generation, turbines, dams and mapped lines together. Each inventory retains its units and dates. Only plants count toward the installed MW total. Use the individual layers, record search or regional tour to narrow the view.

The August 2017 NACEI archive has 170 distinct BC plant records with 18,987.6 MW installed. Retired facilities can appear. The 2025 NRCan inventory has 300 turbines, some at plants already counted. Other layers show 97 active dams at least 15 m high and 22,549 km of mapped transmission routes. A line cannot establish power flow, connectivity or available capacity. Compare the current local situation with the operator before relying on an archived record.

Choose [Wind at Sukunka](/dev/corridor?view=energy&mode=turbines&feature=SKK1), then use **Front** and **Spin** to inspect the rotor. The 300 records in the [Canadian Wind Turbine Database](https://open.canada.ca/data/en/dataset/79fdad93-9025-49ad-ba16-c26d718cc070) span 11 projects and 747.2 MW of rated capacity. At Sukunka the 135 m hub and 127 m rotor give a top tip at 198.5 m, assuming a level base and vertical rotor disc. The area swept by a full turn is π times the square of half the diameter. Compare diagrams on the common 200 m ruler. At map scale the symbol size is limited for readability. Neither the speed of the illustration nor the orientation records field conditions.

The solar topic compares 365 NRCan community estimates for a south-facing system at latitude tilt. At 1,100 kWh/kWp per year and 25 km from a transmission line, 156 points pass both tests. Prince George is at 1,056 kWh/kWp per year and 1,582 m from a line. The distance uses the original geometry in BC Albers. The route on the map is simplified.

[Run of river](/dev/corridor?view=energy&mode=run-of-river&feature=ashlu-creek-water-power) includes the 17 non-storage hydro agreements of at least 30 MW in BC Hydro's [1 April 2026 list](https://www.bchydro.com/work-with-us/selling-clean-energy/meeting-energy-needs.html). The totals are 1,490 MW and 5,383.9 GWh/year. Fourteen agreements match 15 plant points because East Toba and Montrose share an agreement. Three have community markers. Stream highlights come from the Freshwater Atlas within 5.5 km of a match. They establish local stream geography only. Diversions, penstocks and flow speeds remain unknown.

[Future](/dev/corridor?view=energy&mode=future&year=2033) shows 14 awards, 13 wind and one solar. The published totals are 2,793 MW and 8,325 GWh/year. The two cumulative series assume every visible project proceeds. For the ten 2024 awards they use the first and last months of the [delivery window](https://www.bchydro.com/work-with-us/selling-clean-energy/2024-call-for-power/qas.html), October 2028 and October 2031. Both use FY2033 and FY2034 targets from Table 5 of the [public filing](https://www.bchydro.com/content/dam/BCHydro/customer-portal/documents/corporate/regulatory-planning-documents/regulatory-filings/epa/2026-08-07-2025-call-for-power-epa-application.pdf) for the other four awards. BC Hydro applies attrition in its own planning. Community markers and projections cannot establish turbine sites, construction starts or verified operation.

## Wind and solar screening

**Layers** separates the stages in 3D. **Map** supports a north-up inspection and works without WebGL. The calculation runs in both. The GraphKit reach plot, threshold controls and selected cell use the same result.

1. Start with 947,951 one-square-kilometre cell centres inside the NTS mainland and island mask, including inland water. The common sample has data for 943,251. The 4,700 unscored cells stay in the denominator.
2. Apply a 7.0 m/s minimum to the Global Wind Atlas v4 mean at 100 m. At the defaults 157,872 cells meet it.
3. Apply 1,100 kWh/kWp per year to the lower edge of the NRCan solar class. 181,111 meet it. The **Either** union has 324,605.
4. Limit straight-line reach to 25 km from mapped BC transmission. 154,982 cells remain.
5. Exclude 10,607 cell centres in BC provincial parks, ecological reserves and protected areas. The optional slope rule uses a mean derived from Terrarium samples and rejects values at or above the chosen limit.
6. Of 37,871 wind and 114,080 solar passes, 7,576 qualify under both tests. Count those once to obtain 144,375 km², 15.2% of the original mask.

The grid uses BC Albers, EPSG 3005. The Energy solar topic uses separate community points. Estimates cannot determine site eligibility, rights, consultation, tenure, interconnection, construction cost or energy production. A one-kilometre centre can miss a narrow exclusion. The sources dialog lists upstream data and terms including [Global Wind Atlas](https://globalwindatlas.info/en/download/gis-files), DTU, World Bank Group, Vortex and ESMAP, adapted under CC BY 4.0.

## Tabletop

Orbit or drag each model and read its physical size, ground window and scale. The default mine relief is raised 1.5 times. Add `&height=1` for true height. Select a viewpoint to enable its layer. **Profile** accepts two ground picks or the centre line. A grid sample needs support from at least half its source pixels. Grey display fill supplies no elevation to a measurement. The highest and lowest supported samples refer only to the window.

| Model                                                                | Horizontal scale | Terrain and displayed grid                          | Sentinel-2 imagery           |
| -------------------------------------------------------------------- | ---------------- | --------------------------------------------------- | ---------------------------- |
| [Gibraltar](/dev/corridor?view=tabletop&model=gibraltar)             | 1 to 9,000       | LidarBC 2024, 16 m                                  | 9 Aug 2019 and 7 Aug 2024    |
| [Highland Valley Copper](/dev/corridor?view=tabletop&model=highland) | 1 to 14,000      | NRCan MRDEM-30, 30 m                                | 6 Aug 2019 and 24 Aug 2025   |
| [Fording River](/dev/corridor?view=tabletop&model=fording)           | 1 to 7,000       | LidarBC sheet labelled 2016, southern section, 14 m | 5 Aug 2019 and 23 Aug 2025   |
| [Mount Milligan](/dev/corridor?view=tabletop&model=milligan)         | 1 to 7,000       | LidarBC 2025, 12 m                                  | 10 Aug 2019 and 28 Aug 2025  |
| [Willow Creek](/dev/corridor?view=tabletop&model=willow)             | 1 to 6,000       | LidarBC 2025, 12 m                                  | 23 July 2019 and 25 Aug 2025 |

GeoToolkit computes Horn slope from the projected terrain. Both image dates use the same terrain. Their colours can show surface differences. They cannot measure cuts, fill, production or elevation change. Contains modified Copernicus Sentinel data 2019, 2024 and 2025. The five overlays contain 269 clipped ways © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. Downloads and attribution accompany the separate overlay files. The maps are incomplete and can have different dates from the surveys.

**Read a mapped feature.** Select [Gibraltar Mine Road](/dev/corridor?view=tabletop&model=gibraltar&layers=road&focus=42470999), choose a part and open **Ground profile**. Its two visible parts total 4,073 m in plan. On a phone, tap near a visible line to select its nearest section. The terrain pin stays on the grid sample nearest the tap. Where lines overlap, choose a viewpoint or zoom in. The line follows the mapped bends. The chart samples the ground beneath them, including under bridges and elevated conveyors. Only 41 outlines pass the checks for a complete, simple building footprint. The [Highland Valley maintenance shop](/dev/corridor?view=tabletop&model=highland&layers=building&focus=136942839) is one of them. Its area is the mapped footprint, independent of the elevation model.

**Watch the haul trucks.** Each mine has three haul routes with trucks that load at a digger, drive out, tip and come back empty. They are an illustration, not a live feed. A route's two ends were picked by hand from the relief. The way between them is the cheapest drive over the model's own terrain, where steep and sideways ground costs more and a mapped service road costs half. Trucks are drawn larger than life and move at 32 m/s, so that they show at this scale. They are on in the site view and off in the tabletop view. Switch them under **Layers**, or add `&trucks=1` or `&trucks=0` to a link. With reduced motion they stand still. Downloads and AR leave them out.

**Trace a profile.** Use **Trace** on a mapped or drawn ground profile to follow the white marker across the model. The chart and the marker share the same distance along the path. A full pass takes 18 seconds. It illustrates the elevation reading only. The marker disappears where the survey has gaps. Pause, move along the chart, or use Home, End and the arrow keys. With reduced motion, **Step** advances the cursor manually. Other examples include a [Highland Valley track](/dev/corridor?view=tabletop&model=highland&layers=service&focus=way-792608765), a [Fording River track](/dev/corridor?view=tabletop&model=fording&layers=service&focus=way-102227978), a [Mount Milligan track](/dev/corridor?view=tabletop&model=milligan&layers=service&focus=way-593383935) and [Willow Creek FSR](/dev/corridor?view=tabletop&model=willow&layers=road&focus=way-1230429584).

**Compare the surveys.** At [Mount Milligan](/dev/corridor?view=tabletop&model=milligan&surface=surveys), turquoise identifies the western strip with elevations in both 2021 and 2025. The grid covers 67,925 nodes. Each of the 3,783 paired nodes has all 144 underlying 1 m samples in both surveys. Grey means there is no comparison. Choose the 144 m or [1,776 m section](/dev/corridor?view=tabletop&model=milligan&surface=surveys&focus=long), or draw a section between two supported points. Move the chart cursor to find the corresponding location on the model. Choose **Difference** to see 2025 minus 2021. The choice follows the section into site and tabletop views, copied links and QR codes. This [840 m section](/dev/corridor?view=tabletop&model=milligan&surface=surveys&focus=line-30-108-30-178&difference=1) has only 192 m of shared coverage. The chart leaves the gap empty. The [survey notes](../src/pages/dev-corridor/tabletop/surveys/README.md) explain coverage, dates, datum and the strong dependence of height differences on slope. Local alignment, classification and sampling effects could produce apparent changes. No excavation quantity follows from these measurements.

**Check the regional record.** Use **BC map** to return to the selected provincial record. If you opened a Bedrock site from a shared link, **BC map** opens that mine on the provincial geology map. The published mine marker falls inside four terrain windows. At Fording River it lies about 874 m outside the southern crop. The year on that sheet is a delivery label. The project's acquisition window spans 2015–17, so the exact flight year is uncertain.

The local alternatives are a [downtown block](/dev/corridor?view=tabletop&model=downtown) at 1 to 1,600, a [T–002 tower](/dev/corridor?view=tabletop&model=tower) at 1 to 80 and a [T–002 to T–003 span](/dev/corridor?view=tabletop&model=span) at 1 to 850. These use the City and transmission data described above.

**Use a phone.** The QR code carries the chosen model address. A phone needs access to that address. In a mine site view, select **Tabletop & AR** to see placement options. GLB and USDZ files preserve physical dimensions. GLB includes the model credits. Use **Model + credits (ZIP)** to send either format with its source and licence information, especially for USDZ, which cannot retain the custom credit field in this exporter. Mine exports and AR use the elevation surface. Placement requests a WebXR AR session only after the user starts it. On a compatible device, aim at a level table and hold steady until the outline appears. WebXR checks only the centre. Check that the whole outline fits on the table, then tap to place or move the model. Apple Quick Look uses the generated USDZ. Device support, lighting and surface detection vary. Test the actual delivered HTTPS page on both platforms, including permission denial, repositioning and return to the map.

## Reproduction

The generated inputs are included. To reproduce this edition, keep the original dated source caches outside the repository. A fresh cache requests the providers' latest files and needs network access. RESULTS can acquire records after the 2026 cutoff, and BC Hydro can replace the 1 April 2026 supply lists at the same URLs. If an edition check fails, review the new files, dates, credits, joins, map labels and expected counts before changing the checks or publishing a new edition.

Run from the PGMaps root after [local setup](../README.md#local-setup), including the pinned `vendor/bcdatamapper` submodule for the ArcGIS reader. Use Node 22.21+, Poppler's `pdftotext` and Python 3.11+ with GDAL 3.10, GEOS and the packages below. These checks run offline. Set `PYTHON` to the interpreter with the GDAL bindings, for example `/usr/bin/python3` on Debian. Continue in the same shell once each check succeeds.

```sh
PYTHON="${PYTHON:-python3}"
"$PYTHON" -B - <<'PY'
import sys, numpy, pyproj
from lxml import html
from PIL import Image
from scipy.spatial import cKDTree
from osgeo import gdal, ogr, osr
if not __debug__:
    raise SystemExit("Enable Python assertions for the source checks")
assert sys.version_info >= (3, 11) and int(gdal.VersionInfo()) >= 3100000
assert ogr.GetGEOSVersionMajor() >= 3 and '/vsicurl/' in gdal.GetFileSystemsPrefixes()
for driver in ('ESRI Shapefile', 'OpenFileGDB', 'XLSX', 'GTiff', 'PNG'):
    assert gdal.GetDriverByName(driver) is not None, driver
assert 'ZSTD' in gdal.GetDriverByName('GTiff').GetMetadataItem(gdal.DMD_CREATIONOPTIONLIST)
print(sys.executable, gdal.VersionInfo('--version'))
PY
node --use-env-proxy --use-system-ca --input-type=module -e "import './vendor/bcdatamapper/datascrapers/lib/arcgis-layer.mjs'"
pdftotext -v
```

Set `CACHE` to an absolute path outside the repository. The sequence below preserves the 29 December 2026 season snapshot. `--history-only` builds both perimeter bands and skips the rolling BCWS current-season service. Historical incident points come from `resources.py`.

```sh
CACHE="${CACHE:?Set CACHE to an external cache directory}"
"$PYTHON" -B scripts/corridor/resources.py "$CACHE/resources"
"$PYTHON" -B scripts/corridor/geology.py "$CACHE/bedrock"
"$PYTHON" -B scripts/corridor/fire_history.py "$CACHE/fires" --history-only
"$PYTHON" -B scripts/corridor/loss.py "$CACHE/loss"
"$PYTHON" -B scripts/corridor/loss_test.py
"$PYTHON" -B scripts/corridor/energy_projects.py "$CACHE/energy"
"$PYTHON" -B scripts/corridor/screening.py "$CACHE/screening"
"$PYTHON" -B src/pages/dev-corridor/tabletop/prepare.py "$CACHE/plates"
"$PYTHON" -B src/pages/dev-corridor/tabletop/bedrock/build.py "$CACHE/bedrock"
"$PYTHON" -B src/pages/dev-corridor/tabletop/bedrock/verify.py "$CACHE/bedrock"
"$PYTHON" -B src/pages/dev-corridor/tabletop/surveys/build.py "$CACHE/plates"
"$PYTHON" -B src/pages/dev-corridor/tabletop/prepare_imagery.py "$CACHE/imagery"
"$PYTHON" -B src/pages/dev-corridor/tabletop/prepare_map.py "$CACHE/features"
npm test -- src/pages/dev-corridor --maxWorkers=1
npx playwright test tests/e2e/corridor*.spec.ts --workers=1 --project=chromium
```

To rebuild only the two season files, run `"$PYTHON" -B scripts/corridor/fire_history.py "$CACHE/fires" --season-only`. Exact reproduction needs the original BCWS feature collection in `$CACHE/fires/reports-2026.json`. The compact app file with the same name has a different format. After the service rolls over, a new request may no longer include the full 2026 season. Keep the saved snapshot if validation fails. Omitting both flags rebuilds history and season together.

The [city build](corridor-live-city.md) has its own dependencies. [Source notes](../src/pages/dev-corridor/resources/Sources.tsx) list the registers and provider links. Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc) and the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada). Consult each source's own terms for other materials.
