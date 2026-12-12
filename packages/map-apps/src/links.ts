import { MAP_APPS, mapApp, type MapAppId } from './catalogue'

export type MapCamera = { lng: number; lat: number; z: number }
export type Destination = { id: MapAppId; camera?: MapCamera }
export const SITE = 'https://pgmaps.ahmadjalil.com'

export function validCamera(c: MapCamera) {
  return (
    Number.isFinite(c.lng) &&
    Math.abs(c.lng) <= 180 &&
    Number.isFinite(c.lat) &&
    Math.abs(c.lat) <= 85.051129 &&
    Number.isFinite(c.z) &&
    c.z >= 0 &&
    c.z <= 22
  )
}

export function readCamera(query: string): MapCamera | undefined {
  const q = new URLSearchParams(query)
  const values = ['lng', 'lat', 'z'].map((key) => q.get(key)?.trim())
  if (values.some((v) => !v)) return
  const [lng, lat, z] = values.map(Number)
  const camera = { lng, lat, z }
  return validCamera(camera) ? camera : undefined
}

function withCamera(path: string, c?: MapCamera) {
  if (!c || !validCamera(c)) return path
  return (
    path +
    (path.includes('?') ? '&' : '?') +
    'lng=' +
    c.lng.toFixed(5) +
    '&lat=' +
    c.lat.toFixed(5) +
    '&z=' +
    c.z.toFixed(2)
  )
}

export function webPath({ id, camera }: Destination) {
  return withCamera(mapApp(id).path, camera)
}

export function phoneLink({ id, camera }: Destination) {
  return withCamera('pgmaps-field://map/' + id, camera)
}

/** A handoff can only navigate to a known mode and camera. Never forward arbitrary URLs or files. */
export function readPhoneLink(link: string): Destination | undefined {
  const match = /^pgmaps-field(?:-dev|-preview)?:\/\/map\/([a-zA-Z]+)(?:\?([^#]*))?$/.exec(link)
  if (!match) return
  const app = MAP_APPS.find((a) => a.id === match[1])
  if (!app) return
  const camera = readCamera(match[2] ?? '')
  return { id: app.id, ...(camera ? { camera } : {}) }
}
