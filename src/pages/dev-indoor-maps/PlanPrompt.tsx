import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { belowToolbar } from './mobileToolbar'
import { planKinds } from './planLayers'
import { canFinish, type PlanActions } from './usePlanActions'
import type { XY } from './walking'

/** What the next tap on the map does, over the map, with a cross for those who move the map instead. */
export function PlanPrompt({
  actions: { tool, put, addPoint, takeBack, finish, cancel },
  middle,
  onDone,
}: {
  actions: PlanActions
  /** The place in the middle of the map. */
  middle: () => XY
  onDone: () => void
}) {
  const { tap, draw } = tool
  const seed = draw?.seed ?? (tap && tap !== 'move' ? tap.add : undefined)
  const count = draw?.points.length ?? 0
  const say = draw
    ? canFinish(tool)
      ? 'Tap the next corner, or finish.'
      : count
        ? 'Tap the next corner.'
        : draw.shape === 'line'
          ? 'Tap where it starts.'
          : 'Tap its first corner.'
    : 'Tap where it goes.'
  return (
    <>
      <Plus
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 size-6 -translate-x-1/2 -translate-y-1/2 text-foreground drop-shadow-[0_0_2px_var(--background)]"
      />
      <div
        role="status"
        data-map-chrome
        data-testid="plan-prompt"
        style={belowToolbar}
        className="absolute left-14 right-3 top-3 z-40 mx-auto flex max-w-lg sm:left-32 sm:right-16 flex-wrap items-center gap-2 rounded-lg border bg-background p-3 text-sm shadow-lg"
      >
        <p className="min-w-0 flex-1 basis-full">{(seed ? planKinds[seed.kind].label + ' · ' : '') + say}</p>
        <Button
          size="sm"
          variant="outline"
          title="Use the middle of the map, where the cross is"
          onClick={() => {
            if (draw) return addPoint(middle())
            put(middle())
            onDone()
          }}
        >
          Use the middle
        </Button>
        {draw && canFinish(tool) && (
          <Button
            size="sm"
            onClick={() => {
              finish()
              onDone()
            }}
          >
            Finish
          </Button>
        )}
        {count > 0 && (
          <Button size="sm" variant="ghost" onClick={takeBack}>
            Take back
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            cancel()
            onDone()
          }}
        >
          Cancel
        </Button>
      </div>
    </>
  )
}
