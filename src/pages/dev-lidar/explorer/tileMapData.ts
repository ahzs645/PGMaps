import { featureCollectionBounds } from '@pgmaps/geo-toolkit/calculations'
import type { FeatureCollection, Polygon } from 'geojson'
import { geographic } from '../imports/coordinates'
import { TILE_SIZE_M, type PlotTile } from './tileMetrics'

type Footprint = Pick<PlotTile, 'tile_id' | 'tile_xmin' | 'tile_ymin'>

/** The source supplies each southwest corner. SVG rows run north to south. */
export function tileLayout(tiles: readonly Footprint[]) {
  const west = Math.min(...tiles.map((tile) => tile.tile_xmin))
  const north = Math.max(...tiles.map((tile) => tile.tile_ymin))
  return tiles
    .map((tile, index) => ({
      id: tile.tile_id,
      index,
      column: Math.round((tile.tile_xmin - west) / TILE_SIZE_M),
      row: Math.round((north - tile.tile_ymin) / TILE_SIZE_M),
    }))
    .sort((a, b) => a.row - b.row || a.column - b.column)
}

/** Transform every corner independently. An axis-aligned lon/lat box would rotate the survey. */
export function geographicTiles(tiles: readonly Footprint[], crs = 3005) {
  const project = (x: number, y: number) => {
    const [lon, lat] = geographic([x, y], 'EPSG:' + crs)
    return [lon, lat] as [number, number]
  }
  const collection: FeatureCollection<Polygon, { id: number }> = {
    type: 'FeatureCollection',
    features: tiles.map(({ tile_id: id, tile_xmin: x, tile_ymin: y }) => {
      const east = x + TILE_SIZE_M
      const north = y + TILE_SIZE_M
      const sw = project(x, y)
      const ring = [sw, project(east, y), project(east, north), project(x, north), sw]
      return { type: 'Feature', id, properties: { id }, geometry: { type: 'Polygon', coordinates: [ring] } }
    }),
  }
  const centres = tiles.map(({ tile_xmin: x, tile_ymin: y }) => project(x + TILE_SIZE_M / 2, y + TILE_SIZE_M / 2))
  return { collection, centres, bounds: featureCollectionBounds(collection) }
}
