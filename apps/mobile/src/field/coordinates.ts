import proj4 from 'proj4'
import { validPoint } from './sheets'
import type { ObservationDraft } from '../observations/model'

export type Position = Pick<ObservationDraft, 'coordinate' | 'source' | 'accuracyM'>
export type CoordinateInput = { latitude: string; longitude: string }

export function positionFromInput(original: Position, edit?: CoordinateInput): Position | undefined {
  if (!edit) return original
  const decimal = (s: string) => {
    const value = s.trim().replace(',', '.').replace('−', '-')
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? Number(value) : NaN
  }
  const lng = decimal(edit.longitude),
    lat = decimal(edit.latitude)
  if (lng === original.coordinate[0] && lat === original.coordinate[1]) return original
  const coordinate = [lng, lat].map((n) => Math.round(n * 1e7) / 1e7)
  if (!validPoint(coordinate)) return
  return { coordinate, source: 'map' }
}

// Show the hemisphere explicitly. These are WGS84 coordinates, not a transformation to a survey grid.
export function gridLabel([lon, lat]: readonly number[]) {
  if (!Number.isFinite(lon) || !Number.isFinite(lat) || lat < -80 || lat > 84 || Math.abs(lon) > 180) return
  let zone = Math.min(60, Math.floor((lon + 180) / 6) + 1)
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32
  if (lat >= 72 && lon >= 0 && lon < 42) zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37
  const [x, y] = proj4(
    'EPSG:4326',
    '+proj=utm +zone=' + zone + (lat < 0 ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs',
    [lon, lat],
  )
  return 'WGS84 · UTM ' + zone + (lat < 0 ? 'S' : 'N') + ' · ' + Math.round(x) + ' E · ' + Math.round(y) + ' N'
}
