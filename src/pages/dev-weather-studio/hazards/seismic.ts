import { haversineKm } from '@/lib/geo'
import type { Earthquake } from './earthquakes'

export const PROFILE_RADII = [100, 250, 500, 1000].map((n) => ({ value: String(n), label: n + ' km' }))
export const BODY_WAVES = [
  { name: 'P', speed: 6, color: '#65e8ff', onLight: '#07708c' },
  { name: 'S', speed: 3.5, color: '#ffca68', onLight: '#9a5200' },
] as const

const rad = Math.PI / 180
export const INITIAL_VIEW = { azimuth: 28, elevation: 27 }

/** Azimuthal equidistant projection about the epicentre. Coordinates in km,
 * east and north positive. The reported depth is independent of this plane. */
export function localKm([lon, lat]: GeoJSON.Position, [x, y]: GeoJSON.Position) {
  const d = haversineKm(lat, lon, y, x)
  const a = lat * rad,
    b = y * rad,
    dl = (x - lon) * rad
  const bearing = Math.atan2(
    Math.sin(dl) * Math.cos(b),
    Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(dl),
  )
  return { east: d * Math.sin(bearing), north: d * Math.cos(bearing), distance: d }
}

export function seismicVolume(focus: Earthquake, events: Earthquake[], radius: number) {
  const points = [focus, ...events.filter(({ eventId }) => eventId !== focus.eventId)].flatMap((event) => {
    if (event.depth === undefined || !Number.isFinite(event.depth)) return []
    const p = localKm(focus.geometry.coordinates, event.geometry.coordinates)
    return p.distance <= radius ? [{ ...p, event, depth: event.depth }] : []
  })
  const shallow = Math.min(0, ...points.map((p) => p.depth))
  const extent = Math.max(20, radius / 5, ...points.map((p) => p.depth * 1.1))
  const step = extent > 160 ? 100 : 20
  const bottom = step * Math.ceil(extent / step)
  const enhanced = Math.max(1, Math.round((1.6 * radius) / bottom) / 2)
  return { points, radius, shallow, bottom, enhanced }
}
export type Volume = ReturnType<typeof seismicVolume>

/** Orthographic view, depth positive down. 'far' is the camera-space depth,
 * used to draw nearby events over events behind them. */
export function camera(
  { radius, shallow, bottom }: Volume,
  { azimuth, elevation }: typeof INITIAL_VIEW,
  gain: number,
  width: number,
  height: number,
) {
  const a = azimuth * rad,
    b = elevation * rad
  const ca = Math.cos(a),
    sa = Math.sin(a),
    cb = Math.cos(b),
    sb = Math.sin(b)
  const scale = Math.max(
    0.01,
    Math.min((width - 92) / (2 * radius), (height - 86) / (2 * radius * sb + (bottom - shallow) * gain * cb)),
  )
  function project(east: number, north: number, depth: number) {
    const forward = -east * sa + north * ca,
      down = gain * (depth - (bottom + shallow) / 2)
    return {
      x: width / 2 + 10 + scale * (east * ca + north * sa),
      y: height / 2 + scale * (down * cb - forward * sb),
      far: forward * cb + down * sb,
    }
  }
  const { x, y } = project(0, 0, 0)
  const surface: [number, number, number, number, number, number] = [
    scale * ca,
    scale * sa * sb,
    scale * sa,
    -scale * ca * sb,
    x,
    y,
  ]
  return { project, scale, surface, tilt: sb }
}

/** Horizontal sections through a spherical front, clipped to the selected
 * cylinder. A front wider than the cylinder leaves two disconnected caps. */
export function waveSections(depth: number, waveKm: number, radius: number, bottom: number) {
  if (waveKm <= 0) return []
  const gap = Math.sqrt(Math.max(0, waveKm ** 2 - radius ** 2))
  const spans = gap
    ? [
        [-waveKm, -gap],
        [gap, waveKm],
      ]
    : [[-waveKm, waveKm]]
  return spans.flatMap(([lo, hi]) => {
    const top = Math.max(0, depth + lo),
      base = Math.min(bottom, depth + hi)
    if (top >= base) return []
    const n = 24
    return [
      Array.from({ length: n + 1 }, (_, i) => {
        const z = top + ((base - top) * i) / n
        return { z, distance: Math.sqrt(Math.max(0, waveKm ** 2 - (z - depth) ** 2)) }
      }),
    ]
  })
}
