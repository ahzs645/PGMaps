import { isRefined } from './refinement'
import type { InventoryData, InventoryTree } from './types'

interface Extension {
  run_id: string
  source_sha256: string
  revision: string
  grids: Record<string, string>
  features: InventoryTree[]
}

const methods: InventoryData['methods'] = [
  { id: 'pg-mean', name: 'PGMaps · smoothed peaks', parameters: { smooth_m: 3, window_m: 3, buffer_m: 16 } },
  { id: 'pg-raw', name: 'PGMaps · raw peaks', parameters: { smooth_m: 1, window_m: 3, buffer_m: 16 } },
  { id: 'pg-wide', name: 'PGMaps · wide peaks', parameters: { smooth_m: 3, window_m: 5, buffer_m: 16 } },
  { id: 'faib-watershed', name: 'FAIB-style peaks + PGMaps watershed', parameters: { epsg: 3153, peak_min_m: 4 } },
]
export function withExperimental(data: InventoryData, extra: Extension): InventoryData {
  if (data.run_id !== extra.run_id || data.source_sha256 !== extra.source_sha256)
    throw Error('Mismatched experimental crown sources')
  const cores = new Set(data.support.features.map((f) => f.properties?.id))
  for (const { properties: p } of extra.features) {
    if (
      !cores.has(p.chunk) ||
      !methods.some((m) => m.id === p.method) ||
      p.id !== data.run_id + ':' + extra.revision + ':' + p.local_id
    )
      throw Error('Invalid experimental crown identity')
  }
  return {
    ...data,
    experimental: {
      revision: extra.revision,
      grids: extra.grids,
      cores: [...new Set(extra.features.map((f) => f.properties.chunk))],
    },
    methods: [...data.methods, ...methods.map((m) => ({ ...m, revision: extra.revision }))],
    crowns: { ...data.crowns, features: [...data.crowns.features, ...extra.features] },
  }
}

export function supportedInventory(data: InventoryData, method: string): InventoryData {
  const extension = data.experimental
  if (!extension || (!isRefined(method) && !methods.some((m) => m.id === method))) return data
  return {
    ...data,
    scope:
      'Experimental 2D crown candidates ≥5 m on ' +
      extension.cores.length +
      ' forest cores. Preliminary canopy peaks only.',
    support: {
      ...data.support,
      features: data.support.features.filter((f) => extension.cores.includes(String(f.properties?.id))),
    },
  }
}
