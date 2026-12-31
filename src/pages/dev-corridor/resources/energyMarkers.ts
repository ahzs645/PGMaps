import { fmt, type Annual, type Site } from './model'

export type EnergyMarker = Site & { pick?: Site }
export const mixedCallTint = '#b3b6fa'

/** Several awards can share one community. Keep their exact common anchor
 * and cycle through the records on repeat clicks. Totals always use records. */
export function energyMarkers(rows: Site[], selected?: Site): EnergyMarker[] {
  const byPlace = new Map<string, Site[]>()
  for (const row of rows) {
    const at = row.at.join(',')
    const members = byPlace.get(at)
    if (members) members.push(row)
    else byPlace.set(at, [row])
  }
  const marks: EnergyMarker[] = []
  for (const members of byPlace.values()) {
    const first = members[0]
    if (members.length === 1) {
      marks.push(first)
      // A single agreement covers two named stations at East Toba and Montrose.
      for (const plant of first.river?.plants.slice(1) ?? []) {
        marks.push({
          ...first,
          id: first.id + '-' + plant.name,
          at: plant.at,
          name: plant.name,
          reading: 'Part of ' + first.name,
          pick: first,
        })
      }
      continue
    }
    const index = members.findIndex((r) => r.id === selected?.id)
    const active = members[index] ?? first
    const total = members.reduce((sum, r) => sum + Number(r.value), 0)
    const town = first.award?.town ?? first.river?.town
    const groups = new Set(members.map((m) => m.group))
    marks.push({
      ...active,
      name: town + ' · ' + members.length,
      group: members.length + ' projects near ' + town,
      reading: fmt(total) + ' MW combined · click to cycle',
      tint: groups.size === 1 ? first.tint : mixedCallTint,
      radius: Math.max(...members.map((m) => m.radius)) + 1,
      pick: members[(index + 1) % members.length],
    })
  }
  return marks
}

/** The legend always describes a whole call, including projects awarded after
 * the playhead. Count awards before grouping them by community. */
export function powerCalls(rows: Site[]) {
  const calls = new Map<number, { name: string; tint: string; count: number; mw: number; solar: number }>()
  for (const { award, group, tint } of rows) {
    if (!award) continue
    const item = calls.get(award.call) ?? { name: group, tint, count: 0, mw: 0, solar: 0 }
    item.count++
    item.mw += award.mw
    if (award.kind === 'Solar') item.solar += award.mw
    calls.set(award.call, item)
  }
  return [...calls].sort(([a], [b]) => a - b).map(([, entry]) => entry)
}

/** Use the chart's selected year and cases. The denominator is the visible
 * award register, never the sum of co-located marker capacities. */
export function projectedAwards(rows: Site[], period?: Annual) {
  if (!rows.length || period?.primary == null || period.secondary === null) return null
  const { primary, secondary, year } = period
  const awarded = rows.reduce((sum, row) => sum + (row.award?.mw ?? 0), 0)
  const possible = primary === secondary ? fmt(primary) : fmt(secondary) + '–' + fmt(primary)
  return {
    year,
    possible,
    awarded,
    mixed: energyMarkers(rows).some((mark) => mark.tint === mixedCallTint),
  }
}
