import { useMemo } from 'react'
import { lngLatToAlbers } from '@/lib/geo/bcAlbers'
import type { Plan, Shape } from '../block-planning/plan'
import { selection } from './selection'

const ringsOf = (g: Shape) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())

/** An outline in BC Albers metres, north up, with cut-outs and separate parts kept. */
const pathOf = (g: Shape) =>
  ringsOf(g)
    .map(
      (ring) =>
        'M' +
        ring
          .map(([lng, lat]) => {
            const [x, y] = lngLatToAlbers(lng, lat)
            return `${x.toFixed(0)},${(-y).toFixed(0)}`
          })
          .join('L') +
        'Z',
    )
    .join('')

/** The block among the plan's other blocks and the openings beside it. The planner has the real map. */
export function Sketch({ plan, blockId, scheduleId }: { plan: Plan; blockId: string; scheduleId: string }) {
  const { view, own, others, past } = useMemo(() => {
    const shapeOf = (id: string) => selection(plan, id, scheduleId)!.shape.geometry
    const points = ringsOf(shapeOf(blockId)).flatMap((ring) => ring.map(([lng, lat]) => lngLatToAlbers(lng, lat)))
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => -y)
    const side = Math.max(1, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    const [x, y] = [(Math.max(...xs) + Math.min(...xs)) / 2, (Math.max(...ys) + Math.min(...ys)) / 2]
    const [w, h] = [side * 3.2, side * 1.6]
    return {
      view: [x - w / 2, y - h / 2, w, h].map(Math.round).join(' '),
      own: pathOf(shapeOf(blockId)),
      others: plan.blocks.filter((b) => b.id !== blockId).map((b) => pathOf(shapeOf(b.id))),
      past: plan.baseline.map((d) => pathOf(d.geometry)),
    }
  }, [plan, blockId, scheduleId])
  const line = { vectorEffect: 'non-scaling-stroke', fillRule: 'evenodd' } as const
  return (
    <figure>
      <svg
        viewBox={view}
        className="aspect-[2/1] w-full rounded-md border bg-muted/40"
        role="img"
        aria-label="The block and what is beside it"
      >
        {past.map((d, i) => (
          <path key={i} d={d} {...line} className="fill-muted-foreground/25" />
        ))}
        {others.map((d, i) => (
          <path key={i} d={d} {...line} className="fill-transparent stroke-primary" strokeWidth="1.25" />
        ))}
        <path d={own} {...line} className="fill-primary/30 stroke-primary" strokeWidth="2" />
      </svg>
      <figcaption className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Key className="border-2 border-primary bg-primary/30">This block</Key>
        {others.length > 0 && <Key className="border border-primary">Other blocks</Key>}
        {past.length > 0 && <Key className="bg-muted-foreground/25">Past openings</Key>}
      </figcaption>
    </figure>
  )
}
const Key = ({ className, children }: { className: string; children: string }) => (
  <span className="flex items-center gap-1.5">
    <span className={'size-3 rounded-sm ' + className} aria-hidden="true" />
    {children}
  </span>
)
