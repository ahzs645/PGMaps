import { useAtom, useAtomValue } from '@effect/atom-react'
import { AsyncResult } from 'effect/reactivity'
import { CheckboxField } from '@/components/ui/form-field'
import { LegendList } from '@/components/ui/legend-list'
import { InlineAlert, LegendItem } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useRead } from '@/lib/state/web/hooks'
import {
  drawnFloorsAtom,
  paleFloorAtom,
  planDrawingAtom,
  planDrawingIdle,
  planDrawingModeAtom,
} from '../state/planDrawing'
import { planColours, planDrawingModes } from './planDrawing'

/** UNBC's floor plan drawing over the open floor, or only where the two differ. Nothing where no drawing is kept. */
export function PlanDrawingChoice({ floor, dark }: { floor?: string; dark: boolean }) {
  const [mode, setMode] = useAtom(planDrawingModeAtom)
  const [pale, setPale] = useAtom(paleFloorAtom)
  const floors = useAtomValue(drawnFloorsAtom)
  const has = !!floor && AsyncResult.isSuccess(floors) && floors.value.includes(floor)
  const drawing = useRead(has && mode !== 'off' ? planDrawingAtom(floor) : planDrawingIdle)
  if (!AsyncResult.isSuccess(floors) || !floors.value.length) return null
  const colour = dark ? 'dark' : 'light'
  const within = drawing.data?.toleranceCm
  return (
    <div className="mt-2 space-y-1.5 sm:mt-3">
      <p className="text-xs font-medium text-muted-foreground">Floor plan drawing</p>
      <SegmentedControl
        label="Floor plan drawing"
        size="sm"
        value={mode}
        onChange={setMode}
        options={planDrawingModes}
      />
      {mode !== 'off' && (
        <>
          {!has && (
            <p className="text-xs text-muted-foreground">
              {floor ? 'There is no drawing of this floor.' : 'Move closer, until a floor opens.'}
            </p>
          )}
          {drawing.error && <InlineAlert tone="error">{drawing.error}</InlineAlert>}
          {has && (
            <LegendList className="flex flex-wrap gap-x-3 gap-y-0.5 space-y-0">
              <LegendItem
                color={planColours.drawing[colour]}
                label={mode === 'over' ? 'The drawing' : 'Drawing only'}
                swatchShape="line"
              />
              {mode === 'differences' && (
                <LegendItem color={planColours.model[colour]} label="Ours only" swatchShape="line" />
              )}
            </LegendList>
          )}
          <CheckboxField label="Make our floor paler" checked={pale} onCheckedChange={setPale} />
          {has && mode === 'differences' && within !== undefined && (
            <p className="text-xs text-muted-foreground">Lines within {within} cm of each other count as the same.</p>
          )}
        </>
      )}
    </div>
  )
}
