# BC Power

Open `/projects/bc-power`. Choose **What's here?** and click a point or line, or
open **48 sources** to compare data coverage, browser access and reuse terms. The source
list can add a layer at a sample location or download its saved GeoJSON. The map keeps
up to eight layers at once, in the browser's local settings. Gallery layers are for
comparison only. They do not change a road, forestry or LiDAR calculation.

In PGMaps Field, open **BC Power** from Projects. The overview opens on the same
six layers in Prince George. Choose an individual layer to visit its sample
location. Field reads the saved GeoJSON and uses the gallery's voltage colours,
minimum zoom and tap fields. The 48-source comparison is on the web and Desktop.

## What the map represents

The 29 December 2026 Geofabrik BC extract includes 45,647 tower nodes, 66,096 pole nodes,
2,180 major line ways, 6,278 minor line ways and 263 cable ways. The extract extends
beyond the administrative boundary used for the earlier Overpass count. Each way
keeps the reported voltages in volts. The map groups a multi-voltage way by its highest
numeric value. A cable is only labelled underground if the mapper supplied that location.
The 3,750 provincial routes have line IDs and optional circuit names. Voltage is withheld.

Keep city poles and lighting fixtures, historic CanVec records, applications and Crown
land interests independent. Their counts overlap. Seven Crown records had no footprint.
Approval is not proof of construction. None of these layers can establish safe digging
or working clearances. Use the utility locate process before fieldwork.

The five OSM extracts are © OpenStreetMap contributors, available separately under
[ODbL 1.0](https://www.openstreetmap.org/copyright) via the BC02 entry. The other
providers and terms appear with each record. The source review covers 30 December
2026. A CORS result applies to the tested resource, not every page or endpoint on
the host. OpenInfraMap power tiles allowed the three sampled browser reads. Its web
page blocked embedding. The project links out and has no dependency on its tiles.
ICIS, TRIM and other restricted sources are references only.

## Refresh and Desktop

The [BCDataMapper builder](../vendor/bcdatamapper/datascrapers/bc/power/README.md)
owns the snapshots. Refresh and check them in that repository, push its commit and
update PGMaps' gitlink. Run `npm run data:sync-from-bcdatamapper` with recursive
submodules. It copies the pinned data to the ignored `public/data/bc-power/` folder.
The browser and packaged app can read those copies without contacting a third party.

In Desktop, expand a supported layer and choose **Current data via BCDataMapper**.
The app requests `pgmaps://bcdatamapper/power/<name>` from the main process.
Only the app origin can request a named GET. The compiled BCDataMapper module owns
the eight public WFS and ArcGIS queries, filters, page checks, byte limit and timeout.
It rejects redirects and omits credentials. A failed live read shows a notice and
tries the saved snapshot. The download links always refer to that saved copy.

To add another live layer, first clear reuse rights. Register the fixed read in
BCDataMapper, build and validate the saved file, then set the gallery entry's
`live` value to the same name as its file. The desktop bundler includes the reader
at build time. A renderer cannot supply a service URL, arbitrary query, token or
file path. Web security and the existing IPC permissions stay enabled.

When adding a snapshot, include its gallery JSON in
[`apps/mobile/src/projects/bcPower.ts`](../apps/mobile/src/projects/bcPower.ts).
Metro requires static imports. The Field project parity test compares those
views with the layer IDs in the saved source catalogue.
