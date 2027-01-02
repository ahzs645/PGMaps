/** A host selects a front door and a set of exact PGMaps routes. Never selected by the URL. */
import { INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH, INDOOR_PATH, INDOOR_STATS_PATH } from '@/pages/dev-indoor-maps/path'

export interface StandaloneSite {
  title: string
  home: string
  /** The home path is always included. Additional paths are exact, not prefixes. */
  routes?: readonly string[]
  /** Omit to retain every view of a tool, including the default view. */
  allowedViews?: readonly string[]
  /** Optional query allowlist, in addition to view. */
  parameters?: readonly string[]
  menu?: readonly { label: string; to: string }[]
}

const photos = INDOOR_PATH + '?view=photos'
const campusPhotos: StandaloneSite = {
  title: 'UNBC Campus Map',
  home: photos,
  allowedViews: ['photos'],
  parameters: ['photo'],
}
const campus: StandaloneSite = {
  title: 'UNBC Campus Map',
  home: INDOOR_PATH,
  routes: [INDOOR_CLASSES_PATH, INDOOR_LIVE_PATH, INDOOR_STATS_PATH],
  menu: [
    { label: 'Campus map', to: INDOOR_PATH },
    { label: 'Campus photos', to: photos },
    { label: 'Match a photo', to: INDOOR_PATH + '?view=photo' },
    { label: 'Walk around campus', to: INDOOR_PATH + '?view=walk' },
    { label: 'Building plans', to: INDOOR_PATH + '?view=buildings' },
    { label: 'Class schedule', to: INDOOR_CLASSES_PATH },
    { label: 'Walking distances', to: INDOOR_STATS_PATH },
    { label: 'Live buildings (simulated)', to: INDOOR_LIVE_PATH },
  ],
}

const pathOf = (path: string) => path.replace(/\/+$/, '') || '/'
const validPath = (path: string) => /^\/(?:[\w-]+(?:\/[\w-]+)*)?$/.test(path)
type Address = { pathname: string; search: string; hash: string }

/** Return a replacement URL before the router can mount anything outside this site's scope. */
export function standaloneRedirect(site: StandaloneSite, location: Address): string | undefined {
  const path = pathOf(location.pathname)
  if (path !== site.home.split('?')[0] && !site.routes?.includes(path)) return site.home
  const query = new URLSearchParams(location.search)
  if (site.allowedViews) {
    const views = query.getAll('view')
    if (views.length > 1 || !site.allowedViews.includes(views[0] ?? '')) return site.home
  }
  if (!site.parameters) return
  let changed = false
  for (const key of new Set(query.keys())) {
    if (key !== 'view' && !site.parameters.includes(key)) {
      query.delete(key)
      changed = true
    }
  }
  if (changed) return path + (query.size ? '?' + query.toString() : '') + location.hash
}

function permittedTarget(site: StandaloneSite, target: string) {
  if (typeof target !== 'string' || !validPath(target.split('?')[0]) || /[\\#\s]/.test(target)) return false
  const parsed = new URL(target, 'https://pgmaps.invalid')
  return !standaloneRedirect(site, parsed)
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

/** null means ordinary PGMaps. A broken deployment must not fall through to the full site. */
export function readStandalone(meta: (name: string) => string | null): StandaloneSite | 'invalid' | null {
  if (meta('pgmaps-public-photos') === '1') return campusPhotos
  if (meta('pgmaps-photo-library') !== null) return campus
  const config = meta('pgmaps-standalone')
  if (config === null) return null
  try {
    const site: StandaloneSite = JSON.parse(config)
    if (
      !site ||
      typeof site.title !== 'string' ||
      !site.title.trim() ||
      (site.routes !== undefined && (!strings(site.routes) || !site.routes.every(validPath))) ||
      (site.allowedViews !== undefined && !strings(site.allowedViews)) ||
      (site.parameters !== undefined && !strings(site.parameters)) ||
      !permittedTarget(site, site.home) ||
      (site.menu !== undefined &&
        (!Array.isArray(site.menu) ||
          !site.menu.every(
            (item) => typeof item.label === 'string' && item.label.trim() && permittedTarget(site, item.to),
          )))
    )
      return 'invalid'
    return site
  } catch {
    return 'invalid'
  }
}

export const standaloneSite = readStandalone((name) =>
  typeof document === 'undefined'
    ? null
    : (document.querySelector<HTMLMetaElement>('meta[name="' + name + '"]')?.content ?? null),
)
