import { corridorLink } from './views'

/** A small, explicit handoff between independent maps. Longitude first, as in GeoJSON. */
export function readPoint(params: URLSearchParams): [number, number] | null {
  const parts = params.get('point')?.split(',')
  if (parts?.length !== 2 || !parts.every((s) => /^-?\d+(\.\d+)?$/.test(s))) return null
  const [lng, lat] = parts.map(Number)
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 89.9 ? [lng, lat] : null
}
function pointQuery([lng, lat]: readonly number[]) {
  return '&point=' + lng.toFixed(6) + ',' + lat.toFixed(6)
}
export function diagramForPoint(at: readonly number[], name: string, radius: number, terrain = false) {
  const size = Math.max(25, Math.min(1200, Math.round(radius)))
  return (
    corridorLink('diagram') +
    pointQuery(at) +
    '&name=' +
    encodeURIComponent(name) +
    '&radius=' +
    size +
    (terrain ? '&terrain=1' : '')
  )
}
export function screeningForPoint({ lng, lat }: { lng: number; lat: number }) {
  return (
    corridorLink('screening') + (lng >= -140 && lng <= -113 && lat >= 48 && lat <= 60.1 ? pointQuery([lng, lat]) : '')
  )
}
