/**
 * What the LiDAR catalogue page draws and writes from a search: tile footprints for the map, a
 * delivery's file list, the sums it prints, the area a link carries, UAV flight outlines. DOM-free.
 */
import type { Feature, FeatureCollection, Geometry, Polygon } from 'geojson'
import { formatBytes } from '@/lib/lidar/bcLidarIndex'
import type { CatalogueAcquisition, FlightDate, KnownSum } from '@/lib/lidar/stacCatalogue'
import type { StacBbox } from '@/lib/stac/search'
import { uavDistanceKm, type UavFlight } from '@/lib/uavImagery/uavCatalogue'

/** The area a link carries: `?area=west,south,east,north` in degrees, five decimals. */
export function parseAreaParam(value: string | null): StacBbox | null {
  const parts = value?.split(',').map(Number)
  if (!parts || parts.length !== 4 || !parts.every(Number.isFinite)) return null
  const [west, south, east, north] = parts
  if (west >= east || south >= north || west < -180 || east > 180 || south < -90 || north > 90) return null
  return [west, south, east, north]
}
export const areaParam = (bbox: StacBbox) => bbox.map((value) => value.toFixed(5)).join(',')

/** A sum of sizes, saying when it covers only some of the files. */
export function bytesText(sum: KnownSum): string {
  if (!sum.of) return '—'
  if (!sum.known) return 'size not listed'
  const total = formatBytes(sum.total)
  return sum.known === sum.of ? total : `${total} for ${sum.known} of ${sum.of} files`
}

export function datesText(date: Pick<FlightDate, 'from' | 'to'> & { year: number | null }): string {
  if (date.from && date.to) return date.from === date.to ? date.from : `${date.from} to ${date.to}`
  return date.year === null ? 'date not recorded' : `${date.year} (year only)`
}

/** The `?copc=` link into Import & data, which streams the cloud in 3D. */
export const streamLink = (base: string, copc: string) => `${base}data/?copc=${encodeURIComponent(copc)}`

/** Every file of a delivery, one address a line, for a download manager or `wget -i`. */
export function fileListText(acquisition: CatalogueAcquisition): string {
  const lines = [
    ...acquisition.dem.flatMap((tile) => [tile.dem.href, ...(tile.dsm ? [tile.dsm.href] : [])]),
    ...acquisition.pointclouds.map((tile) => tile.laz.href),
  ]
  return lines.join('\n') + '\n'
}

export const fileListName = (acquisition: CatalogueAcquisition) =>
  `lidarbc-${acquisition.delivery.replace(/[^a-z0-9]+/gi, '-')}-files.txt`

export interface FootprintProperties {
  id: string
  delivery: string
  /** 0 where the date is not recorded, so the year ramp reads it as the oldest. */
  year: number
  maptile: string
  dem: boolean
  dsm: boolean
  laz: boolean
  copc: boolean
  validPercent: number | null
  selected: boolean
}

/**
 * One footprint per tile and delivery: the DEM's (drawn round its data) where there is one, else the
 * point cloud's box. The chosen delivery is marked so the map can draw it over the rest.
 */
export function footprints(
  acquisitions: readonly CatalogueAcquisition[],
  selected: string | null,
): FeatureCollection<Geometry, FootprintProperties> {
  const features: Feature<Geometry, FootprintProperties>[] = []
  for (const acquisition of acquisitions) {
    const tiles = new Map<string, Feature<Geometry, FootprintProperties>>()
    for (const tile of acquisition.dem) {
      if (!tile.footprint) continue
      const key = tile.maptile ?? tile.id
      tiles.set(key, {
        type: 'Feature',
        geometry: tile.footprint,
        properties: {
          id: `${acquisition.delivery}|${key}`,
          delivery: acquisition.delivery,
          year: acquisition.year ?? 0,
          maptile: tile.maptile ?? tile.id,
          dem: true,
          dsm: !!tile.dsm,
          laz: false,
          copc: false,
          validPercent: tile.validPercent,
          selected: acquisition.delivery === selected,
        },
      })
    }
    for (const tile of acquisition.pointclouds) {
      const key = tile.maptile ?? tile.id
      const shown = tiles.get(key)
      if (shown) {
        shown.properties.laz = true
        shown.properties.copc ||= !!tile.copc
        continue
      }
      const geometry = tile.footprint ?? (tile.bbox ? boxPolygon(tile.bbox) : null)
      if (!geometry) continue
      tiles.set(key, {
        type: 'Feature',
        geometry,
        properties: {
          id: `${acquisition.delivery}|${key}`,
          delivery: acquisition.delivery,
          year: acquisition.year ?? 0,
          maptile: key,
          dem: false,
          dsm: false,
          laz: true,
          copc: !!tile.copc,
          validPercent: null,
          selected: acquisition.delivery === selected,
        },
      })
    }
    features.push(...tiles.values())
  }
  // The chosen delivery last, so it draws on top.
  features.sort((a, b) => Number(a.properties.selected) - Number(b.properties.selected))
  return { type: 'FeatureCollection', features }
}

export function boxPolygon([west, south, east, north]: StacBbox): Polygon {
  return {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  }
}

/** UAV flights as outlines, with what a hover card prints. */
export function flightOutlines(flights: readonly UavFlight[]): FeatureCollection<Polygon> {
  return {
    type: 'FeatureCollection',
    features: flights.map((flight) => ({
      type: 'Feature',
      geometry: boxPolygon(flight.bbox),
      properties: { id: flight.key, title: flight.title, date: flight.date, watershed: flight.watershedName ?? '' },
    })),
  }
}

/** The flights nearest a point, nearest first, with their distance in km. */
export function nearestFlights(flights: readonly UavFlight[], centre: [number, number], count: number) {
  return flights
    .map((flight) => {
      const image = flight.images.orthophoto ?? Object.values(flight.images)[0]!
      return { flight, km: uavDistanceKm({ ...image, bbox: flight.bbox }, centre) }
    })
    .sort((a, b) => a.km - b.km)
    .slice(0, count)
}

/** A year's swatch on the coverage tool's ramp (`YEAR_STOPS`): the last stop at or before it. */
export function yearColour(year: number | null, stops: readonly (readonly [number, string])[]): string {
  if (year === null) return '#94a3b8'
  let colour = stops[0][1]
  for (const [stop, value] of stops) if (year >= stop) colour = value
  return colour
}
