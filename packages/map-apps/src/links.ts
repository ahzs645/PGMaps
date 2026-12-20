import { MAP_APPS, mapApp, type MapAppId } from './catalogue'
import { SITE_CONFIG } from '../../../src/lib/siteConfig'

export type MapCamera = { lng: number; lat: number; z: number }
export type Destination = { id: MapAppId; camera?: MapCamera; project?: string }
/** The public site's origin; set in `src/config/site.json`, never here. */
export const SITE: string = SITE_CONFIG.origin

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

function projectSlug(id: MapAppId, slug?: string) {
  return id === 'projects' && slug && /^[a-z0-9][a-z0-9_-]{0,159}$/.test(slug) ? slug : undefined
}

export function webPath({ id, camera, project }: Destination) {
  const slug = projectSlug(id, project)
  return withCamera(mapApp(id).path + (slug ? '/' + slug : ''), camera)
}

export function phoneLink({ id, camera, project }: Destination) {
  const slug = projectSlug(id, project)
  return withCamera('pgmaps-field://map/' + id + (slug ? '?project=' + slug : ''), camera)
}

/** Project slugs are looked up in the public catalogue. Never forward arbitrary URLs or files. */
export function readPhoneLink(link: string): Destination | undefined {
  const match = /^pgmaps-field(?:-dev|-preview)?:\/\/map\/([a-zA-Z]+)(?:\?([^#]*))?$/.exec(link)
  if (!match) return
  const app = MAP_APPS.find((a) => a.id === match[1])
  if (!app) return
  const camera = readCamera(match[2] ?? '')
  const slugs = new URLSearchParams(match[2] ?? '').getAll('project')
  const project = projectSlug(app.id, slugs[0])
  if (slugs.length && (!project || slugs.length !== 1)) return
  return { id: app.id, ...(camera ? { camera } : {}), ...(project ? { project } : {}) }
}
