/**
 * GeoTIFFs named by a degree tile: Hansen's `60N_130W`, ESA CCI's `N60W130`, ESA WorldCover's
 * `N51W123`. A template names the corner's latitude and longitude, unsigned, with `{NS}` and `{EW}`
 * for the hemisphere; `{lat:2}` and `{lon:3}` pad them with zeros. DOM and network free.
 */
import type { LonLatBounds } from './window'

export interface DegreeTile {
  /** The corner the tile is named by, signed degrees. */
  lat: number
  lon: number
  url: string
}

const pad = (value: number, width?: string) => String(Math.abs(value)).padStart(width ? Number(width) : 0, '0')

/** The URL of the tile named by a corner. */
export function tileUrl(template: string, lat: number, lon: number, year?: number) {
  return template
    .replace(/\{NS\}/g, lat >= 0 ? 'N' : 'S')
    .replace(/\{EW\}/g, lon >= 0 ? 'E' : 'W')
    .replace(/\{lat(?::(\d))?\}/g, (_, width) => pad(lat, width))
    .replace(/\{lon(?::(\d))?\}/g, (_, width) => pad(lon, width))
    .replace(/\{year\}/g, year === undefined ? '' : String(year))
}

/** Every tile a box touches. */
export function tilesFor(
  [w, s, e, n]: LonLatBounds,
  { template, tileDeg, corner }: { template: string; tileDeg: number; corner: 'nw' | 'sw' },
  year?: number,
): DegreeTile[] {
  const tiles: DegreeTile[] = []
  const eps = 1e-9
  for (let south = Math.floor(s / tileDeg) * tileDeg; south < n - eps; south += tileDeg)
    for (let west = Math.floor(w / tileDeg) * tileDeg; west < e - eps; west += tileDeg) {
      const lat = corner === 'nw' ? south + tileDeg : south
      tiles.push({ lat, lon: west, url: tileUrl(template, lat, west, year) })
    }
  return tiles
}
