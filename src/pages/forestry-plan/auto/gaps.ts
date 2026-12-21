/** Distances between blocks, in metres in BC Albers. DOM- and network-free. */
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import { toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import type { Plan } from '../../block-planning/plan'
import { selection } from '../selection'
import { BESIDE_METRES } from './facts'

/** The shortest gap between two shapes. Zero when they touch or overlap. */
export const gapMetres = (a: Shape, b: Shape): number => DistanceOp.distance(toAlbers(a), toAlbers(b))

const pair = (a: string, b: string) => (a < b ? a + '\n' + b : b + '\n' + a)

/** The gap between each pair of blocks as one schedule draws them. Pairs too far apart to matter read as infinite. */
export function planGaps(plan: Plan, scheduleId: string) {
  const shapes = plan.blocks.map((b) => {
    const geometry = toAlbers(selection(plan, b.id, scheduleId)!.shape.geometry)
    return { id: b.id, geometry, box: geometry.getEnvelopeInternal() }
  })
  const near = new Map<string, number>()
  shapes.forEach((a, i) => {
    for (const b of shapes.slice(i + 1))
      if (a.box.distance(b.box) <= BESIDE_METRES)
        near.set(pair(a.id, b.id), DistanceOp.distance(a.geometry, b.geometry))
  })
  return (a: string, b: string) => near.get(pair(a, b)) ?? Infinity
}
