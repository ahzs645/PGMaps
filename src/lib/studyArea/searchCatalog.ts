import { fetchJson } from '@/lib/fetchJson'
import type { BoundarySearchRecord } from './searchIndex'

interface BoundarySearchCatalog {
  version: 1
  records: BoundarySearchRecord[]
}

interface BoundarySearchManifest {
  version: 1
  /** Areas in each `source:level`. Absent from an index built before they were counted. */
  counts?: Record<string, number>
  catalog: {
    file: string
    revision: string
  }
}

/** How many areas each `source:level` has, from the index's small manifest rather than its catalogue. */
export async function loadBoundaryCounts(signal?: AbortSignal): Promise<Record<string, number>> {
  const manifest = await fetchJson<BoundarySearchManifest>('/data/boundary-search/manifest.json', signal)
  return manifest.counts ?? {}
}

/** The whole catalogue: 27 MB of text once unpacked, so only the search worker reads it. */
export async function loadBoundarySearchCatalog(signal?: AbortSignal): Promise<BoundarySearchRecord[]> {
  const manifest = await fetchJson<BoundarySearchManifest>('/data/boundary-search/manifest.json', signal)
  if (manifest.version !== 1) throw new Error(`Unsupported boundary search manifest version: ${manifest.version}`)
  const separator = manifest.catalog.file.includes('?') ? '&' : '?'
  const catalog = await fetchJson<BoundarySearchCatalog>(
    `/data/boundary-search/${manifest.catalog.file}${separator}v=${encodeURIComponent(manifest.catalog.revision)}`,
    signal,
  )
  if (catalog.version !== 1 || !Array.isArray(catalog.records)) {
    throw new Error('Boundary search catalog is invalid')
  }
  return catalog.records
}
