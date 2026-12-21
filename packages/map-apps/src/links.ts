import { MAP_APPS, mapApp, type MapAppId } from './catalogue'
import { SITE_CONFIG } from '../../../src/lib/siteConfig'

export type MapCamera = { lng: number; lat: number; z: number }
export type Destination = { id: MapAppId; camera?: MapCamera; project?: string; selection?: string }
export type StoryLocation = { scene?: string; lang?: string; section?: string }

/** A regular reader uses a stable scene id. Linked documents instead use their
 * authored chapter, slide or stop id, which the website carries as a fragment. */
export function readStoryLocation(query = '', hash = ''): StoryLocation {
  const source = new URLSearchParams(query)
  if (hash.startsWith('#') && hash.length > 1) {
    try {
      source.append('section', decodeURIComponent(hash.slice(1)))
    } catch {
      // A malformed fragment must not prevent opening the project.
    }
  }
  const one = (key: keyof StoryLocation) => (source.getAll(key).length === 1 && source.get(key)) || ''
  const section = one('section')
  const scene = one('scene')
  const lang = one('lang')
  const id = /^[a-zA-Z0-9_-]{1,128}$/
  return {
    ...(id.test(section) ? { section } : id.test(scene) ? { scene } : {}),
    ...(/^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8}){0,5}$/.test(lang) ? { lang } : {}),
  }
}

export function storySelection(place: StoryLocation) {
  const query = new URLSearchParams()
  if (place.section) query.set('section', place.section)
  else if (place.scene) query.set('scene', place.scene)
  if (place.lang) query.set('lang', place.lang)
  return query.toString()
}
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

// Forward only public map controls. Neither client accepts an archive URL,
// a local id, or an arbitrary query string supplied by a link.
function selectionQuery(id: MapAppId, query?: string) {
  if (!query) return ''
  const keys =
    id === 'projects'
      ? ['datasets']
      : id === 'ev'
        ? ['evBoundaries', 'evSrc', 'evLevel']
        : id === 'canue'
          ? ['boundary', 'family', 'gridYear', 'measure', 'property', 'gridMonth', 'cadence', 'canueView']
          : id === 'walkability'
            ? ['walkability', 'walkabilityMode', 'walkabilityHeatmap', 'walkabilityModel']
            : id === 'index'
              ? ['src', 'level', 'w', 'norm', 'agg', 'missing', 'map', 'cfdr']
              : id === 'density'
                ? ['src', 'level', 'dm', 'map', 'cfdr']
                : id === 'correlate'
                  ? ['src', 'level', 'cx', 'cy', 'cstyle', 'ccv', 'cfdr']
                  : []
  const source = new URLSearchParams(query)
  const result = new URLSearchParams()
  for (const key of keys) {
    const value = source.get(key)
    if (
      key === 'datasets' &&
      (source.getAll(key).length !== 1 || !value || !/^[a-z0-9-]+(?:,[a-z0-9-]+){0,15}$/.test(value))
    )
      continue
    if (
      value &&
      value.length <= (key === 'walkabilityModel' || key === 'datasets' ? 1024 : key === 'w' ? 2000 : 128) &&
      /^[A-Za-z0-9_.~,-]+$/.test(value)
    )
      result.set(key, value)
  }
  if (id === 'projects' && !result.has('datasets')) return storySelection(readStoryLocation(query))
  return result.toString()
}
function withSelection(path: string, id: MapAppId, selection?: string) {
  const text = selectionQuery(id, selection)
  return text ? path + (path.includes('?') ? '&' : '?') + text : path
}

export function webPath({ id, camera, project, selection }: Destination) {
  const slug = projectSlug(id, project)
  const path = mapApp(id).path + (slug ? '/' + slug : '')
  if (slug && selection) {
    const { section, lang } = readStoryLocation(selectionQuery(id, selection))
    if (section) return withCamera(withSelection(path, id, storySelection({ lang })), camera) + '#' + section
  }
  return withCamera(withSelection(path, id, selection), camera)
}

export function phoneLink({ id, camera, project, selection }: Destination) {
  const slug = projectSlug(id, project)
  return withCamera(withSelection('pgmaps-field://map/' + id + (slug ? '?project=' + slug : ''), id, selection), camera)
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
  const selection = selectionQuery(app.id, match[2])
  return {
    id: app.id,
    ...(selection ? { selection } : {}),
    ...(camera ? { camera } : {}),
    ...(project ? { project } : {}),
  }
}
