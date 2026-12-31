# Nevada reference roads

Road data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
The derived database in `src/pages/dev-michael-simulator/matching/roads.geojson` is available under the
[Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It remains separate
from the simulation, user observations and estimated route. The standalone page includes the
same GeoJSON as a Base64 data URL with the `application/geo+json` media type.

The source is [Geofabrik's Nevada extract](https://download.geofabrik.de/north-america/us/nevada.html),
with OpenStreetMap updates through 28 December 2026 at 21:21:02 UTC. Its SHA-256 is
`672a377ec7908611cc5717950d04eb8ef1df6a1ddf2525248e72cdb0e1f5e66f`.
To rebuild with a local copy and Python 3.11+, run `python3 scripts/michael-simulator/roads.py PATH/TO/nevada.osm.pbf`
in a prepared PGMaps checkout. This extract used GDAL 3.10.3 with the OSM driver and GEOS 3.13.1.

The script clips major roads within 10 km of the reconstructed corridor, tertiary and
unclassified roads within 5 km, tracks within 2.5 km and other streets within 1.25 km
of stops, using UTM zone 11N. It excludes ways tagged
`access=no` or `access=private`, drops names, groups the lines for display, simplifies them
at 3 metres and rounds WGS84 coordinates to five decimal places. It retains no addresses or
user identifiers. Lines can end at the window edges. The drawn network is incomplete and
provides geographic context only. A road on the map establishes neither legal access nor the
path travelled.
