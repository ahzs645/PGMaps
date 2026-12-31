import { useAtom, useAtomValue } from '@effect/atom-react'
import { CheckboxField } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ToggleRow } from '@/components/ui/toggle-row'
import type { Theatre } from './hallFrames'
import { buildingLookAtom } from './state/buildingLook'
import { theatreAtom } from './state/theatre'

const seated = (value: Theatre) => value === 'seats' || value === 'tablets'
const shows = { flat: 'Flat', steps: 'Steps', seats: 'Seats' } as const

/** How the campus map draws the lecture theatres. The seats are the Canfor Theatre's, in real materials only. */
export function TheatreChoice() {
  const [value, setValue] = useAtom(theatreAtom)
  const real = useAtomValue(buildingLookAtom) === 'real'
  const shown = value === 'flat' ? 'flat' : real && seated(value) ? 'seats' : 'steps'
  return (
    <div className="mt-2 space-y-1.5 sm:mt-3">
      <p className="text-xs font-medium text-muted-foreground">Lecture theatres</p>
      <SegmentedControl
        label="Lecture theatres"
        size="sm"
        value={shown}
        onChange={setValue}
        options={(real ? (['flat', 'steps', 'seats'] as const) : (['flat', 'steps'] as const)).map((one) => ({
          value: one,
          label: shows[one],
        }))}
      />
      {shown === 'seats' && (
        <CheckboxField
          label="Open all tables"
          checked={value === 'tablets'}
          onCheckedChange={(open) => setValue(open ? 'tablets' : 'seats')}
        />
      )}
    </div>
  )
}

/** In a view from inside: whether the seats of the Canfor Theatre show, and then whether all of their tables are open. */
export function TheatreSeats({ value, onChange }: { value: Theatre; onChange: (value: Theatre) => void }) {
  const seats = seated(value)
  return (
    <>
      <ToggleRow label="Show theatre seats" active={seats} onClick={() => onChange(seats ? 'steps' : 'seats')} />
      {seats && (
        <ToggleRow
          label="Open all tables"
          active={value === 'tablets'}
          onClick={() => onChange(value === 'tablets' ? 'seats' : 'tablets')}
        />
      )}
    </>
  )
}
