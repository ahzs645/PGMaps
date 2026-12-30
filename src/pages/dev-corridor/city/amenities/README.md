# Downtown Prince George amenities

Contains information licensed under the [Open Government License – City of Prince George](https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data). Transit stop data comes from the City of Prince George and BC Transit. Station records come from the [NLR Alternative Fuel Stations API](https://developer.nlr.gov/docs/transportation/alt-fuel-stations-v1/) under [NLR terms](https://developer.nlr.gov/terms/). PGMaps selects the records, joins attributes, projects coordinates and generates display labels.

The asset covers the same 4 × 4 km sheet as `downtown.json`. Its `asOf` field identifies the scene edition. Sources have separate dates. These markers describe inventory records. Opening times, signal phases, arrivals, charger occupancy and operating conditions are unknown.

## Sources

The base inventories use the pinned `vendor/bcdatamapper` datasets. The City parking and BC Transit extracts have independent dates. The PGMaps data catalogue dates the City park, active transportation, art and bus stop GeoJSON snapshots to 17 June 2026. The signal source is a separate export with no survey date. Only records marked active in the municipal inventory are included.

| Source | Treatment within the sheet |
| --- | --- |
| [Site amenities](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Parks/FeatureServer/4) | 8 drinking fountains, 5 lookouts, 3 bike racks and 1 boat launch. The Quebec Street spelling follows the street network. |
| [Park facilities](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Parks/FeatureServer/19) | 10 washrooms, 6 outhouses, 5 shelters and 2 gazebos. Markers lie on the facility polygon. Missing location labels use a containing park when available. Missing accessibility flags stay unknown. Check [seasonal closures](https://www.princegeorge.ca/parks-recreation/parks-trails/our-parks-playgrounds/parks-washrooms) before visiting. |
| [Traffic signals](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Transportation_Infrastructure/FeatureServer/3) | 28 labelled junctions. Projected from NAD83 UTM zone 10 using the PGMaps city access configuration. Only the junction and location appear in the asset. |
| [Existing cycle network](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Active_Transportation/FeatureServer/1) and [connectors](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Active_Transportation/FeatureServer/2) | 17 bike lane, 3 paved shoulder, 2 shared lane and 2 connector sections after clipping. 20.57 km of mapped linework, including shoulders and connections. These lengths can overlap. Proposed records are excluded. |
| [Public art](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Parks/FeatureServer/7) and [bus stops](https://gishub.princegeorge.ca/server/rest/services/GroupMapServices/Transit_Features/MapServer/0) | Details for 51 art markers and 109 stops already in the scene. Two pairs of identical art records share details. Matching requires the same layer, label and coordinates. |
| [BC Transit open data](https://www.bctransit.com/open-data/) and [terms](https://www.bctransit.com/open-data/terms-of-use/) | The [Prince George GTFS feed](https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22) retrieved on 29 December 2026 covers 27 December 2026 through 24 April 2027. Joining the 109 City stops by ID yields 158 stop–route pairs across 10 routes. One additional GTFS stop in the frame lacks a City inventory marker and stays out of this layer. The inspector flags differences over 25 m between the City marker and the schedule point, including 62 m at Gorse at 15th. A listed route can run only on certain days. |
| [City parking lots](https://services2.arcgis.com/CnkB6jCzAsyli34z/arcgis/rest/services/OpenData_RoadTraffic/FeatureServer/11) and [parking guide](https://www.princegeorge.ca/city-services/bylaw-enforcement/parking) | Six named surface lots from the 29 December 2026 extract, plus four existing civic parkade labels. GeoToolkit places a marker inside each lot polygon. Rates and access notes reflect the City guide checked that day. The City parking meter table returned no rows and has no geometry. |
| [City heritage register](https://www.princegeorge.ca/community-culture/heritage/heritage-register-properties) | 11 selected sites from the register checked 29 December 2026. Ten match single civic parcel labels, including the school house beside The Exploration Place. Knox uses the named building. The register includes private properties. Listing alone confers neither permanent protection nor public access. |
| [NLR charging stations](https://developer.nlr.gov/docs/transportation/alt-fuel-stations-v1/) | 10 public stations with 18 reported Level 2 ports in the 26 May 2026 snapshot. The inspector retains station update dates and unknown counts. |

## Rebuild

Initialize the pinned data submodule and compile `downtown.json` first. The generator runs offline with Node 22 and the project's installed dependencies. Review the register matches, snapshot dates, layer code tables and test counts when changing data editions.

```sh
node --import tsx scripts/corridor/city-places.ts
node --import tsx scripts/corridor/city-places.ts --check
npx vitest run src/pages/dev-corridor/city/amenities --maxWorkers=1
```

To refresh the lot outlines, run `node --import tsx scripts/corridor/city-places.ts --refresh-parking` with network access. This fetches only the six named, active lots and writes their names and WGS84 rings to `parking-lots.json`. The offline build uses this small source file. Check the City guide before updating the separate fee facts and review date in the generator.

## Transit refresh

`transit-schedule.json` is a small build input. It stores the source URL, version, ZIP checksum, service dates, stop coordinates for the location checks, route names and matched route numbers. Only the resulting place facts enter the city view. The source ZIP verified on 29 December 2026 has SHA-256 `a9e91fc682e7ec178058dd13a2fbdeb875d7086564d41690c2d0140a309d129f`. The provider replaces this file over time.

To update, download the Prince George static schedule linked above and pass the local archive to the generator. The second command compares both generated files to that archive.

```sh
node --import tsx scripts/corridor/city-places.ts --transit-gtfs /path/to/prince-george.zip
node --import tsx scripts/corridor/city-places.ts --transit-gtfs /path/to/prince-george.zip --check
```

The feed lists each service day in `calendar_dates.txt`. A stop and route join only if at least one passenger pickup or drop-off falls within the dated schedule. Any change to weekly calendar rules, exceptions or stop coverage needs review. Compare the stop IDs, routes, location differences, dates, source credits and tests before adopting a new edition.

The inspector uses the current Prince George day for its expiry warning. The last feed day is inclusive. Route 12 first appears on 4 January 2027 in this feed. Other services vary by day. A listed route gives no assurance of service today or of a particular arrival. After expiry the dated route list stays available as historical context.

## Integration

Pass the separate JSON asset through `withAmenities` inside the scene read. It checks the edition, origin, frame, place keys and geometry, keeps the original selection indices and appends the additional places. `placeDetails` provides inspector fields for any place. The separate `bikeways` collection uses local east and south metres and retains the facility class for styling.
