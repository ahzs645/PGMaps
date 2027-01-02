import type { FeatureCollection, Point, Polygon } from 'geojson'
import type { InventoryData } from '../../inventory/types'
import { NAZKO } from '../cloud'
import { geographicSite, revelstokeSite, type Site } from '../overview/location/site'
import { isRevelstoke } from '../overview/related/surveys'
import { nazkoOrigin, SURVEYS, type CatalogPlot, type MapCell, type Survey, type XY } from './catalogData'

/** West, south, east, north in degrees. */
export type Bounds = [number, number, number, number]
export interface PlotPlace {
  id: string
  label: string
  /** The marker's text. Surveys of one stand share a marker and show their year. */
  short: string
  survey: Survey
  stand: string
  /** Middle of the north edge, so a marker stands clear of the footprint. */
  anchor: XY
  bounds: Bounds
  footprint: Polygon
}
type Plots = readonly CatalogPlot[]

function publishedSite(plot: CatalogPlot): Site | null {
  // The flights' and the Nazko grid's corners are constants here, never the attached file's.
  if (isRevelstoke(plot.id)) return revelstokeSite(plot.id)
  const origin = plot.id === NAZKO ? nazkoOrigin : plot.origin
  if (!origin) return null
  const { size, crs } = SURVEYS[plot.survey]
  return { bounds: [origin[0], origin[1], origin[0] + size, origin[1] + size], crs, title: plot.label }
}

/** Only catalogue rows reach this. A plot whose record has not loaded yet has no place. */
export function plotPlaces(plots: Plots): PlotPlace[] {
  return plots.flatMap((plot) => {
    const site = publishedSite(plot)
    const ground = site && geographicSite(site)
    if (!ground) return []
    const footprint = ground.collection.features[0].geometry
    const [, , ne, nw] = footprint.coordinates[0]
    const flight = isRevelstoke(plot.id)
    return [
      {
        id: plot.id,
        label: plot.label,
        short: flight ? SURVEYS[plot.survey].date.slice(0, 4) : plot.id === NAZKO ? 'Nazko' : plot.id,
        survey: plot.survey,
        stand: flight ? 'Revelstoke' : plot.id,
        anchor: [(ne[0] + nw[0]) / 2, (ne[1] + nw[1]) / 2],
        bounds: ground.bounds as Bounds,
        footprint,
      },
    ]
  })
}

export interface Stand {
  id: string
  anchor: XY
  places: PlotPlace[]
}
/** Repeat surveys of one stand would sit on top of each other at every zoom. */
export function stands(places: readonly PlotPlace[]): Stand[] {
  const byStand = new Map<string, Stand>()
  for (const place of places) {
    const stand = byStand.get(place.stand)
    if (stand) stand.places.push(place)
    else byStand.set(place.stand, { id: place.stand, anchor: place.anchor, places: [place] })
  }
  return [...byStand.values()]
}

export function unionBounds(places: readonly PlotPlace[]): Bounds | null {
  if (!places.length) return null
  return [
    Math.min(...places.map((p) => p.bounds[0])),
    Math.min(...places.map((p) => p.bounds[1])),
    Math.max(...places.map((p) => p.bounds[2])),
    Math.max(...places.map((p) => p.bounds[3])),
  ]
}

/** A footprint that is partly in view counts. */
export function intersects([w, s, e, n]: Bounds, [west, south, east, north]: Bounds) {
  return w <= east && e >= west && s <= north && n >= south
}

export function footprints(places: readonly PlotPlace[]): FeatureCollection<Polygon, { id: string }> {
  return {
    type: 'FeatureCollection',
    features: places.map(({ id, footprint }) => ({ type: 'Feature', properties: { id }, geometry: footprint })),
  }
}

/** The forestry squares behind the cores, in EPSG:3157. Squares without a supported value are left out. */
export function canopyGrid(cells: readonly MapCell[]): FeatureCollection<Polygon, { id: number; canopy: number }> {
  return {
    type: 'FeatureCollection',
    features: cells.flatMap(({ x, y, value }, id) => {
      const ground =
        value === null ? null : geographicSite({ bounds: [x, y, x + 50, y + 50], crs: SURVEYS.pg.crs, title: '' })
      if (!ground || value === null) return []
      return [
        {
          type: 'Feature' as const,
          properties: { id, canopy: value },
          geometry: ground.collection.features[0].geometry,
        },
      ]
    }),
  }
}

export function treeTops(inventory: InventoryData): FeatureCollection<Point, { id: string; height: number }> {
  return {
    type: 'FeatureCollection',
    features: inventory.crowns.features
      .filter((f) => f.properties.method === 'sat')
      .map(({ properties: p }) => ({
        type: 'Feature',
        properties: { id: p.id, height: p.height_m },
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      })),
  }
}
