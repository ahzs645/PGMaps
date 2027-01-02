import { verifiedBytes } from './surveyFile'
import { loadCore } from '../inventory/corePoints'
import { loadReturnFields } from '../inventory/returnFields'
import type { InventoryData } from '../inventory/types'
import { isRevelstoke } from './overview/related/surveys'
import { inventoryCloud, nazkoCloud, revelstokeCloud, NAZKO, type Cloud } from './cloud'

// Import the three named fields from the same snapshot. This keeps the large
// crown collection out of the worker and out of TypeScript's inferred types.
const inventory = {
  run_id: Object.values(
    import.meta.glob<string>('../inventory/inventory.generated.json', { eager: true, import: 'run_id' }),
  )[0],
  source_sha256: Object.values(
    import.meta.glob<string>('../inventory/inventory.generated.json', { eager: true, import: 'source_sha256' }),
  )[0],
  support: Object.values(
    import.meta.glob<InventoryData['support']>('../inventory/inventory.generated.json', {
      eager: true,
      import: 'support',
    }),
  )[0],
}

export interface PlotRequest {
  id: string
  asset: string
  /** Legacy BC point cores wrap gzipped rows in a JSON envelope. */
  legacy?: boolean
  /** What the scanner recorded for the core's returns. */
  fields?: string
  detail?: { tile: number; blob: Blob }
}
export type PlotResponse = { cloud: Cloud } | { error: string }

async function read({ id, asset, legacy, fields, detail }: PlotRequest): Promise<Cloud> {
  if (id === NAZKO || isRevelstoke(id)) {
    const response = await fetch(asset, { signal: AbortSignal.timeout(45000) })
    if (!response.ok || !response.body) throw Error('Plot preview unavailable (' + response.status + ')')
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'))
    const overview = await new Response(stream).json()
    if (isRevelstoke(id)) return revelstokeCloud(overview, id)
    if (!detail) return nazkoCloud(overview)
    const bytes = await verifiedBytes(detail.blob, detail.tile + 1)
    const data = JSON.parse(new TextDecoder().decode(bytes))
    if (data.schema !== 'nazko-tile-v2' || data.tile !== detail.tile) throw Error('Incorrect tile identity')
    return nazkoCloud({ ...data, schema: 'nazko-preview-v2', tiles: overview.tiles }, detail.tile)
  }
  const core = await loadCore(asset, legacy)
  return inventoryCloud(core, inventory, id, fields ? await loadReturnFields(fields, core) : undefined)
}

// The app owns the URL allowlist. No URL, credentials or file paths ever come from shared scene state.
self.onmessage = async ({ data }: MessageEvent<PlotRequest>) => {
  try {
    const cloud = await read(data)
    const buffers: ArrayBuffer[] = []
    for (const obj of [cloud, ...cloud.models, cloud.voxels ?? {}]) {
      for (const field of Object.values(obj))
        if (ArrayBuffer.isView(field) && field.buffer instanceof ArrayBuffer) buffers.push(field.buffer)
    }
    self.postMessage({ cloud } satisfies PlotResponse, { transfer: buffers })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'Failed to load plot' } satisfies PlotResponse)
  }
}
