# Downtown Prince George scheduled departures

The generated file is in the `vendor/bcdatamapper` submodule, under `datascrapers/corridor/output/city/departures`, and loads from `/data/corridor/city/departures/`.

[BC Transit](https://www.bctransit.com/open-data/) supplies the [Prince George static GTFS](https://bct.tmix.se/Tmix.Cap.TdExport.WebApi/gtfs/?operatorIds=22) under its [terms of use](https://www.bctransit.com/open-data/terms-of-use/). The [City inventory](../amenities/README.md) determines the 109 stop IDs in this view. Contains information licensed under the [Open Government License – City of Prince George](https://gishub.princegeorge.ca/portal/sharing/rest/content/items/fd1682fc05e043b39ef39e3c3ee7a31c/data).

The 29 December 2026 ZIP covers **27 December 2026 to 24 April 2027**. Its SHA-256 is `a9e91fc682e7ec178058dd13a2fbdeb875d7086564d41690c2d0140a309d129f`. The URL changes contents over time. This extract contains scheduled pickups only. Delays, cancellations, actual vehicle positions and occupancy are unknown.

## Use

Load `schedule.json` only for a selected bus stop. Pass its parsed JSON to `checkedSchedule`, then use `nextDepartures(schedule, stopId, now, limit)`. Take the string ID from the place’s **Stop ID** fact. Supply the current instant as a Date or Unix milliseconds. The default is three remaining pickups on the Prince George civil day.

- The agency uses America/Vancouver. The build verifies UTC−7 on every service day so clients with old BC clock rules use the same local times. The 13 calendars enumerate actual service dates from `calendar_dates.txt`. A 25:10 departure appears at 01:10 the next day under its original service calendar. Results stop at the end of the feed.
- A trip needs regular pickup and a subsequent regular drop-off. This excludes 785 terminal calls. Of 18,488 eligible stop times, 17,085 have `timepoint=0` and carry the approximate flag. The displayed destination uses the stop headsign or trip headsign and stays null if neither is present.
- The 165 shared paths follow the trip shape from the stop onward, using published distances along the shape. Each section is clipped to the 4 × 4 km frame and rounded to local metres east and south. Draw sections separately. The scheduled stop can differ from its City marker, particularly at Gorse at 15th.

## Rebuild

With Node 22, current BC time zone rules and the same ZIP used for the [route extract](../amenities/README.md), run these from the PGMaps root.

```sh
node --import tsx scripts/corridor/city-departures.ts /path/to/feed.zip
node --import tsx scripts/corridor/city-departures.ts /path/to/feed.zip --check
npx vitest run --maxWorkers=1 src/pages/dev-corridor/city/departures
```

For a newer archive, refresh the route extract first. The generator checks the ZIP checksum, service period, stop IDs, route consistency and clock rules. Review the dated examples and geometry before adopting a new edition.
