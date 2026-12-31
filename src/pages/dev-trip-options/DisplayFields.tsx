/** What to show: the figures at the top of the page, and what the map draws. */
import type { ReactNode } from 'react'
import { CheckboxField } from '@/components/ui/form-field'
import type { TripOptions } from '@/lib/tripOptions/model'
import { FIGURES, layersOf, withFigure, withLayer, type Display } from './display'

const Choices = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => (
  <fieldset className="space-y-3">
    <legend className="text-xs font-semibold">{title}</legend>
    <p className="text-xs text-muted-foreground">{note}</p>
    <div className="grid grid-cols-2 gap-x-4 gap-y-2">{children}</div>
  </fieldset>
)

export function DisplayFields({
  trip,
  display,
  onDisplay,
}: {
  trip: TripOptions
  display: Display
  onDisplay: (next: Display) => void
}) {
  return (
    <div className="space-y-5">
      <Choices title="Figures at the top" note="Turn all of them off to leave the row out.">
        {FIGURES.map(({ id, label }) => (
          <CheckboxField
            key={id}
            label={label}
            checked={display.figures.includes(id)}
            onCheckedChange={(on) => onDisplay(withFigure(display, id, on))}
          />
        ))}
      </Choices>
      <Choices title="On the map" note="The same switches are under Layers on the map.">
        {layersOf(trip).map(({ id, label }) => (
          <CheckboxField
            key={id}
            label={label}
            checked={!display.hidden.includes(id)}
            onCheckedChange={(on) => onDisplay(withLayer(display, id, on))}
          />
        ))}
      </Choices>
    </div>
  )
}
