import { useMemo } from 'react'
import type { Plan } from '../block-planning/plan'
import { lineOf, pathOf, viewOf } from './outline'
import type { BlockFacts } from './auto/facts'
import { selection } from './selection'

/** The block among the plan's other blocks and the openings beside it. The planner has the real map. */
export function Sketch({
  plan,
  blockId,
  scheduleId,
  facts,
}: {
  plan: Plan
  blockId: string
  scheduleId: string
  /** What was read for the block: water, slope, stands, and blocks others have published near it. */
  facts?: BlockFacts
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
  const theirs = useMemo(() => facts?.published?.map((b) => pathOf(b.outline)) ?? [], [facts])
  const wet = useMemo(() => {
    const { water, relief, stands } = facts ?? {}
    return {
      leafy: stands?.leafy && pathOf(stands.leafy),
      steep: relief?.steep && pathOf(relief.steep),
      gullies: relief?.gullies && pathOf(relief.gullies),
      streams: water?.lines.map(lineOf).join('') ?? '',
      ponds: water?.ponds && pathOf(water.ponds),
      reserve: water?.reserve && pathOf(water.reserve),
    }
  }, [facts])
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
        {wet.leafy && <path d={wet.leafy} {...line} className="fill-success/40" />}
        {wet.steep && <path d={wet.steep} {...line} className="fill-danger/30" />}
        {wet.gullies && <path d={wet.gullies} {...line} className="fill-danger/60" />}
        {wet.reserve && <path d={wet.reserve} {...line} className="fill-info/30" />}
        {wet.ponds && <path d={wet.ponds} {...line} className="fill-info/60" />}
        {wet.streams && <path d={wet.streams} {...line} className="fill-none stroke-info" strokeWidth="1.5" />}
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
        {(wet.streams || wet.ponds) && <Key className="border-2 border-info bg-info/60">Water</Key>}
        {wet.gullies && <Key className="bg-danger/60">Gully</Key>}
        {wet.steep && <Key className="bg-danger/30">Steep</Key>}
        {wet.leafy && <Key className="bg-success/40">Aspen and birch</Key>}
        {wet.reserve && <Key className="bg-info/30">Likely reserve</Key>}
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
