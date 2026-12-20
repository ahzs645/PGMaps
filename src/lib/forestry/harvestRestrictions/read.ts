/**
 * The harvest restriction summary of a footprint, read live from DataBC: each designation of
 * `sources.ts` that DataBC's WFS publishes is read by the footprint's own parts (`INTERSECTS` with
 * each part's outer ring, together as one MULTIPOLYGON, part by part where that fails), filtered by
 * the source's own query, and the records overlaid in `overlay.ts`. A port of the cache and overlay
 * steps of bcgov/harvest-restrictions (Apache-2.0; `NOTICE-HARVEST-RESTRICTIONS.md`): the Python
 * downloads every source province-wide with `bcdata`, this asks only for the records on the ground.
 *
 * A source DataBC does not answer, or that holds more records than `cap`, is listed as such and the
 * summary says it is incomplete: never read as *none*. File sources are listed as not read.
 *
 * DOM- and network-free: `fetch` is passed in. Only the source's name and key fields are kept.
 */
import { toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import {
  keepFields,
  PER_PART,
  readAcrossParts,
  TOGETHER,
  wfsRead,
  type Fetch,
  type PartGrouping,
  type RawFeature,
} from '@/lib/forestry/wfsReads'
import { overlayDesignations, summarize, type DesignationShape, type RestrictionSummary } from './overlay'
import {
  HARVEST_RESTRICTION_SOURCES,
  isWfsSource,
  LAND_BASE_ALIAS,
  type HarvestRestrictionSource,
  type WfsSource,
} from './sources'

/** Most records one source may return on a footprint; past it the source is `truncated`. */
export const SOURCE_CAP = 2000
/** Sources asked at once: DataBC answers each in one to two seconds; 41 one after another took over a minute. */
export const READ_CONCURRENCY = 8

export type SourceStatus =
  | { alias: string; status: 'read'; records: number }
  | { alias: string; status: 'truncated'; records: number }
  | { alias: string; status: 'failed'; message: string }
  | { alias: string; status: 'not-read'; reason: string }

export interface HarvestRestrictionRead {
  readOn: string
  summary: RestrictionSummary
  sources: SourceStatus[]
  /** Every WFS source answered in full: the summary covers every designation DataBC publishes. */
  complete: boolean
}

export interface ReadProgress {
  done: number
  total: number
}

/** A value as text: a trimmed string or a finite number, else `null` (as the ground reader's). */
const valueText = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : null

const isArea = (g: RawFeature['geometry']): g is Shape => g?.type === 'Polygon' || g?.type === 'MultiPolygon'

/** The CQL a source is asked with: its own query and the footprint's rings. */
export const sourceFilter = (source: WfsSource, intersects: string) =>
  source.query ? `(${source.query}) AND ${intersects}` : intersects

async function readSource(
  source: WfsSource,
  footprint: Shape,
  fetch: Fetch,
  signal: AbortSignal | undefined,
  cap: number,
): Promise<{ features: RawFeature[]; truncated: boolean }> {
  const fields = [source.nameField, source.primaryKey].filter((f): f is string => Boolean(f))
  const read = async (grouping: PartGrouping) => {
    let truncated = false
    const features = await readAcrossParts(
      footprint,
      async (intersects) => {
        const answer = await wfsRead({
          fetch,
          signal,
          layer: `pub:${source.layer}`,
          filter: sourceFilter(source, intersects),
          propertyName: [...fields, source.geometryField].join(','),
          sortBy: source.primaryKey ?? fields[0] ?? source.geometryField,
          cap,
        })
        truncated ||= answer.truncated
        return answer.features.map((f) => ({ ...f, properties: keepFields(f.properties, fields) }))
      },
      source.geometryField,
      (f) => (source.primaryKey && valueText(f.properties[source.primaryKey])) || String(f.id ?? JSON.stringify(f)),
      false,
      grouping,
    )
    return { features, truncated: truncated || features.length > cap }
  }
  try {
    return await read(TOGETHER)
  } catch (e) {
    if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) throw e
    return read(PER_PART)
  }
}

/** A source's records as overlay inputs, in BC Albers. */
export function designationsOf(source: HarvestRestrictionSource, features: RawFeature[]): DesignationShape[] {
  return features.flatMap((f) =>
    isArea(f.geometry)
      ? [
          {
            ref: {
              rank: source.rank,
              alias: source.alias,
              description: source.description,
              classRank: source.classRank,
              primaryKey: source.primaryKey ? valueText(f.properties[source.primaryKey]) : null,
              name: source.nameField ? valueText(f.properties[source.nameField]) : null,
            },
            geometry: toAlbers(f.geometry),
          },
        ]
      : [],
  )
}

/** Runs `tasks` at most `limit` at a time, in order of start. */
async function pooled<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const out = new Array<T>(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      out[i] = await tasks[i]()
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return out
}

export async function readHarvestRestrictions({
  footprint,
  fetch,
  signal,
  readOn,
  onProgress,
  sources = HARVEST_RESTRICTION_SOURCES,
  cap = SOURCE_CAP,
}: {
  footprint: Shape
  fetch: Fetch
  signal?: AbortSignal
  readOn: string
  onProgress?: (progress: ReadProgress) => void
  sources?: readonly HarvestRestrictionSource[]
  cap?: number
}): Promise<HarvestRestrictionRead> {
  const wfs = sources.filter(isWfsSource)
  let done = 0
  onProgress?.({ done, total: wfs.length })
  const answers = await pooled(
    wfs.map((source) => async () => {
      try {
        const answer = await readSource(source, footprint, fetch, signal, cap)
        return { source, ...answer, error: null as string | null }
      } catch (e) {
        if (signal?.aborted) throw e
        return { source, features: [], truncated: false, error: e instanceof Error ? e.message : 'The read failed.' }
      } finally {
        onProgress?.({ done: ++done, total: wfs.length })
      }
    }),
    READ_CONCURRENCY,
  )
  const statuses = new Map<string, SourceStatus>()
  const designations: DesignationShape[] = []
  for (const a of answers) {
    const alias = a.source.alias
    if (a.error !== null) statuses.set(alias, { alias, status: 'failed', message: a.error })
    else {
      statuses.set(alias, { alias, status: a.truncated ? 'truncated' : 'read', records: a.features.length })
      designations.push(...designationsOf(a.source, a.features))
    }
  }
  for (const s of sources)
    if (!isWfsSource(s))
      statuses.set(s.alias, {
        alias: s.alias,
        status: 'not-read',
        reason:
          s.alias === LAND_BASE_ALIAS
            ? 'The land base: the footprint stands in for it.'
            : `A file in the province's bucket (${s.file}), not on DataBC's WFS.`,
      })
  const summary = summarize(overlayDesignations(toAlbers(footprint), designations))
  const ordered = sources.map((s) => statuses.get(s.alias)!)
  return {
    readOn,
    summary,
    sources: ordered,
    complete: ordered.every((s) => s.status === 'read' || s.status === 'not-read'),
  }
}
