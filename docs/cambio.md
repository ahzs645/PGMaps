# Stream explorer

Open [the map](https://pgmaps.ahmadjalil.com/dev/cambio) or choose **Stream explorer** in the development library. The book button opens the field guide.

Choose **Watershed analysis** for the [drainage, annual peak, infrastructure and steady-flow workflow](hydrology-analysis.md). Its calculations are independent of the B.C. layers described below.

## Follow a tributary

1. Start at Marguerite in the Cariboo. The arrows point downstream. Follow the yellow Tingley Creek line into the Fraser. Compare its order with the main river. In Strahler ordering two branches of equal order make a branch one order higher. When unequal orders meet, the larger order continues. Colour describes network structure, independent of today's flow.
2. Select a reach to see its ID, mapped length, gradient, contributing area and elevation profile where available. Try minimum order 6 to separate larger channels from headwaters. Use **All orders** or **Reset** to bring the tributaries back.
3. Choose **Find upstream boundary** to check for a polygon at the *downstream end* of that reach. A crossing within the reach can be some distance away. At a zero route measure with a known positive length, the lookup moves up to 1 cm inside the reach (at most half its length). This avoids ambiguous mouth lookups. The boundary GeoJSON records the queried measure. The stream export keeps the original value.
4. Select the nearby gauge or search **Browse data** for `08MC018`. Check the update time, discharge in m³/s and level in metres above the station's own reference datum. Open the official hydrograph for observation times and trends. A gauge describes its own site. The app makes no stream-to-gauge assignment by proximity.

For example, the public data checked for Tingley Creek segment `703351060` gave 2,123 m of channel, order 5, a 7.41% gradient and 110.35 km² upstream. The outlet polygon covered 109.19 km². The segment estimate uses whole watershed units and the separate outlet query can refine the boundary. Those two values answer slightly different questions. The nearby Fraser segment `703350732` was order 9.

## Relationship to Cambio

BGC Engineering's [2021 Cariboo Regional District Flood Hazard Assessment](https://www.fraserbasin.bc.ca/_Library/TR_Flood/CRD_Flood_Hazard_Assessment_2021_Final_Web.pdf#page=40), Appendix A.2.4, figures A-4 and A-5, describes the workflow. The Fraser Basin Council [describes access to Cambio](https://www.fraserbasin.bc.ca/regional-work/thompson-region/thompson-flood-projects/). This independent implementation uses public services. It has no connection to a private Cambio workspace.

| Information | Documented Cambio source | Source used here |
| --- | --- | --- |
| Network | National Hydro Network processed in BGC River Network Tools | B.C. [Freshwater Atlas](https://catalogue.data.gov.bc.ca/dataset/freshwater-atlas-stream-network) with [fwapg stream attributes](https://features.hillcrestgeo.ca/fwa/collections/whse_basemapping.fwa_streams.html) |
| Catchment | RNT cumulative area | fwapg upstream area and a separate [watershed at measure](https://features.hillcrestgeo.ca/fwa/functions/postgisftw.fwa_watershedatmeasure.html) query |
| Gauges | Water Survey of Canada via RNT | [B.C. River Forecast Centre station service](https://www.arcgis.com/home/item.html?id=606341c799ca40268dbe7eed39541bb9) and [Water Survey of Canada](https://wateroffice.ec.gc.ca/report/real_time_e.html?stn=08MC018) links |

IDs, segmentation, catchment estimates and frequency methods can differ. This tool is for exploration and preliminary screening only. It does not reproduce BGC's models, flood extents, hazard ratings, asset exposure or alerts. Obtain site-specific measurements and independent assessments for design or safety decisions.

## Interpret the data

The upstream area is a segment attribute. A first-order stream can drain land even when it has no mapped tributaries. The Freshwater Atlas can supply an area without returning a polygon at that outlet. Only a returned boundary can be hidden or downloaded. **Try again** appears after a failed request. An empty result has no retry prompt.

- The B.C. adapter reverses the coordinates and their elevations once because FWA route measures increase away from the mouth. It converts the gradient fraction to percent and hectares to km². The profile uses mapped vertex elevations and horizontal distance along the line. It can contain flats and local rises.
- Gauge colours group **published flow return periods**. For example a 5-year annual peak has an estimated 1 in 5 chance of being equalled or exceeded each year. A period describes rarity at a station. It cannot predict the next flood or the chance of a property flooding. The map retains missing levels and discharges and never estimates a period from a single reading. Grey includes unclassified stations, NO RTP and NO DATA.
- Check the source update time in UTC. The service can lag and its update time need not be the time a measurement was taken. WSC observations are provisional. The page marks missing, future or more than 24-hour-old timestamps as stale and checks age every minute. **Refresh gauges** asks for the latest published feed. The regional feed can contain up to 2,000 records per request and the app warns if it was truncated.
- Contains information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc). Retain source credit with exports.

## Use it elsewhere

The stream query starts at zoom 8 (`MIN_ZOOM`). The minimum order is 6 at zoom 8, 5 at 9, 3 at 10 and 1 from 11 up (`minOrder`). Orders above 11 use the final colour. `useViewWindowRead` keeps the last answer while reading a window 1.5 times the view at each whole zoom. It checks a 10% edge margin, throttles requests during movement to one every 250 ms, settles after 100 ms and cancels superseded reads. Queries time out after 20 seconds. The map draws up to 2,000 streams (`STREAM_LIMIT`), requests one extra to detect truncation and flags partial results. Zoom in for a smaller window. Large moves can outrun the buffer. An error leaves the last successful area visible until the next read or a manual retry.

The map keeps up to three complete stream windows in memory while the live layer is on. It can reuse one across zooms when it covers the entire new buffer and has the same server order filter. Partial answers always require a fresh read for a new window. Native MapLibre scroll rates are 1/180 for trackpads and 1/600 for mouse wheels. Relief uses 512 screen pixels per terrain tile, one level coarser than the original display. The analysis grid is independent of that setting. In the [zoom check](map-layer-loading.md#stream-explorer), stream requests fell from 9 to 5 and terrain requests from 108 to 61 at the same camera stops.

**Save GeoJSON** writes enabled layers with full reach geometry. In feed mode it includes segments whose bounds overlap the map and gauges in view. In file mode it includes the enabled, filtered local data. The table provides CSV. Pick a preset or pan anywhere in B.C. to query another area.

**Open GeoJSON** accepts a WGS84 FeatureCollection up to 20 MiB. Files stay in memory. Basemap and hillshade tiles still load for the area in view. Local mode replaces both feeds and disables B.C. outlet queries. Use **Return to B.C. feeds** to exit.

| Geometry | Fields in properties |
| --- | --- |
| Both | Unique `id` per layer (feature ID also accepted), optional `name` |
| LineString in downstream order | Optional elevations in metres as the third coordinate, `order`, `lengthM`, `gradientPct`, `upstreamKm2`, `group` |
| Point | Optional `levelM`, `dischargeM3s`, `returnPeriod` such as `2-5Y`, ISO 8601 `updatedAt` with timezone |

Use numeric values for measures and null for gaps. For another app, see [GeoToolkit's API](https://github.com/ahzs645/geo-toolkit/blob/main/API.md). Supply a regional adapter, an order palette and a gauge classification function to the shared hydrology layer. The toolkit also supplies the file reader, selections, elevation calculation and readings display. PGMaps owns the B.C. URLs, conversions, area presets and stale-data rule.
