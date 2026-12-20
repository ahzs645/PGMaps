import { revisionPath, revisionSources } from '@/lib/mapApps/sourceRevisions'
import { RESTAURANT_SOURCE_PATHS } from '@/maps/foodmap/restaurantData'
import type { Place } from '@/lib/mapApps/places'
import { stationPath } from '../tools/stationData'
import { withBase } from '../maps/source'
import type { Area } from './area'
import { basemapVersion, planet, publicPath, sourceVersion, validRevision, type Version } from './versions'
import { PACK_SOURCES, type Pack } from '@/lib/offlinePacks/model'
import { packUpdates } from '@/lib/offlinePacks/jobs'

type Result = 'changed' | 'same' | 'unknown' | 'failed'
export type Check = {
  basemap?: { status: Result; edition?: string }
  at: number
  label: string
  changed: boolean
  detail: string
  failed: boolean
}

// Pages can use the file's modification time and length as its ETag.
// A site rebuild changes that timestamp without changing any map data.
// Only interpret this format when Last-Modified confirms the embedded time.
function timestampTag(v: Version) {
  const parts = v.tag?.match(/^"([0-9a-f]+)-([0-9a-f]+)"$/i)
  if (parts && v.modified && parseInt(parts[1], 16) * 1000 === Date.parse(v.modified)) return parseInt(parts[2], 16)
}

function compare(before: Version, after: Version, savedAt: string): Result {
  if (before.tag && before.tag === after.tag) return 'same'
  const previous = before.modified && Date.parse(before.modified)
  const current = after.modified && Date.parse(after.modified)
  if (previous && current && current < previous) return 'unknown'
  const size = timestampTag(after)
  if (size !== undefined) {
    const originalSize = timestampTag(before)
    // A different length confirms a change. Equal lengths alone prove neither
    // equality nor a change for older downloads without a content revision.
    if (originalSize === undefined || originalSize === size) return 'unknown'
    return 'changed'
  }
  if (before.tag && after.tag) return 'changed'
  if (current) {
    if (previous) return current === previous ? 'same' : 'changed'
    if (current > Date.parse(savedAt)) return 'changed'
  }
  return 'unknown'
}

// One batch per open manager. Use GET for version manifests only, never for raw data or map tiles.
// `manifest` reads a download's terrain-and-conditions pack (offline/packFiles.ts), checked without the network.
export function updateBatch(
  signal: AbortSignal,
  read: (area: Area) => Promise<{ places: Place[] }>,
  request: typeof fetch = fetch,
  manifest?: (area: Area) => Pack | undefined,
) {
  const requests = new Map<string, Promise<Version>>()
  let revisions: Promise<Record<string, unknown> | undefined> | undefined
  let catalogue: Promise<Map<string, string>> | undefined, tiles: Promise<string | undefined> | undefined
  async function fetchVersion<T>(
    url: string,
    method: 'GET' | 'HEAD',
    parse: (res: Response) => T | Promise<T>,
  ): Promise<T> {
    if (signal.aborted) throw Error('Cancelled')
    const c = new AbortController()
    const stop = () => c.abort()
    signal.addEventListener('abort', stop)
    const timer = setTimeout(stop, 9000)
    try {
      const res = await request(url, { method, signal: c.signal, headers: { 'Cache-Control': 'no-cache' } })
      if (!res.ok) throw Error('Check failed')
      return await parse(res)
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', stop)
    }
  }
  async function header(url: string, before: Version, a: Area): Promise<Result> {
    if (before.revision && revisionSources.includes(before.path)) {
      revisions ??= fetchVersion(withBase(revisionPath), 'GET', async (res) => {
        const data: unknown = await res.json()
        return data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
      }).catch(() => undefined)
      const current = (await revisions)?.[before.path]
      if (validRevision(current)) return before.revision === current ? 'same' : 'changed'
    }
    if (!requests.has(url))
      requests.set(
        url,
        fetchVersion(url, 'HEAD', (res) => sourceVersion('', res.headers)),
      )
    try {
      return compare(before, await requests.get(url)!, a.savedAt)
    } catch {
      return 'failed'
    }
  }
  async function project(p: Place): Promise<Result> {
    const revision = p.facts?.guide?.revision
    if (!p.project || !revision) return 'unknown'
    catalogue ??= fetchVersion(withBase('/data/projects/index.json'), 'GET', async (res) => {
      const body: { projects: { catalog?: { slug?: string }; revision?: string }[] } = await res.json()
      const revisions = new Map<string, string>()
      for (const x of body.projects)
        if (x.catalog?.slug && typeof x.revision === 'string') revisions.set(x.catalog.slug, x.revision)
      return revisions
    })
    const current = (await catalogue).get(p.project)
    return !current ? 'unknown' : current === revision ? 'same' : 'changed'
  }
  async function data(a: Area): Promise<Result[]> {
    if (a.mode === 'projects') return [await project((await read(a)).places[0])]
    if (a.mode === 'air' && !a.versions?.length) {
      const checks: Result[] = []
      for (const p of (await read(a)).places.slice(0, 2)) {
        const url = p.facts?.hours && stationPath(p)
        checks.push(url ? await header(url, { path: '' }, a) : 'unknown')
      }
      return checks
    }
    const paths: Version[] =
      a.versions ?? (a.mode === 'food' ? Object.values(RESTAURANT_SOURCE_PATHS).map((path) => ({ path })) : [])
    const results: Result[] = []
    for (const v of paths) results.push(publicPath(v.path) ? await header(withBase(v.path), v, a) : 'unknown')
    return results
  }
  return async (a: Area): Promise<Check> => {
    const checks: Result[] = []
    const details: string[] = []
    if (a.records) {
      const sources = await data(a).catch((): Result[] => ['failed'])
      if (sources.length) checks.push(...sources)
      else checks.push('unknown')
      if (sources.includes('changed'))
        details.push(
          a.mode === 'projects'
            ? 'A different project revision is available.'
            : 'A source file has changed since download.',
        )
      const same = sources.filter((s) => s === 'same').length
      if (same)
        details.push(
          a.mode === 'projects'
            ? 'Project revision matches the catalogue.'
            : same + (same === 1 ? ' source file matches.' : ' source files match.'),
        )
    }
    let basemap: Check['basemap']
    if (a.tiles) {
      let edition: string | undefined
      let status: Result = 'unknown'
      if (a.basemapVersion) {
        tiles ??= fetchVersion(planet, 'GET', async (res) => basemapVersion((await res.json()).tiles?.[0]))
        edition = await tiles.catch(() => undefined)
        status = !edition ? 'failed' : edition === a.basemapVersion ? 'same' : 'changed'
      }
      basemap = { status, edition }
      if (status === 'same') details.push('Basemap version matches.')
      if (status === 'changed') details.push('A different basemap edition is available.')
      checks.push(status)
    }
    if (a.pack && manifest) {
      // `packUpdates`: terrain is a fixed edition; a forecast past its stale time has a newer one by definition.
      let pack: Pack | undefined
      try {
        pack = manifest(a)
      } catch {
        pack = undefined
      }
      if (!pack) {
        checks.push('failed')
        details.push('The terrain pack could not be read; open the download to repair it.')
      } else {
        // The street edition is the basemap check's, above.
        const updates = packUpdates(pack, new Date()).filter((u) => u.source !== 'streets')
        const old = updates.filter((u) => u.status === 'changed').map((u) => PACK_SOURCES[u.source].label)
        if (old.length) {
          checks.push('changed')
          details.push(
            'Newer conditions than the kept ' +
              old.join(' and ').toLowerCase() +
              ': refresh conditions on the download’s page.',
          )
        } else if (updates.length) {
          checks.push('same')
          details.push('Terrain and conditions are current.')
        }
      }
    }
    const changed = checks.includes('changed'),
      failed = checks.includes('failed'),
      unknown = checks.includes('unknown')
    if (unknown)
      details.push('Some sources could not be verified. A new file date alone may reflect a website rebuild.')
    if (failed) details.push('Could not reach or verify a source. Try again when connected.')
    return {
      basemap,
      at: Date.now(),
      changed,
      failed,
      detail: details.join(' '),
      label: changed
        ? 'Update available'
        : failed
          ? 'Check incomplete'
          : unknown
            ? checks.includes('same')
              ? 'Partially checked'
              : 'Version unavailable'
            : 'Checked versions match',
    }
  }
}
