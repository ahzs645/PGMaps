import type { MapAppId } from './catalogue'
import type { Place } from './places'
import { validCamera } from './links'
import type { ViewportBounds } from '../featureBounds'

type Pixel = [number, number]
export type MapFrame = { width: number; height: number; left: number; bottom: number }

// Use the resting panel, never a transient keyboard or expanded reading height.
export function mapFrame(width: number, height: number, side: number, sheetTop?: number): MapFrame {
  const left = Math.max(0, Math.min(width / 2, side))
  const bottom =
    left || sheetTop === undefined ? height : Math.round(Math.max(height * 0.3, Math.min(sheetTop, height)))
  return { width, height, left, bottom }
}

export function panelWidth(width: number, height: number) {
  return width >= 740 && (width > height || width >= 820) ? Math.min(440, Math.floor(width * 0.47)) : 0
}

// Ask the renderer for all four corners. Using just the two diagonals loses
// visible ground after rotation. Keep the known map bounds if the horizon or
// a detached map makes the platform projection unavailable.
export async function openBounds(
  frame: MapFrame,
  fallback: ViewportBounds,
  unproject: (pixel: Pixel) => Promise<Pixel>,
): Promise<ViewportBounds> {
  const { width, height, left, bottom } = frame
  if ((!left && height === bottom) || !width || !height) return fallback
  try {
    const corners: Pixel[] = [
      [left, 0],
      [width, 0],
      [width, bottom],
      [left, bottom],
    ]
    const points = await Promise.all(corners.map(unproject))
    if (!points.every(([lng, lat]) => validCamera({ lng, lat, z: 0 }))) return fallback
    const x = points.map((p) => p[0]),
      y = points.map((p) => p[1])
    const box: ViewportBounds = [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]
    if (box[2] > box[0] && box[3] > box[1] && box[2] - box[0] < 180) return box
  } catch {
    // A native map can detach during rotation.
  }
  return fallback
}

export function revealCenter(frame: MapFrame, [x, y]: Pixel, top: number): Pixel | undefined {
  const margin = 32
  const left = frame.left + margin,
    right = frame.width - margin
  const bottom = frame.bottom - margin
  const minY = Math.min(top + margin, bottom - margin)
  const dx = x - Math.min(right, Math.max(left, x))
  const dy = y - Math.min(bottom, Math.max(minY, y))
  if (!Number.isFinite(dx + dy) || (!dx && !dy)) return
  return [frame.width / 2 + dx, frame.height / 2 + dy]
}

export function hitPlaces(results: readonly Place[], hits: readonly { properties?: GeoJSON.GeoJsonProperties }[]) {
  const indices = new Set<number>()
  for (const feature of hits) {
    const index = feature.properties?.row
    if (Number.isInteger(index) && results[index]) indices.add(index)
  }
  // Some renderers report just the top symbol. Include every point at its
  // exact position even if it belongs to a different visible source group.
  const first = results[indices.values().next().value ?? -1]?.geometry
  if (first?.type === 'Point') {
    const [x, y] = first.coordinates
    results.forEach(({ geometry: g }, index) => {
      if (g?.type === 'Point' && g.coordinates[0] === x && g.coordinates[1] === y) indices.add(index)
    })
  }
  return [...indices].map((i) => results[i])
}

export function samePosition(places: readonly Place[]) {
  const first = places[0]?.geometry
  if (places.length < 2 || first?.type !== 'Point') return false
  return places.every(
    ({ geometry: g }) =>
      g?.type === 'Point' && g.coordinates[0] === first.coordinates[0] && g.coordinates[1] === first.coordinates[1],
  )
}

// Link locally across reloads without storing private notes in a share URL.
// Use a real vertex for non-point records, never a bounding box centre that
// might lie outside the feature. The editor names that placement explicitly.
export function fieldSite(mode: MapAppId, place: Place) {
  const geometry = place.geometry
  if (!geometry || geometry.type === 'GeometryCollection') return
  let first: unknown = geometry.coordinates
  while (Array.isArray(first) && Array.isArray(first[0])) first = first[0]
  if (!Array.isArray(first)) return
  const [lng, lat] = first
  if (!validCamera({ lng, lat, z: 0 })) return
  return {
    key: JSON.stringify([mode, place.layer, place.title, lng, lat]),
    coordinate: [lng, lat] as [number, number],
    vertex: geometry.type !== 'Point',
  }
}
