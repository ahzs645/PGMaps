import { useMemo } from 'react'
import type { Plan } from '../block-planning/plan'
import { pathOf, viewOf } from './outline'
import type { PublishedBlock } from './auto/facts'
import { selection } from './selection'

/** The block among the plan's other blocks and the openings beside it. The planner has the real map. */
export function Sketch({
  plan,
  blockId,
  scheduleId,
  published = [],
}: {
  plan: Plan
  blockId: string
  scheduleId: string
  /** Blocks others have published or hold a permit for, on this one or near it. */
  published?: readonly PublishedBlock[]
}) {
  const { view, own, others, past } = useMemo(() => {
    const shapeOf = (id: string) => selection(plan, id, scheduleId)!.shape.geometry
    return {
      view: viewOf(shapeOf(blockId), 1.6),
      own: pathOf(shapeOf(blockId)),
      others: plan.blocks.filter((b) => b.id !== blockId).map((b) => pathOf(shapeOf(b.id))),
      past: plan.baseline.map((d) => pathOf(d.geometry)),
    }
  }, [plan, blockId, scheduleId])
  const theirs = useMemo(() => published.map((b) => pathOf(b.outline)), [published])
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
        {theirs.map((d, i) => (
          <path
            key={i}
            d={d}
            {...line}
            className="fill-warning/25 stroke-warning"
            strokeWidth="1.25"
            strokeDasharray="5 3"
          />
        ))}
      </svg>
      <figcaption className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Key className="border-2 border-primary bg-primary/30">This block</Key>
        {others.length > 0 && <Key className="border border-primary">Other blocks</Key>}
        {theirs.length > 0 && (
          <Key className="border border-dashed border-warning bg-warning/25">Other companies’ blocks</Key>
        )}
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
