import type { Inventory } from './inventory'

// The seven-cell FHOPS sample and the full property have different block IDs.
// Their original 2024 canopy peaks share exact BC Albers metre-cell centres.
export function quesnelCrownUrl(x: number, y: number) {
  return `/dev/lidar/forsite/?example=search&site=quesnel&crown=${x},${y}`
}

export function quesnelCrownKey(cells: Inventory['cells'], centre: string) {
  for (const cell of cells) {
    const tree = cell.trees.find(({ xy }) => xy.join(',') === centre)
    if (tree) return tree.key
  }
}

const replayCells = new Set(['H023', 'H024', 'H037', 'H038', 'H039', 'H053', 'H054'])

// Only the original seven cells in the bundled search lesson have replays.
export function quesnelReplayCentre(cells: Inventory['cells'], key: string) {
  if (!key) return
  for (const cell of cells) {
    if (!replayCells.has(cell.id)) continue
    const tree = cell.trees.find((t) => t.key === key)
    if (tree) return tree.xy.join(',')
  }
}

export function quesnelReplayUrl(centre?: string) {
  return '/dev/forestry/fresh?site=quesnel&view=trees' + (centre ? '&crown=' + centre : '')
}
