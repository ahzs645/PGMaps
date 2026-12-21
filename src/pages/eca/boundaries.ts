import { horseflyMatch } from '@/lib/legal/horsefly'
import { joinShapes, type Shape } from '@/lib/geo/albersOverlay'
import { orders, type Order } from '@/lib/legal/watershedOrders'
import { overlap } from './model'

export type BoundaryFeature = GeoJSON.Feature<Shape, Record<string, string>>
export interface Match {
  geometry: Shape
  name: string
  ref?: string
  inside: number
}
const forestry = (f: BoundaryFeature) => f.properties.LEGISLATION_ACT_NAME?.trim() === 'FRPA'
const tagOf = (f: BoundaryFeature) => f.properties.FSW_TAG?.trim().toLowerCase()
const unitOf = (f: BoundaryFeature) => f.properties.UNIT_NUMBER?.trim()

export function matchBoundary(input: Shape, label: string, f: BoundaryFeature): Match[] {
  const fish = label === 'Fisheries sensitive'
  if (fish && !forestry(f)) return []
  const { geometry, properties: p } = f
  const inside = overlap(input, geometry)
  if (!(inside > 0)) return []
  const tag = fish ? tagOf(f) : undefined
  const unit = fish ? unitOf(f) : undefined
  const order = orders.find((o) => 'f-7-' + o.id === tag)
  // A missing unit on a partitioned watershed cannot establish the whole-watershed boundary.
  const horsefly = tag === 'f-5-001' ? horseflyMatch(unit, p.LOCAL_NAME) : undefined
  const ref =
    order && (order.count ? unit && /^[1-9]\d*$/.test(unit) && Number(unit) <= order.count : !unit)
      ? order.id + (unit ? '-' + unit : '')
      : horsefly?.ref
  const name = [
    label,
    horsefly?.name || p.GAZETTED_NAME || p.CW_NAME || p.GNIS_NAME || p.GNIS_NAME_1,
    tag,
    unit ? 'Unit ' + unit : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return [{ geometry, name, ref, inside }]
}

/** Reconstruct only from a complete response for that FSW, never the clipped search envelope. */
export function aggregateBoundaries(input: Shape, o: Order, features: BoundaryFeature[]): Match[] {
  const tag = 'f-7-' + o.id
  const parts = features.filter((f) => forestry(f) && tagOf(f) === tag)
  const units = Array.from({ length: o.count }, (_, i) => i + 1)
  const byUnit = new Map(parts.map((f) => [unitOf(f), f.geometry]))
  if (!o.count || parts.length !== o.count || units.some((n) => !byUnit.get(String(n))))
    throw Error('Incomplete unit coverage for ' + tag)
  const matches: Match[] = []
  function combine(numbers: number[], label: string, ref: string) {
    const geometry = joinShapes(numbers.map((n) => byUnit.get(String(n))!))
    const inside = overlap(input, geometry)
    if (inside > 0) matches.push({ geometry, inside, name: o.name + ' · ' + tag + ' · ' + label, ref })
  }
  if (o.whole) combine(units, 'Entire watershed', o.id)
  if (o.group) combine(o.group[0], 'Units ' + o.group[0].join(', ') + ' combined', o.id + '-group')
  return matches
}
