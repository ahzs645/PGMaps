import { usePlanWorkspace } from '@/components/forestry/PlanWorkspace'
import { Droplets, Eye, Flame, Layers, Route, Scissors, TreePine, Trees } from 'lucide-react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { InfoTip } from '@/components/ui/info-tip'
import { brief, partsOf } from './brief'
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
      <p className="mt-1 flex items-center text-sm text-muted-foreground">
        {list.filter((id) => saved.some((n) => n.tool === id)).length} of {list.length} done. Open one to check it
        yourself.
        <InfoTip label="About these checks of the block">
          {workspace ? 'Your block opens with the tool.' : 'The tool gets a copy of this boundary after you confirm.'} A
          result you keep there takes the place of the one worked out for you.
        </InfoTip>
      </p>
      <ul className="mt-2 divide-y">
        {list.map((id) => {
          const Icon = icons[id]
          const name = id === 'impact' ? 'Block impact' : checks[id][0]
          const result = saved.find((n) => n.tool === id)
          return (
            <li key={id} className="flex items-center gap-1" data-check={id}>
              <button
                type="button"
                aria-label={name}
                onClick={() => open(id)}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-md py-1.5 pl-1 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:pl-2"
              >
                <Icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                <span className="shrink-0 font-semibold">{name}</span>
                <span
                  className={
                    'ml-auto min-w-0 text-right tabular-nums ' + (result ? '' : 'text-xs text-muted-foreground')
                  }
                >
                  {result ? brief(result).line : 'Not done'}
                </span>
              </button>
              {result && !result.auto && (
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
              <InfoTip label={'About ' + name.toLowerCase()}>
                <span className="block font-medium">{purpose(id)}</span>
                {result &&
                  partsOf(result.summary).map((part, i) => (
                    <span key={i} className="mt-1 block first-letter:uppercase">
                      {part}
                    </span>
                  ))}
                {result && (
                  <span className="mt-1.5 block text-muted-foreground">
                    {result.auto ? 'Worked out for you' : 'Saved in project'} · {result.date}
                  </span>
                )}
              </InfoTip>
            </li>
          )
        })}
      </ul>
    </>
  )
}
