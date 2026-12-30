import { idFor, type Annual, type Mode, type River, type Site } from './model'

// Each regional stop points at one actual archived facility. The number
// in its card is the facility capacity, never a total for the region.
export const regions = new Map([
  ['g-m-shrum', 'Peace River'],
  ['mica', 'Columbia River'],
  ['kootenay-canal', 'West Kootenay'],
  ['bridge-river-2', 'Bridge River'],
  ['kemano', 'Kemano'],
  ['meikle-wind', 'Northeast wind'],
  ['burrard', 'Lower Mainland'],
])

export function regionalStops(rows: Site[]) {
  const featured = Array.from(regions.keys()).flatMap((id) => rows.find((row) => row.id === id) ?? [])
  return featured.length ? featured : rows.slice(0, 6)
}

export type Related = { mode: Mode; id: string; label: string }

/** Relate only the exact station points already joined to the contract.
 * A community proxy and a similarly named station are not evidence. */
export function related(mode: Mode, row: Site, agreements: River[] | null): Related[] {
  if (row.structure)
    return [
      {
        mode: row.structure,
        id: row.id,
        label: row.structure === 'turbines' ? 'Open in Wind · 2025' : 'Open in Dams · 2026',
      },
    ]
  if (mode === 'mines' && row.mine?.rock) return [{ mode: 'geology', id: row.id, label: 'View bedrock at this mine' }]
  if (mode === 'geology') return [{ mode: 'mines', id: row.id, label: 'View mine and products' }]
  if (mode === 'run-of-river' && row.river) {
    return row.river.plants.map((plant) => ({
      mode: 'stations',
      id: idFor(plant.name),
      label: '2017 plant · ' + plant.name,
    }))
  }
  if (mode === 'stations' && agreements) {
    return agreements
      .filter((a) => a.plants.some((p) => p.name === row.name && p.at[0] === row.at[0] && p.at[1] === row.at[1]))
      .map((a) => ({ mode: 'run-of-river', id: idFor(a.name), label: '2026 agreement · ' + a.name }))
  }
  return []
}

export const peakGross = (series: Annual[]) =>
  series.reduce<Annual | null>(
    (peak, r) => (r.primary !== null && (peak?.primary == null || r.primary > peak.primary) ? r : peak),
    null,
  )
