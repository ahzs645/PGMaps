import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import { ArrowRight, Droplets, Eye, Flame, Layers, Route, Scissors, TreePine, Trees } from 'lucide-react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { checkIds, checks, roadFor, type Check, type Note, type PickedBlock } from './selection'

const icons = {
  'road-design': Route,
  'standards-unit-builder': Scissors,
  'timber-volume': Trees,
  'thlb-impact': TreePine,
  eca: Droplets,
  'fuel-types': Flame,
  'visual-quality': Eye,
  impact: Layers,
}
const list = ['impact', ...checkIds] as const

/** The checks for one block and schedule, each opening its tool with this boundary. */
export function Checks({
  saved,
  pick,
  open,
  remove,
}: {
  /** Results that still describe this block: saved from a tool, or worked out from what was read. */
  saved: Note[]
  pick: PickedBlock
  open: (tool: Check | 'impact') => void
  remove: (note: Note) => void
}) {
  const route = roadFor(saved, pick)
  const purpose = (id: (typeof list)[number]) => {
    if (id === 'impact') return 'See which neighbouring openings join the patch.'
    if (id === 'visual-quality' && route) return 'Check visibility along ' + route.name + ' from ' + route.project + '.'
    if (id === 'standards-unit-builder')
      return route ? 'Take the ground under ' + route.name + ' out of the block.' : checks[id][1]
    return checks[id][1]
  }
  const workspace = usePlanWorkspace()
  return (
    <>
      <p className="mt-1 text-sm text-muted-foreground">
        {list.filter((id) => saved.some((n) => n.tool === id)).length} of {list.length} done. Open a tool to check a
        result yourself or refine it.{' '}
        {workspace ? 'Your block opens with it.' : 'It gets a copy of this boundary after you confirm.'}
      </p>
      <div className="mt-2 divide-y">
        {list.map((id) => {
          const Icon = icons[id]
          const name = id === 'impact' ? 'Block impact' : checks[id][0]
          const result = saved.find((n) => n.tool === id)
          return (
            <div key={id}>
              <button
                type="button"
                aria-label={name}
                onClick={() => open(id)}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="flex-1 text-sm font-semibold">
                  {name}
                  <span className="block text-xs font-normal text-muted-foreground">{purpose(id)}</span>
                </span>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </button>
              {result && (
                <div className="mb-2 rounded-md bg-muted/60 p-3 text-sm">
                  <p>{result.summary}</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                    <span>
                      {result.auto ? 'Worked out for you' : 'Saved in project'} · {result.date}
                    </span>
                    {!result.auto && (
                      <ConfirmRemoveButton
                        label={'Remove ' + name + ' result'}
                        question={'Remove this ' + name + ' result?'}
                        detail={
                          result.road
                            ? 'The road and any check that used it will also be removed from this block. The engineering project stays in Road design.'
                            : undefined
                        }
                        onConfirm={() => remove(result)}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
