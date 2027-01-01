import type { StatPlace } from '../campusStatsTypes'
import type { Reached } from '../campusStatsView'

interface BuildingFlow {
  id: string
  from: string
  to: string
  value: number
  furthest: Reached & { nearest: StatPlace }
}

/** Each room has one closest match. These pairs compare the two ends, not the buildings a walk passes through. */
export function buildingFlows(rooms: readonly Reached[]) {
  const pairs = new Map<string, BuildingFlow>()
  let measured = 0
  let across = 0
  for (const row of rooms) {
    const from = row.room.building
    const { nearest } = row
    if (!from || !nearest?.building) continue
    measured++
    const to = nearest.building
    if (from === to) continue
    across++
    const id = `${from}/${to}`
    const pair = pairs.get(id)
    if (pair) {
      pair.value++
      if (row.metres > pair.furthest.metres) pair.furthest = { ...row, nearest }
    } else {
      pairs.set(id, { id, from, to, value: 1, furthest: { ...row, nearest } })
    }
  }
  const flows = [...pairs.values()].sort((a, b) => a.id.localeCompare(b.id))
  // Branches leaving one building follow the destination column to avoid crossing.
  // Use the same order for the diagram, its keyboard controls and the report.
  const destinations = [...new Set(flows.map(({ to }) => to))]
  flows.sort((a, b) => a.from.localeCompare(b.from) || destinations.indexOf(a.to) - destinations.indexOf(b.to))
  const largest = flows.reduce<BuildingFlow | undefined>(
    (best, row) => (!best || row.value > best.value ? row : best),
    undefined,
  )
  return { measured, across, flows, largest }
}
