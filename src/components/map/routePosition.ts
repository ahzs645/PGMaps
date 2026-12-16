import { haversineKm } from '@/lib/geo'

type Point = { lng: number; lat: number }

/** Interpolate along a road by distance, independent of the density of its saved vertices. */
export function routePosition(path: readonly Point[]) {
  if (path.length < 2) throw new RangeError('A route needs at least two points')
  const distances = [0]
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    distances.push(distances[i - 1] + haversineKm(a.lat, a.lng, b.lat, b.lng))
  }
  return (fraction: number): Point => {
    if (fraction <= 0) return path[0]
    const distance = fraction * distances[distances.length - 1]
    const next = distances.findIndex((d) => d > distance)
    if (next < 1) return path[path.length - 1]
    const t = (distance - distances[next - 1]) / (distances[next] - distances[next - 1])
    const a = path[next - 1],
      b = path[next]
    return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
  }
}
