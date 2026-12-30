PGMaps Weather Studio
City maps for Vancouver and Prince George, British Columbia

PGMaps prepared these 1 km squares on 29 December 2026. The map and
elevation sources have different dates. Capture dates describe when
PGMaps obtained the data. The underlying surveys may be older.

Vancouver centre        49.2834° N  123.1187° W
Prince George centre    53.9114° N  122.7490° W

Each file is a gzip-compressed UTF-8 JSON document. Decompress with
gzip -dc or any gzip reader. The header records the exact source URLs,
licence, capture date, centre, extent and number of cells per side.
Use the data property for the local coordinates or elevations.


OpenStreetMap vector databases

vancouver-2026-12-29.osm.json.gz
prince-george-2026-12-29.osm.json.gz

© OpenStreetMap contributors. © OpenMapTiles. Provided through OpenFreeMap.
These two derivative databases are available under the Open Database
Licence (ODbL) 1.0. The files above provide the complete derived vector
data for download. Retain attribution and observe the share-alike terms
when publicly using a derivative database.

https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/
https://www.openmaptiles.org/
https://openfreemap.org/

OpenFreeMap release 20261227_080001_pt is dated 27 December 2026.
PGMaps clipped zoom 14 features to the square, joined shapes crossing
tile seams and converted them to metres east and north of the centre.
The local equirectangular projection uses a 6,371,008.8 m Earth radius
and the cosine of the centre latitude for east-west distances.

The Vancouver file includes buildings, some with multiple parts. Height
gives the roof above ground in metres. An optional baseHeight gives the
bottom of a raised part. The estimated flag identifies likely defaults
or storey-based heights. Other heights can also be uncertain. In both
cities, road widths are illustrative. Water and green areas show mapped
polygons and can be incomplete. Each polygon lists its outer ring first,
followed by any holes. The Prince George OSM file omits buildings.


Prince George municipal buildings

prince-george-2026-12-29.municipal.json.gz

City of Prince George, Building Outlines, OpenData Cadastre layer 7.
Contains information licensed under the Open Government License – City of Prince George.
https://www.arcgis.com/home/item.html?id=2f515830cc0843cc857ae2dea9ad5e5b
https://pgmapinfo.princegeorge.ca/opendata/CityofPrinceGeorge_Open_Government_License_Open_Data.pdf

The source layer reports a last edit on 16 December 2026 UTC. PGMaps
clipped the municipal outlines to the same square and kept them in a
separate file. No OpenStreetMap geometry or matches enter this database.
The City supplies BuildingHeight in metres above the ground. A mapped
height does not guarantee the building is unchanged or still standing.
Out of 532 source features, 68 marked hidden, one without a height and
two completely outside the square were excluded. The remaining 461
features yielded 462 polygon parts because one split at the north edge.


Terrain grids

vancouver-2026-12-29.terrain.json.gz
prince-george-2026-12-29.terrain.json.gz

Mapzen Terrain Tiles via AWS Open Data. Canadian elevation source
credit goes to Natural Resources Canada.
Contains information licensed under the Open Government Licence – Canada.
Global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological
Survey. Global ETOPO1 terrain data courtesy of the U.S. National Oceanic
and Atmospheric Administration.

https://open.canada.ca/en/open-government-licence-canada
https://registry.opendata.aws/terrain-tiles/
https://github.com/tilezen/joerd/blob/master/docs/attribution.md

Both source PNGs have a last-modified date of 11 November 2017.
PGMaps decoded Terrarium zoom 12 pixels and used bilinear interpolation
at 129 × 129 grid nodes, including all four square edges. The elevation
array contains metres above sea level, west to east in each row, from
the north edge southwards. Node spacing is 7.8125 m. The resolution
field gives source pixel spacing at the centre, about 25 m in Vancouver
and 22.5 m in Prince George. Actual terrain detail can be coarser.

These grids support illustrative scenarios. They cannot resolve street
drains, building structure or fine terrain. Use official forecasts,
warnings and engineering studies for safety decisions.


Reproduction

Run node --import tsx scripts/weather-studio/cities.ts from PGMaps.
If the services have changed, supply a directory of the original files
as the last argument. The script checks the exact bytes of five
decompressed vector tiles, two terrain PNGs and pg-buildings.geojson
before writing.
