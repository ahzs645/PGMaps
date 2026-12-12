import type { InventoryData, CloudMetrics } from './types'

interface TreeChecks {
  run_id: string
  source_sha256: string
  revision: string
  flags: Record<string, string>
  records: Record<string, CloudMetrics>
}

export function withStructure(data: InventoryData, checks: TreeChecks): InventoryData {
  if (
    data.run_id !== checks.run_id ||
    data.source_sha256 !== checks.source_sha256 ||
    (data.experimental && checks.revision !== data.experimental.revision)
  )
    throw Error('Mismatched tree assessment source')
  const features = data.crowns.features.map((tree) => {
    const p = tree.properties
    const m = checks.records[p.id]
    const flags = m?.flags.split('|').filter(Boolean)
    if (
      !m ||
      !['Supported', 'Review', 'Insufficient'].includes(m.status) ||
      !Number.isInteger(m.returns) ||
      !Number.isInteger(m.canopy_n) ||
      m.canopy_n < 0 ||
      m.canopy_n > m.returns ||
      (p.point_count ?? m.canopy_n) !== m.returns ||
      flags.some((f) => !checks.flags[f]) ||
      (flags.includes('sparse') ? 'Insufficient' : flags.length ? 'Review' : 'Supported') !== m.status
    )
      throw Error('Invalid point-cloud assessment')
    const structure = {
      ...m,
      reasons: flags.map((f) => checks.flags[f]),
      disagreement: Math.max(m.sat_groups ?? 0, m.forainet_groups ?? 0) >= 2,
    }
    return { ...tree, properties: { ...p, structure } }
  })
  return { ...data, crowns: { ...data.crowns, features } }
}
