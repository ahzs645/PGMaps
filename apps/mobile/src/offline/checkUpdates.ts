import { RESTAURANT_SOURCE_PATHS } from '@/maps/foodmap/restaurantData'
import type { Place } from '@/lib/mapApps/places'
import { stationPath } from '../tools/stationData'
import { withBase } from '../maps/source'
import type { Area } from './area'
import { basemapVersion, planet, publicPath, sourceVersion, type Version } from './versions'

type Result = 'changed' | 'same' | 'unknown' | 'failed'
export type Check = { at: number; label: string; changed: boolean; detail: string; failed: boolean }

function compare(before: Version, after: Version, savedAt: string): Result {
  if (before.tag && after.tag) return before.tag === after.tag ? 'same' : 'changed'
  if (after.modified) {
    if (before.modified) return Date.parse(after.modified) === Date.parse(before.modified) ? 'same' : 'changed'
    if (Date.parse(after.modified) > Date.parse(savedAt)) return 'changed'
  }
  return 'unknown'
}

// One batch per open manager. Use GET for version manifests only, never for raw data or map tiles.
export function updateBatch(
  signal: AbortSignal,
  read: (area: Area) => Promise<{ places: Place[] }>,
  request: typeof fetch = fetch,
) {
  const requests = new Map<string, Promise<Version>>()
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
    if (a.tiles) {
      let status: Result = 'unknown'
      if (a.basemapVersion) {
        tiles ??= fetchVersion(planet, 'GET', async (res) => basemapVersion((await res.json()).tiles?.[0]))
        const current = await tiles.catch(() => undefined)
        status = !current ? 'failed' : current === a.basemapVersion ? 'same' : 'changed'
      }
      if (status === 'same') details.push('Basemap version matches.')
      if (status === 'changed') details.push('A different basemap edition is available.')
      checks.push(status)
    }
    const changed = checks.includes('changed'),
      failed = checks.includes('failed'),
      unknown = checks.includes('unknown')
    if (unknown) details.push('Some sources lack comparable version information. Check the dates below.')
    if (failed) details.push('Could not reach or verify a source. Try again when connected.')
    return {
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
