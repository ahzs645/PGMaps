import type { Place } from '@/lib/mapApps/places'

/** More wedges than this cannot be told apart on a ring; the rest share the last, grey one. */
export const MAX_RING_COLOURS = 8
const rest = '#87939f'

/** Number each point by its colour on the map, the commonest first, for the cluster that covers it.
 * Returns the wedge colours, so a cluster of one colour takes that colour and a mixed one a ring. */
export function categoryRings(
  features: readonly GeoJSON.Feature[],
  rows: readonly Place[],
  keys?: readonly { color: string }[],
) {
  const colourOf = (f: GeoJSON.Feature) => {
    const row = f.properties?.row
    return keys?.[row]?.color ?? rows[row]?.color
  }
  const counts = new Map<string, number>()
  const points = features.filter((f) => f.geometry.type === 'Point')
  for (const f of points) {
    const colour = colourOf(f)
    // The ring is a picture of plain colours; anything else belongs to the grey wedge.
    if (colour && /^#[0-9a-f]{6}$/i.test(colour)) counts.set(colour, (counts.get(colour) ?? 0) + 1)
  }
  const order = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([colour]) => colour)
  const palette = order.length > MAX_RING_COLOURS ? [...order.slice(0, MAX_RING_COLOURS - 1), rest] : order
  const index = new Map(palette.map((colour, i) => [colour, i]))
  for (const f of points) {
    if (f.properties) f.properties.category = index.get(colourOf(f) ?? '') ?? palette.length - 1
  }
  return palette
}
