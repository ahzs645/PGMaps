/** The model beside a photo: its light, the weather, and what it is drawn by. */
import { Settings2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { ConditionsFields } from '@/components/ui/light-conditions'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { rendererInfo } from '@/lib/engines/catalogue'
import { lightAt } from '@/lib/engines/conditions'
import { GateField } from '../GateChoice'
import { TheatreSeats } from '../TheatreSeats'
import type { Indoors } from './indoor.worker'
import { gatesIn } from './gates'
import { hasSeats } from './seats'
import { WALK_ENGINES, WALK_LIGHT_NAME, WALK_OWN_PICTURE } from './engines'
import { CAMPUS, lightOfTime, modelLights, type ModelLight } from './modelSettings'
import type { ModelSettingsInUse } from './useModelSettings'

export function ModelViewOptions({
  model: { settings, change, plan },
  time,
  indoors,
  rooms,
  trouble,
  className,
}: {
  model: ModelSettingsInUse
  /** When the photo was taken, as its record has it. */
  time?: string
  /** Taken in a room. */
  indoors: boolean
  /** The floor it was taken on, once it is made. */
  rooms?: Indoors
  /** Why the engine does not draw, though it was asked to. */
  trouble?: string
  className?: string
}) {
  const own = lightOfTime(time)
  const { label } = rendererInfo(WALK_ENGINES[0])
  const why =
    settings.detailed && (plan.reason ?? trouble ?? (indoors && `Rooms are always drawn by ${WALK_OWN_PICTURE}.`))
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" touchSize="default" variant="outline" className={className}>
          <Settings2 /> Model view
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[var(--radix-popover-content-available-height)] w-80 space-y-3 overflow-y-auto"
      >
        <div className="space-y-1">
          <SelectField
            label="Light on the model"
            value={settings.light}
            onValueChange={(next) => change({ light: next as ModelLight })}
          >
            {(Object.keys(modelLights) as ModelLight[]).map((one) => (
              <option key={one} value={one} disabled={one === 'photo' && !own}>
                {modelLights[one]}
              </option>
            ))}
          </SelectField>
          {settings.light !== 'chosen' && (
            <p className="text-xs text-muted-foreground">
              {settings.light === 'day'
                ? 'The same for every photo, so the edges are easy to compare.'
                : own
                  ? lightAt(own)
                  : 'The time of this photo is not known, so it has even daylight.'}
            </p>
          )}
        </div>
        {settings.light === 'chosen' && (
          <ConditionsFields
            value={settings.conditions}
            onChange={(conditions) => change({ conditions })}
            pageLightLabel={WALK_LIGHT_NAME}
            place={CAMPUS}
          />
        )}
        {rooms && hasSeats(rooms.parts) && (
          <div className="space-y-1.5">
            <TheatreSeats value={settings.theatre} onChange={(theatre) => change({ theatre })} />
          </div>
        )}
        {rooms && gatesIn(rooms.parts).length > 0 && (
          <GateField value={settings.gate} onChange={(gate) => change({ gate })} />
        )}
        <div className="space-y-1">
          <SelectField
            label="Drawn by"
            value={settings.detailed ? 'engine' : 'own'}
            onValueChange={(next) => change({ detailed: next === 'engine' })}
          >
            <option value="own">{WALK_OWN_PICTURE}</option>
            <option value="engine">{label}, more realistic</option>
          </SelectField>
          <p className="text-xs text-muted-foreground" role="status">
            {why || (settings.detailed ? 'It takes longer to start.' : `${label} has fuller trees and softer shadows.`)}
          </p>
        </div>
      </PopoverContent>
    </Popover>
  )
}
