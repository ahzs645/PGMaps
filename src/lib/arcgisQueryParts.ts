import type { FeatureCollection } from 'geojson'

/** The fewest and most parts a query is split into. */
export const QUERY_PARTS_LIMITS = { min: 2, max: 12 } as const

/** An HTTPS ArcGIS layer `/query` address, which alone can be read in parts. */
export function isArcgisQueryUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && /\/(MapServer|FeatureServer)\/\d+\/query$/.test(url.pathname)
  } catch {
    return false
  }
}

function withParams(url: string, params: Record<string, string>): string {
  const next = new URL(url)
  for (const [key, value] of Object.entries(params)) next.searchParams.set(key, value)
  return next.href
}

function answer(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('The map service returned invalid JSON.')
  const r = raw as Record<string, unknown>
  if (r.error) throw Error('The map service could not complete the query.')
  if (r.exceededTransferLimit || (r.properties as Record<string, unknown> | undefined)?.exceededTransferLimit)
    throw Error('The map service cut the answer short; nothing partial is drawn.')
  return r
}

/** The ids, in order, split into `parts` runs as even as they divide. */
export function splitIds(ids: readonly number[], parts: number): number[][] {
  const count = Math.max(1, Math.min(parts, ids.length))
  const runs: number[][] = []
  for (let i = 0; i < count; i++) {
    const run = ids.slice(Math.floor((i * ids.length) / count), Math.floor(((i + 1) * ids.length) / count))
    if (run.length) runs.push(run)
  }
  return runs
}

/**
 * One ArcGIS GeoJSON query read as `parts` smaller queries at once. The service generalizes and
 * projects every shape before it sends a byte, and that time grows with the shapes asked for:
 * BC's 700 BCTS operating areas take about 2.2 s as one query and about 0.9 s as six. The ids
 * are read first (`returnIdsOnly`, about 70 ms), each part asks for its run of them with the
 * query's own `where`, and the answer is whole or an error: a part cut short, or a count that
 * differs from the ids, refuses the read rather than drawing part of the layer.
 */
export async function readQueryInParts(
  url: string,
  parts: number,
  readJson: (url: string, signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
): Promise<FeatureCollection> {
  const inventory = answer(await readJson(withParams(url, { returnIdsOnly: 'true', f: 'json' }), signal))
  if (inventory.objectIds === null) return { type: 'FeatureCollection', features: [] }
  if (!Array.isArray(inventory.objectIds) || inventory.objectIds.some((id) => !Number.isSafeInteger(id)))
    throw Error('The map service did not list its records.')
  const ids = [...new Set(inventory.objectIds as number[])].sort((a, b) => a - b)
  const answers = await Promise.all(
    splitIds(ids, parts).map(async (run) => {
      const r = answer(await readJson(withParams(url, { objectIds: run.join(',') }), signal))
      if (r.type !== 'FeatureCollection' || !Array.isArray(r.features))
        throw Error('The map service did not return GeoJSON features.')
      return r as unknown as FeatureCollection
    }),
  )
  const features = answers.flatMap((part) => part.features)
  if (features.length !== ids.length)
    throw Error(`The map service returned ${features.length} of its ${ids.length} records.`)
  return { type: 'FeatureCollection', features }
}

/**
 * One ArcGIS GeoJSON query read by page: the count first, then every page at once. For a layer whose
 * ids would make too long an address (ArcGIS Online answers 404 past about 2,000 characters). The
 * answer is whole or an error, as above.
 */
export async function readQueryInPages(
  url: string,
  readJson: (url: string, signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
  pageSize = 2000,
): Promise<FeatureCollection> {
  const { count } = answer(await readJson(withParams(url, { returnCountOnly: 'true', f: 'json' }), signal))
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)
    throw Error('The map service did not count its records.')
  const pages = Array.from({ length: Math.ceil(count / pageSize) }, (_, i) => i * pageSize)
  const answers = await Promise.all(
    pages.map(async (offset) => {
      const raw = await readJson(
        pages.length === 1
          ? url
          : withParams(url, {
              orderByFields: 'OBJECTID',
              resultOffset: String(offset),
              resultRecordCount: String(pageSize),
            }),
        signal,
      )
      const r = raw as Partial<FeatureCollection> | null
      if (r?.type !== 'FeatureCollection' || !Array.isArray(r.features))
        throw Error('The map service did not return GeoJSON features.')
      return r.features
    }),
  )
  const features = answers.flat()
  if (features.length !== count) throw Error(`The map service returned ${features.length} of its ${count} records.`)
  return { type: 'FeatureCollection', features }
}
