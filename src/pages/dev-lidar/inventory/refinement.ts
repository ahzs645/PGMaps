import type { InventoryData, InventoryTree, TreeAttributes } from './types'

interface Proposals {
  run_id: string
  source_sha256: string
  revision: string
  grids: Record<string, string>
  features: InventoryTree[]
}

export const parentMethod = 'faib-watershed'
export const childMethods: InventoryData['methods'] = [
  {
    id: 'pg-conservative',
    name: 'PGMaps · conservative splits',
    parameters: { min_area_m2: 35, separation_m: 3.5, local_drop_m: 0.4 },
  },
  {
    id: 'pg-balanced',
    name: 'PGMaps · balanced splits',
    parameters: { min_area_m2: 35, separation_m: 3, local_drop_m: 0 },
  },
]
export const isRefined = (method: string) => childMethods.some((m) => m.id === method)
export function withRefinement(data: InventoryData, extra: Proposals): InventoryData {
  const base = data.experimental
  if (
    !base ||
    base.revision !== extra.grids.parent_revision ||
    data.run_id !== extra.run_id ||
    data.source_sha256 !== extra.source_sha256 ||
    !extra.revision
  )
    throw Error('Mismatched refinement sources')
  const parents = new Map(
    data.crowns.features
      .filter((t) => t.properties.method === parentMethod)
      .map((t) => [t.properties.local_id, t.properties]),
  )
  const retained = new Set<string>()
  const sheetByParent = new Map<string, number>()
  for (const { properties: p } of extra.features) {
    if (
      !base.cores.includes(p.chunk) ||
      !isRefined(p.method) ||
      p.local_id !== [p.method, p.chunk, p.label].join(':') ||
      p.id !== [data.run_id, extra.revision, p.local_id].join(':') ||
      !Number.isInteger(p.sheet_id) ||
      !Number.isInteger(p.parent_sheet_id)
    )
      throw Error('Invalid proposed crown')
    if (p.parent_label != null) {
      const original = parents.get([parentMethod, p.chunk, p.parent_label].join(':'))
      if (!original) throw Error('Missing source crown')
      const sheet = sheetByParent.get(original.id)
      if (sheet !== undefined && sheet !== p.parent_sheet_id) throw Error('Inconsistent source sheet identity')
      sheetByParent.set(original.id, p.parent_sheet_id!)
      if (p.parent_sheet_id === p.sheet_id) {
        if (
          p.label !== p.parent_label ||
          Math.abs(p.lon - original.lon) > 1e-7 ||
          Math.abs(p.lat - original.lat) > 1e-7
        )
          throw Error('Original apex moved')
        retained.add(p.local_id)
      }
    }
  }
  if (retained.size !== parents.size * childMethods.length) throw Error('Incomplete proposed crowns')
  return {
    ...data,
    experimental: { ...base, refinement: { revision: extra.revision, grids: extra.grids } },
    methods: [...data.methods, ...childMethods.map((m) => ({ ...m, revision: extra.revision }))],
    crowns: { ...data.crowns, features: [...data.crowns.features, ...extra.features] },
  }
}

export function splitFamily(data: InventoryData, current: TreeAttributes) {
  const label = current.method === parentMethod ? current.label : current.parent_label
  if (label == null || !data.experimental?.refinement) return []
  const group = data.crowns.features
    .map((t) => t.properties)
    .filter(
      (p) => p.chunk === current.chunk && (p.method === parentMethod ? p.label === label : p.parent_label === label),
    )
  const original = group.find((p) => p.method === parentMethod)
  // A new top outside the core can remove part of a footprint without
  // adding a selectable tree here.
  return group.some((p) => p.sheet_id !== p.parent_sheet_id || p.crown_area_m2 !== original?.crown_area_m2) ? group : []
}

export function missingSplitReturns(group: TreeAttributes[]) {
  const total = group.find((p) => p.method === parentMethod)?.structure?.returns
  if (total == null || group.some((p) => !p.structure)) return []
  return childMethods.flatMap(({ id }) => {
    const parts = group.filter((p) => p.method === id)
    const missing = total - parts.reduce((sum, p) => sum + p.structure!.returns, 0)
    return parts.length && missing > 0 ? [{ id, missing }] : []
  })
}
