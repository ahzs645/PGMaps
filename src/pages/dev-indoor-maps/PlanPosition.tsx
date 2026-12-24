import type { ReactNode } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { formatNumber } from '@/lib/format'
import { NUDGE, nudgeBy, type ArrowKey } from './editor/editorKeys'
import { nudgePlan } from './editor/planPart'
import { reshape } from './planDraft'
import { shapeOf, type PlanFeature } from './planLayers'
import {
  addCorner,
  canRemoveCorner,
  cornerAt,
  lengthOf,
  moveCorner,
  partsOf,
  removeCorner,
  sidesOf,
  type Corner,
  type Shape,
} from './planOutline'
import { editorMapAtom } from './state/editorView'
import type { PlanActions } from './usePlanActions'
import type { XY } from './walking'

const pad: { label: string; icon: typeof ArrowUp; key: ArrowKey }[] = [
  { label: 'Move up', icon: ArrowUp, key: 'ArrowUp' },
  { label: 'Move left', icon: ArrowLeft, key: 'ArrowLeft' },
  { label: 'Move right', icon: ArrowRight, key: 'ArrowRight' },
  { label: 'Move down', icon: ArrowDown, key: 'ArrowDown' },
]

/** Where a feature is: its corners one by one, for those who do not drag them on the map. */
export function PlanPosition({
  actions: { act, tool, choose },
  feature,
  tap,
}: {
  actions: PlanActions
  feature: PlanFeature
  /** The button that takes a point to the next tap on the map. */
  tap: ReactNode
}) {
  const map = useAtomValue(editorMapAtom)
  const { id, shape } = feature
  const { corner } = tool
  const corners = partsOf(shape).flatMap((points, part) => points.map((_, at): Corner => ({ part, at })))
  const index = corner ? corners.findIndex((c) => c.part === corner.part && c.at === corner.at) : -1
  const place = 'point' in shape ? shape.point : corner && cornerAt(shape, corner)
  const change = (edit: (shape: Shape) => Shape, next = corner) => {
    act({ edit: (plan) => reshape(plan, id, edit) })
    choose({ id, corner: next })
  }
  const go = (by: number) => {
    const next = corners[index < 0 ? (by > 0 ? 0 : corners.length - 1) : (index + by + corners.length) % corners.length]
    choose(
      { id, corner: next },
      [cornerAt(shape, next)!].flatMap(([x, y]): XY[] => [
        [x - 6e-4, y - 4e-4],
        [x + 6e-4, y + 4e-4],
      ]),
    )
  }
  /** Halfway to the next corner, or back from the last one of a line. */
  function addAfter() {
    const own = corner ?? corners[0]
    const sides = sidesOf(shape).filter(({ part }) => part === own.part)
    const side = sides.find(({ at }) => at === own.at) ?? sides.at(-1)!
    change((now) => addCorner(now, side, side.middle), { part: side.part, at: side.at + 1 })
  }
  return (
    <>
      {!('point' in shape) && (
        <>
          <p className="text-xs text-muted-foreground">
            {[
              corners.length + ' corners',
              formatNumber(Math.round(lengthOf(shape))) + (shapeOf(feature) === 'line' ? ' m long' : ' m around'),
            ].join(' · ')}
          </p>
          <div className="flex items-center gap-1" role="group" aria-label="Corners">
            <Button size="icon-field" variant="outline" aria-label="Previous corner" onClick={() => go(-1)}>
              <ChevronLeft />
            </Button>
            <span role="status" className="min-w-0 flex-1 text-center text-sm tabular-nums">
              {index < 0 ? 'All of it' : `Corner ${index + 1} of ${corners.length}`}
            </span>
            <Button size="icon-field" variant="outline" aria-label="Next corner" onClick={() => go(1)}>
              <ChevronRight />
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={addAfter}>
              <Plus /> Add a corner
            </Button>
            {corner && place && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canRemoveCorner(shape, corner)}
                  onClick={() => change((now) => removeCorner(now, corner), undefined)}
                >
                  <Trash2 /> Remove corner
                </Button>
                <Button size="sm" variant="ghost" onClick={() => choose({ id })}>
                  All of it
                </Button>
              </>
            )}
          </div>
        </>
      )}
      {place && (
        <div className="grid grid-cols-2 gap-2">
          {['Longitude', 'Latitude'].map((label, axis) => (
            <NumberField
              key={label}
              label={label}
              value={place[axis]}
              step={0.00001}
              precision={6}
              updateOn="commit"
              onValueChange={(value) => {
                const to: XY = axis ? [place[0], value] : [value, place[1]]
                change((now) => (corner ? moveCorner(now, corner, to) : { point: to }))
              }}
            />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Move a little">
        {pad.map(({ label, icon: Icon, key }) => (
          <Button
            key={label}
            size="icon-field"
            variant="outline"
            aria-label={label}
            title={label}
            onClick={(e) =>
              act({
                edit: (plan) => nudgePlan(plan, id, corner, nudgeBy(key, e.shiftKey, map?.bearing() ?? 0)),
                field: 'nudge ' + id,
              })
            }
          >
            <Icon />
          </Button>
        ))}
        {place && tap}
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {'point' in shape
          ? 'Drag it on the map, or use the arrow keys: '
          : 'Drag a corner on the map, or a + to add one. The arrow keys move what is chosen: '}
        {NUDGE.near * 100} cm a press, {NUDGE.far} m with Shift.
      </p>
    </>
  )
}
