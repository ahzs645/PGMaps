import { indoorOutages, readStudyLink, studyParams } from './indoorLinkValues'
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

/** The settings of each map that a link carries between the website and Field, by the names in its
 * address (`src/lib/mapApps/mapLinks.ts` reads and writes them). Forward only public map controls:
 * never a search text, an archive URL, a local id, or a name that is not listed here. */
/** Every map with a timeline keeps its place under these names (`mapTimelines.ts`). */
const TIMELINE = ['date', 'window'] as const
export const LINK_CONTROLS: Partial<Record<MapAppId, readonly string[]>> = {
  projects: ['datasets'],
  explorer: ['datasets', 'from', 'to', 'heatmap'],
  food: [...TIMELINE, 'months', 'mode', 'violationTimeline', 'hazard'],
  air: ['heatmap', 'model'],
  census: ['level', 'metric', 'category', 'variable'],
  drought: [...TIMELINE, 'droughtYear', 'droughtFrom', 'droughtTo', 'droughtAll'],
  assessment: [
    ...TIMELINE,
    'metric',
    'assessmentYear',
    'property',
    'amendments',
    'amendmentAddresses',
    'amendmentYear',
  ],
  crime: [...TIMELINE, 'heatmap'],
  water: [...TIMELINE, 'waterView', 'waterHeatmap', 'waterAreas'],
  icbc: [...TIMELINE, 'icbcDataset', 'icbcPoints', 'icbcHeatmap'],
  wars: [...TIMELINE, 'warsSpecies', 'warsPoints', 'warsHeatmap', 'warsHeatmapOptions', 'warsWinterRange'],
  openLitterMap: [...TIMELINE, 'litterCategory', 'litterObject', 'litterPoints', 'litterHeatmap', 'litterHexes'],
  ev: ['evBoundaries', 'evSrc', 'evLevel'],
  canue: [...TIMELINE, 'boundary', 'family', 'gridYear', 'measure', 'property', 'gridMonth', 'cadence', 'canueView'],
  walkability: ['walkability', 'walkabilityMode', 'walkabilityHeatmap', 'walkabilityModel'],
  index: ['src', 'level', 'w', 'ds', 'recipes', 'cw', 'norm', 'agg', 'missing', 'map', 'cfdr'],
  density: ['src', 'level', 'dm', 'map', 'cfdr'],
  correlate: ['src', 'level', 'cx', 'cy', 'cstyle', 'ccv', 'cfdr'],
}
const LONG_CONTROLS: Record<string, number> = {
  w: 2000,
  cw: 2000,
  recipes: 4096,
  walkabilityModel: 1024,
  datasets: 1024,
}
/** A list of layers has its own shape; a species or litter tag may hold spaces; the rest are plain tokens. */
function allowed(id: MapAppId, key: string, value: string) {
  if (!value || value.length > (LONG_CONTROLS[key] ?? 128)) return false
  if (key === 'datasets')
    return (id === 'projects' ? /^[a-z0-9-]+(?:,[a-z0-9-]+){0,15}$/ : /^[a-zA-Z]+(?:,[a-zA-Z]+){0,15}$/).test(value)
  if (key === 'warsSpecies' || key === 'litterCategory' || key === 'litterObject')
    return /^[\p{L}\p{N}][\p{L}\p{N} _'()&,.-]*$/u.test(value)
  // The score labs write their recipes as percent-encoded JSON, which each client parses and checks.
  if (key === 'recipes' || key === 'cw') return /^[A-Za-z0-9_.!~*'()%-]+$/.test(value)
  return /^[A-Za-z0-9_.~,-]+$/.test(value)
}
function selectionQuery(id: MapAppId, query?: string) {
  if (!query) return ''
  const source = new URLSearchParams(query)
  const result = new URLSearchParams()
  for (const key of LINK_CONTROLS[id] ?? []) {
    const values = source.getAll(key)
    if (values.length === 1 && allowed(id, key, values[0])) result.set(key, values[0])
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

/** The settings a link to the UNBC map may carry: a place, or a trip, its time and its step (`routeLink.ts`). */
const INDOOR_CONTROLS = [
  'room',
  'floor',
  'from',
  'to',
  'profile',
  'via',
  'lift',
  'at',
  'exclude',
  'instruction',
  'stepRef',
  'shelter',
  'stop',
] as const
function indoorQuery(query: string) {
  const source = new URLSearchParams(query)
  // A simulation link must never carry visitor destinations, bookings or access settings.
  if (source.get('simulation') === '1') {
    const simulation = new URLSearchParams({ simulation: '1' })
    for (const key of ['building', 'floor', 'scenario', 'look', 'mode', 'minute']) {
      const value = source.get(key)
      if (value && /^[a-zA-Z0-9-]{1,16}$/.test(value)) simulation.set(key, value)
    }
    return simulation.toString()
  }
  const study = readStudyLink(source)
  if (study) return studyParams('', study).toString()
  const result = new URLSearchParams()
  for (const key of INDOOR_CONTROLS)
    for (const value of source.getAll(key).slice(0, key === 'exclude' ? 40 : 1))
      // Room numbers, "Lockers 697–754" and the graph's own keys. The map looks each one up.
      if (/^[\p{L}\p{N}][\p{L}\p{N} _.:/@–-]{0,127}$/u.test(value)) result.append(key, value)
  for (const { value } of indoorOutages(source)) result.append('out', value)
  return result.toString()
}
/** The UNBC map is not one of the catalogue's maps, so it has a link of its own. */
export function indoorPhoneLink(search = '') {
  const query = indoorQuery(search)
  return 'pgmaps-field://indoor' + (query ? '?' + query : '')
}
/** The place or trip to open, empty for the campus, or nothing where this is no UNBC link. */
export function readIndoorLink(link: string): string | undefined {
  const match = /^pgmaps-field(?:-dev|-preview)?:\/\/indoor\/?(?:\?([^#]*))?$/.exec(link)
  return match ? indoorQuery(match[1] ?? '') : undefined
}
