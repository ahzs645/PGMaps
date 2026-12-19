import type { InventoryData, CloudMetrics, TreeAttributes } from './types'

interface TreeChecks {
  run_id: string
  source_sha256: string
  revision: string
  flags: Record<string, string>
  records: Record<string, CloudMetrics>
}

/** Keep split links local to a single segmentation of one core. */
function validateGrouping(p: TreeAttributes, records: TreeChecks['records'], ids: Map<string, string>) {
  const { grouping: g, returns } = records[p.id]
  if (g == null) return
  if (
    !Number.isSafeInteger(g.peaks) ||
    g.peaks < 0 ||
    g.peaks * 18 > returns ||
    (g.peaks > 1 ? g.span_m == null || !Number.isFinite(g.span_m) || g.span_m < 3 : g.span_m !== null) ||
    !Array.isArray(g.peers) ||
    new Set(g.peers.map((peer) => peer.label)).size !== g.peers.length
  )
    throw Error('Invalid crown grouping')
  for (const { label, own, other, total } of g.peers) {
    const id = ids.get(`${p.method}:${p.chunk}:${label}`)
    const peer = id ? records[id] : undefined
    if (
      label === p.label ||
      label < 0 ||
      ![label, own, other, total].every(Number.isSafeInteger) ||
      total < 30 ||
      own + other > total ||
      own > returns ||
      !peer ||
      other > peer.returns ||
      Math.min(own, other) < 10 ||
      Math.min(own, other) * 100 < 16 * total ||
      !peer.grouping?.peers.some(
        (link) => link.label === p.label && link.own === other && link.other === own && link.total === total,
      )
    )
      throw Error('Invalid split partner')
  }
}

export function withStructure(data: InventoryData, checks: TreeChecks): InventoryData {
  if (
    data.run_id !== checks.run_id ||
    data.source_sha256 !== checks.source_sha256 ||
    (data.experimental && checks.revision !== data.experimental.revision)
  )
    throw Error('Mismatched tree assessment source')
  const ids = new Map(data.crowns.features.map(({ properties: p }) => [p.local_id, p.id]))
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
    validateGrouping(p, checks.records, ids)
    const structure = {
      ...m,
      reasons: flags.map((f) => checks.flags[f]),
      disagreement: Math.max(m.sat_groups ?? 0, m.forainet_groups ?? 0) >= 2,
    }
    return { ...tree, properties: { ...p, structure } }
  })
  return { ...data, crowns: { ...data.crowns, features } }
}
