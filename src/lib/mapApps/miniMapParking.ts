import type { MiniAppLayer } from './miniApp'
import type { MapPick } from './miniMapSelection'

export function isParking(layer: MiniAppLayer | undefined) {
  return layer?.geometry === 'point' && layer.id === 'parking'
}
export const parkingLayout = {
  'icon-image': 'pgmaps-parking',
  // One number closes the Android app: its renderer reads four sides.
  'icon-padding': [2, 2, 2, 2],
  'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.24, 13, 0.32, 16, 0.4],
}
export const parkingZoom = 10

// A self-contained parking symbol for both MapLibre renderers, including
// the offline background where there may be no font or sprite service.
export function parkingIcon() {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const radius = Math.hypot(x - 31.5, y - 31.5)
      if (radius > 32) continue
      const bowl = Math.hypot(x - 34, y - 25)
      const stem = x >= 21 && x < 28 && y >= 14 && y < 50
      const cap = x >= 28 && x < 34 && ((y >= 14 && y < 21) || (y >= 30 && y < 37))
      const white = radius > 28 || stem || cap || (x >= 34 && bowl < 12 && bowl >= 5)
      data.set(white ? [255, 255, 255, 255] : [21, 159, 213, 255], (y * size + x) * 4)
    }
  return { width: size, height: size, data }
}

export function parkingLocation(row: MapPick & { longitude: number; latitude: number }) {
  const lat = +row.latitude.toFixed(6),
    lng = +row.longitude.toFixed(6)
  const coordinates = lat + ', ' + lng
  const point = lat + ',' + lng
  return {
    lat,
    lng,
    coordinates,
    name: row.name || 'Parking',
    url: 'https://www.google.com/maps/search/?api=1&query=' + point,
    directions: 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + point,
  }
}
