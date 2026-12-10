/**
 * Reads of the published LiDAR analysis (`state/reads.ts`): the analysis summary every tool opens on,
 * the crown segmentation, and the inventory run. Each request names its files (the web hooks pass
 * the URLs Vite gives them) and a retry count, so a retry is a new read and the last one is let go.
 * The checks are the tools' own plain functions, unchanged. Portable.
 */
import { checkAnalysisSummary } from '../data'
import { checkInventoryData } from '../inventory/summary'
import type { InventoryData } from '../inventory/types'
import type { TreeIsolation } from '../treeIsolation'
import type { AnalysisSummary } from '../types'
import { readFamily } from '@/lib/state/reads'
import { timedRead } from './reads'

export interface SummaryRequest {
  /** `summary.json` beside the analysis products. */
  url: string
  /** What to say when the deployment (or a dev checkout) has no analysis: an HTML page or a 404. */
  missing: string
  attempt: number
}

/** The analysis summary (`useLidarSummary`): 20 s, then "timed out". */
export const summaryReadAtom = readFamily('lidar:summary', (request: SummaryRequest) =>
  timedRead(
    async (fetch, signal): Promise<AnalysisSummary> => {
      const response = await fetch(request.url, { signal })
      // A dev server or SPA fallback answers a missing file with index.html and a 200.
      if (!response.ok || (response.headers.get('content-type') ?? '').includes('text/html'))
        throw Error(request.missing)
      const data: unknown = await response.json()
      checkAnalysisSummary(data)
      return data
    },
    { timeoutMs: 20_000, timedOut: 'The analysis request timed out.' },
  ),
)

export interface TreeIsolationRequest {
  /** The crown segmentation (`treeIsolation.generated.json`). */
  treeUrl: string
  /** The analysis products' `checksums.json`, which the crowns' inputs must match. */
  checksumsUrl: string
  /** The analysis summary's source hash. */
  hash: string
  attempt: number
}

/** The crown segmentation (`useTreeIsolation`), checked against the source and its inputs: 30 s. */
export const treeIsolationReadAtom = readFamily('lidar:tree-isolation', (request: TreeIsolationRequest) =>
  timedRead(
    async (fetch, signal): Promise<TreeIsolation> => {
      const responses = await Promise.all([fetch(request.treeUrl, { signal }), fetch(request.checksumsUrl, { signal })])
      if (responses.some((r) => !r.ok)) throw Error('Crown data unavailable')
      const [next, checksums] = (await Promise.all(responses.map((r) => r.json()))) as [
        TreeIsolation,
        Record<string, { sha256: string }>,
      ]
      if (next.schema_version !== 1 || next.source_sha256 !== request.hash) throw Error('Crown source mismatch')
      for (const [name, digest] of Object.entries(next.input_sha256))
        if (checksums[name]?.sha256 !== digest) throw Error('Crown input mismatch')
      return next
    },
    { timeoutMs: 30_000, timedOut: 'Crown request timed out' },
  ),
)

export interface InventoryRequest {
  url: string
  /** The analysis summary's source hash, when known; the run must be of it. */
  source?: string
  attempt: number
}

/** The inventory run (`useInventoryData`): 45 s, after which it prints the abort, as before. */
export const inventoryReadAtom = readFamily('lidar:inventory', (request: InventoryRequest) =>
  timedRead(
    async (fetch, signal): Promise<InventoryData> => {
      const response = await fetch(request.url, { signal })
      if (!response.ok) throw Error(`Inventory unavailable (${response.status})`)
      const next = (await response.json()) as InventoryData
      checkInventoryData(next, request.source)
      return next
    },
    { timeoutMs: 45_000 },
  ),
)
