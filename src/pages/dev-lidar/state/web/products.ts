/**
 * Reads of the published LiDAR products whose checks need the browser (`crypto.subtle`) or a module
 * that is not portable: the analysis workflows, the model comparisons and the VRI volume snapshot.
 * The same shape as the portable reads (`state/reads.ts`); a web binding.
 */
import type { ModelData, WorkflowData } from '../../analysisWorkflows'
import type { CanopyHeatmaps } from '../../canopyHeatmaps'
import { validateComparisonData, type ComparisonData } from '../../comparisons/data'
import type { ForestData } from '../../forestry'
import type { SpeciesContext, SpeciesData } from '../../species'
import { checkVriVolumeData, type VriVolumeData } from '../../volume/vri'
import { readFamily } from '@/lib/state/reads'
import { timedRead } from '../reads'

export interface WorkflowProducts {
  workflows: WorkflowData
  models: ModelData
  forestry: ForestData
  species: SpeciesData
  speciesContext: SpeciesContext
  heatmaps: CanopyHeatmaps
}

export interface WorkflowRequest {
  urls: {
    workflows: string
    models: string
    checksums: string
    forestry: string
    heatmaps: string
    species: string
    speciesContext: string
  }
  sourceHash: string
  attempt: number
}

const hex = (digest: ArrayBuffer) => Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')

/**
 * The analysis workflows (`useWorkflowData`), every product checked against the source, the
 * checksums and each other, as before: 30 s.
 */
export const workflowReadAtom = readFamily('lidar:workflows', (request: WorkflowRequest) =>
  timedRead(
    async (fetch, signal): Promise<WorkflowProducts> => {
      const { urls, sourceHash } = request
      const digests: Record<string, string> = {}
      const read = async (url: string) => {
        const response = await fetch(url, { signal })
        if (!response.ok) throw Error('Workflow data unavailable')
        const body = await response.text()
        if (url === urls.forestry || url === urls.species)
          digests[url] = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)))
        return JSON.parse(body)
      }
      const [workflows, models, checksums, forestry, heatmaps, species, speciesContext] = (await Promise.all([
        read(urls.workflows),
        read(urls.models),
        read(urls.checksums),
        read(urls.forestry),
        read(urls.heatmaps),
        read(urls.species),
        read(urls.speciesContext),
      ])) as [
        WorkflowData,
        ModelData,
        Record<string, { sha256: string }>,
        ForestData,
        CanopyHeatmaps,
        SpeciesData,
        SpeciesContext,
      ]
      if (
        speciesContext.schema_version !== 1 ||
        speciesContext.source_sha256 !== sourceHash ||
        species.schema_version !== 1 ||
        species.source_sha256 !== sourceHash ||
        workflows.schema_version !== 1 ||
        models.schema_version !== 1 ||
        forestry.schema_version !== 1 ||
        heatmaps.schema_version !== 1 ||
        heatmaps.source_sha256 !== sourceHash ||
        forestry.source_sha256 !== sourceHash ||
        workflows.source_sha256 !== sourceHash ||
        models.source_sha256 !== sourceHash
      )
        throw Error('Workflow source version mismatch. Results are hidden.')
      for (const [name, hash] of [
        ...Object.entries(species.input_sha256),
        ...Object.entries(workflows.input_sha256),
        ...Object.entries(forestry.input_sha256),
        ...Object.entries(heatmaps.input_sha256),
      ])
        if (checksums[name]?.sha256 !== hash) throw Error(`Workflow input mismatch: ${name}. Results are hidden.`)
      if (models.candidate_sha256 !== checksums['building-candidates.geojson']?.sha256)
        throw Error('Model candidate version mismatch')
      if (species.forestry_sha256 !== digests[urls.forestry])
        throw Error('Species model forestry input mismatch. Results are hidden.')
      if (
        speciesContext.forestry_sha256 !== digests[urls.forestry] ||
        speciesContext.species_sha256 !== digests[urls.species]
      )
        throw Error('Species context input mismatch. Results are hidden.')
      return { workflows, models, forestry, heatmaps, species, speciesContext }
    },
    { timeoutMs: 30_000, timedOut: 'Workflow request timed out. Retry.' },
  ),
)

export interface ComparisonRequest {
  urls: { benchmark: string; rgb: string; shapes: string; provenance: string }
  sourceSha: string
  attempt: number
}

/** The model comparisons (`useComparisonData`): 45 s. */
export const comparisonReadAtom = readFamily('lidar:comparisons', (request: ComparisonRequest) =>
  timedRead(
    async (fetch, signal): Promise<ComparisonData> => {
      const { urls } = request
      const [benchmark, rgb, shapes, provenance] = await Promise.all(
        [urls.benchmark, urls.rgb, urls.shapes, urls.provenance].map(async (url) => {
          const response = await fetch(url, { signal })
          if (!response.ok) throw Error(`Comparison asset unavailable (${response.status})`)
          return response.json()
        }),
      )
      const next = { benchmark, rgb, shapes, provenance }
      validateComparisonData(next, request.sourceSha)
      return next
    },
    { timeoutMs: 45_000 },
  ),
)

export interface VriVolumeRequest {
  url: string
  source?: string
  attempt: number
}

/** The VRI volume snapshot (`useVriVolumeData`): 30 s. */
export const vriVolumeReadAtom = readFamily('lidar:vri-volume', (request: VriVolumeRequest) =>
  timedRead(
    async (fetch, signal): Promise<VriVolumeData> => {
      const response = await fetch(request.url, { signal })
      if (!response.ok) throw Error('VRI volume snapshot unavailable')
      return checkVriVolumeData((await response.json()) as VriVolumeData, request.source)
    },
    { timeoutMs: 30_000 },
  ),
)
