const SHAPES = '.geojson,.json,application/json,.zip,.shp,.dbf,.prj,.cpg,.shx,.kml,.kmz'
/** What the planner's importers offer: GeoJSON, a zipped shapefile or a loose one's parts, and Google Earth files. */
export const PLAN_FILE_ACCEPT = SHAPES
/** For blocks, a GPS track of a walked boundary as well. */
export const BLOCK_FILE_ACCEPT = SHAPES + ',.gpx'
