# Corridor watch — data and scenario notes

These notes cover the tower-by-tower views. The real-event replays have [their own](corridor-twin.md).

The [Prince George view](/dev/corridor?view=prince-george) displays 25 mapped towers on approximately 9.5 km of [OpenStreetMap way 104404323](https://www.openstreetmap.org/way/104404323). © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL 1.0. The first five positions were compared with LidarBC returns from two flights. The first four spans use 12 wire fits from July 2024. Outside that sample the heights and curves are modelled.

See [Build a 3D transmission corridor](corridor-replication.md) for downloads, processing, evidence limits, GeoToolkit APIs, a testing checklist and instructions for another region. The simulations use illustrative weather, alerts and missions. Neither site is suitable for navigation, dispatch, predicting an incident or assessing electrical clearances.

Only the first four spans have the July 2024 canopy strip. The 4,746 samples are representative upper-canopy points. The individual tree shapes and species are illustrative. See [canopy sampling](corridor-replication.md#rebuild-the-canopy) for the processing steps.

## McBride LiDAR spans and fire history

The **Corridor view** selector also offers the [McBride simulation](/dev/corridor?view=mcbride) and two independent historical views. Their records have no join to the fictional tower IDs, alerts or weather. The simulation and field data have different dates.

### July 2021 wire profile

Open [LiDAR spans](/dev/corridor?view=lidar). Use the span rows or arrow buttons to move between supports. **Side view** shows the sag. The dashed gold line is the historical public route. Teal indicates the selected fit. White dots in the lower profile are median centre-wire returns in 25 equal-length bins. The line through them is the fit. The grey profile uses local class 2 ground returns. The profile exaggerates vertical differences and uses CGVD2013. Map heights use the displayed terrain under each endpoint, so take measurements only from the survey data.

Four LAZ files were decoded for the first check, covering map tiles 093H039 2/3/3 and 093H048 2/2/3 in 2019 and 2021. Only the 2021 file for 039 and the 2019 file for 048 contained points inside the tested 190 m wide strips through those tiles. The other two index polygons intersected the route but the files contained no points in those strips. Always check actual returns before assuming complete coverage.

The fitted example uses [tile 093H039 2/3/3, 2021](https://nrs.objectstore.gov.bc.ca/gdwuts/093/093h/2021/pointcloud/bc_093h039_2_3_3_xyes_8_utm10_2021.laz) from [LidarBC](https://lidar.gov.bc.ca/pages/download-discovery), contract OP22BMRS001. The scan contains 61,691,700 points. Its classes are 1, 2 and 7. Flight line 21022 records GPS times on July 29, 2021. Scan coordinates use NAD83(CSRS) / UTM zone 10N (EPSG:3157) with CGVD2013 elevations. The file SHA-256 digest is `26647fa3de6aeba333632e8f39da02ad7674bf895493a1634ddb2414a01c4e5e`.

Five possible supports were picked manually from vertical returns and changes in the slope of three parallel upper traces. Adjacent supports are roughly 85–106 m apart. At this location the fitted supports are 31–33 m from the simplified route and 29–35 m from the original provincial vertices and segments. They could belong to a different line. The pole and crossarm symbols are schematic. The fitted curves cannot identify conductor material, rating, ownership or the number of circuits.

| Pair    |   Length | Sag across the three fits | Fitting returns | Held-out returns |
| ------- | -------: | ------------------------: | --------------: | ---------------: |
| P01–P02 | 106.05 m |               2.01–2.22 m |             386 |              159 |
| P02–P03 |  84.71 m |               1.35–1.42 m |             278 |              137 |
| P03–P04 |  87.56 m |               1.49–1.63 m |             323 |              129 |
| P04–P05 |  85.58 m |               1.39–1.56 m |             308 |              116 |

The fit uses unclassified returns more than 3 m above nearest ground and within 12 m of a ground return. Within each span, omit the first and last 1.5 m and gate the three upper traces by lateral position and a broad elevation envelope. Hold out the second, sixth and tenth tenths of each span before fitting. Fit linear lateral offsets and a robust quadratic in elevation, with fractional distance `t` from 0 to 1 and vertical sag `s`. The model is `z(t) = (1−t) z0 + t z1 − 4 s t (1−t)`.

The 541 held-out points had 0.028 m median absolute vertical residual and 0.091 m at the 95th percentile, using unrounded fit parameters. This is a same-scan check after manual selection and filtering. It cannot validate the location of the support bases, current wire sag, safety clearances or utility specifications. The page rounds fitted parameters to millimetres for storage.

[BC Hydro – Electrical Utility Data](https://catalogue.data.gov.bc.ca/dataset/bc-hydro-electrical-utility-data) lists structure, pole, overhead line and circuit records. Access requires a Data Sharing License Agreement through [ICI Society](https://www.icisociety.ca/members/apply-for-membership/). Request IDs and coordinates for both candidate lines, a vertical datum, attachment elevations, conductor type and sag tables from the operator. Check the licence for display and redistribution permissions before using that export. No restricted records were accessed.

### May 2023 satellite replay

Open [Fire history](/dev/corridor?view=fire). Play advances one satellite pass at a time. Each pass receives equal screen time, regardless of the gap in reported timestamps. The time labels preserve the archive's report times. Yellow points show the selected pass and smaller rust points show earlier passes. Selecting a point or sidebar row revisits its pass. The checkbox independently controls the later perimeter.

- BC Wildfire Service [historical perimeter](https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical) for G30210 records a fire date of May 4, 2023 and 1,006.4 ha. The ground GPS track is dated May 12, version 2023051201, feature 3523996. This is a single outline. A copy was simplified at 15 m for display in the app.
- The [Fire M3 archive](https://cwfis.cfs.nrcan.gc.ca/downloads/hotspots/archive/) contains `2023_hotspots.zip`. Use the original polygon and retain May 4–12 detections inside it or up to 1 km outside it. The selection produced 24 points in five passes, with counts of 2, 9, 1, 9 and 3. These are thermal pixels associated by time and proximity. They can include other heat sources. Gaps between satellite passes do not indicate the absence of fire.
- The outline cannot be treated as the fire extent on May 5 or 6. Actual progression polygons, weather, fuel and incident observations are still needed for a spread reconstruction. The later perimeter and nearby heat detections do not establish damage to a line or when a fire reached it.

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61). Satellite source under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada) is Canadian Forest Service. Canadian Wildland Fire Information System (CWFIS), Natural Resources Canada, Canadian Forest Service, Northern Forestry Centre, Edmonton, Alberta. https://cwfis.cfs.nrcan.gc.ca.

## Reading the timeline

The scenario spans August 14, 2025 in local time through midnight on August 15. Nine samples per condition are interpolated every 15 minutes. The risk bands use the same one-decimal reading as the popup. Grey bars are simulated wind in km/h. Amber and red diamonds mark increases to medium and high risk. **Next** jumps to the next increase and selects that condition. **Now** returns to the fixed 09:00 reference time. Neither fetches a live observation.

A range change retains the selected instant. A jump outside the visible range restores the full day. Manual scrubbing pauses playback. At 1× each step takes 600 ms, at 2× it takes 300 ms and at 4× it takes 150 ms, subject to rendering speed. The sidebar trend always shows the full day. Plans and acknowledgements are local session state and survive rewinding.

In [Prince George](/dev/corridor?view=prince-george), select **Wildfire**. At 09:00 the simulated front is 0.9 km from T–008 and spans 6–10 are red. At 15:00 the distance reaches zero and stays there. Rewind to 00:00 and check for 2.2 km, a blue low-risk reading, and no red wires. The north edge of the schematic polygon follows the marker. These colours use assigned span ranges, independent of polygon intersections. Scrolling through time leaves the 2024 gap profile unchanged.

In [McBride](/dev/corridor?view=mcbride), select the 08:15 wildfire diamond. The popup and sidebar should both read 30 ha and spans 45–50 should be red. Step back to 08:00 and check that the risk becomes medium. From 09:00 the next event should be flooding at 13:45 with a 4 m reading. Use End on the full timeline to verify the new date at midnight.

For multi-day outlooks, store observation time, forecast issue time, valid time, source, units, quality flags and available horizon separately. Leave missing periods blank. Separate forecast runs from alternative intervention scenarios. A past replay must only use forecasts available at that time.

## Reproducing the McBride route

Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content?id=A519A56BC2BF44E4A008B33FCF527F61).

- [BC Transmission Lines](https://catalogue.data.gov.bc.ca/dataset/bc-transmission-lines) is the provincial WHSE_BASEMAPPING.GBA_TRANSMISSION_LINES_SP layer. This [GeoJSON query](https://delivery.maps.gov.bc.ca/arcgis/rest/services/mpcm/bcgwpub/MapServer/130/query?where=1%3D1&geometry=-120.52%2C53.22%2C-119.99%2C53.47&geometryType=esriGeometryEnvelope&inSR=4326&outSR=4326&outFields=*&f=geojson) returned a 113.131 km feature with OBJECTID 1115481, dated 2016-12-14. Owner was “Unknown” and circuit fields were empty. The catalogue states that voltage is withheld from the public dataset. Recheck layer and feature IDs when refreshing.
- For [the display line](../src/pages/dev-corridor/mcbride.ts), reverse to run west to east, keep vertices between longitudes −120.48 and −120.00 inclusive, round to six decimals, then simplify 526 vertices to 51 with Douglas–Peucker at 12 m. The local approximation uses 66,400 m per longitude degree and 111,195 m per latitude degree. The retained line is about 41.045 km.
- [The model](../src/pages/dev-corridor/transmission.ts) places 118 illustrative supports along that line at about 351 m spacing. At inspection scale the 44 m lattice supports carry six phase wires with 8 m parabolic midspan sag and two shield wires with 5 m sag. Overview zoom enlarges towers for visibility. The page samples the rendered, vertically exaggerated terrain. Wire colours represent assigned scenario groups, independent of perimeter intersections.
- [World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) and [AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) provide the backdrop. Their acquisition dates and vertical accuracy may differ. The model is generated in code, with no bundled third-party mesh. [Mednios’s tileable tower](https://sketchfab.com/3d-models/none-cbeec33de6d64374b6d22de2749c1313) is a possible CC Attribution alternative. Its download requires authentication.

## Further evidence for McBride

1. **Start with one verified span.** Request a utility export with stable tower and circuit IDs, surveyed XYZ foundations and vertical datum, attachment coordinates, conductor and insulator type, tension or sag curves, survey date, right-of-way polygon, access points and vegetation limits. Check the two structures against imagery and a recent point cloud before scaling to the whole corridor.
2. **Ground and canopy.** [LidarBC](https://lidar.gov.bc.ca/pages/download-discovery) has candidate tiles along the route. Inspect a sample of raw returns against the survey and compare acquisition years before estimating canopy height or training any classification. [VRI](https://catalogue.data.gov.bc.ca/dataset/2ebb35d8-c82f-4a17-9c96-612ac3532d55) provides stand context. Wire clearance needs current measured conductors and canopy plus load, temperature and wind conditions.
3. **Add a real time series.** [Fraser River at McBride, 08KA005](https://api.weather.gc.ca/collections/hydrometric-stations/items?STATION_NUMBER=08KA005&f=json) is active. The [real-time endpoint](https://api.weather.gc.ca/collections/hydrometric-realtime/items?STATION_NUMBER=08KA005&limit=3&f=json) returned level, discharge, timestamps and flags. The station uses an assumed datum. Establish a surveyed transformation and hydraulic model before comparing gauge stages to CGVD2013 terrain or inferring tower inundation. Use archived observations for the 2025 replay.
4. **Fire progression and time to impact.** Use [current](https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-current) and [historical](https://catalogue.data.gov.bc.ca/dataset/bc-wildfire-fire-perimeters-historical) BC fire polygons with observation timestamps, [CWFIS](https://cwfis.cfs.nrcan.gc.ca/datamart) inputs, fuel moisture, local winds and a validated spread model. [The station search](https://api.weather.gc.ca/collections/climate-stations/items?bbox=-120.65,53.13,-119.85,53.51&limit=50&f=json) returned five records without hourly coverage. Evaluate [ECCC HRDPS](https://api.weather.gc.ca/collections/prognos-hrdps-realtime?f=json) for short forecasts and longer-range ensembles for outlooks. Validate on past events and show uncertainty.
5. **Slope and pipeline evidence.** Evaluate [Sentinel-1](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-1) radar time series with ground control and sensors. [Sentinel-2](https://dataspace.copernicus.eu/data-collections/copernicus-sentinel-missions/sentinel-2) can screen large changes. Detecting small excavations requires dated, co-registered high-resolution or drone images. [BCER segment permits](https://catalogue.data.gov.bc.ca/dataset/oil-and-gas-commission-pipeline-segment-permits) and [ParcelMap BC](https://catalogue.data.gov.bc.ca/dataset/parcelmap-bc-parcel-polygons-ogl) can supply context. Obtain as-built alignments, registered easements and permitted work records to assess encroachment.
6. **Actions.** Link verified assets to incident IDs, work orders, availability, inspection tracks, imagery rights and status histories. Keep acknowledgement and planning local until a real authorised workflow exists.

## McBride LidarBC coverage check

Query the [public index](https://services6.arcgis.com/ubm4tcTYICKBpist/arcgis/rest/services/LiDAR_BC_S3_Public/FeatureServer) with the simplified route as an Esri polyline in EPSG:4326 and the intersects relation. The existing BCDataMapper LidarBC availability scraper uses this service. Test footprint containment every 100 m along the line from 0 through 41.0 km.

| Indexed product                | Files | Sample points inside a footprint | Approximate size |
| ------------------------------ | ----: | -------------------------------: | ---------------: |
| 2019 LAZ                       |    24 |                        260 / 411 |          2.90 GB |
| 2021 LAZ                       |    29 |                        351 / 411 |          7.72 GB |
| Combined point clouds, layer 4 |    53 |                        411 / 411 |         10.62 GB |
| 2019 1 m DEM, layer 6          |     4 |                        346 / 411 |          2.59 GB |

The two cloud vintages overlap, with 37 distinct map tile IDs across the 53 files. All 57 product URLs returned HTTP 200 to metadata requests. The index lists no conductor (14) or transmission tower (15) classifications. Unclassified returns may contain both. The check covers file availability and footprint geometry only. It does not verify the 13.21 GB of point and raster content, positional accuracy, completeness or current conditions. The app does not download the inventory on load.
