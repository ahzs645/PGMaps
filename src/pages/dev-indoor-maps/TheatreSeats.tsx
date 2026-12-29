import { ToggleRow } from '@/components/ui/toggle-row'
import type { Theatre } from './hallFrames'

/** Whether the seats of the Canfor Theatre show, and then whether their writing tablets are folded out. */
export function TheatreSeats({ value, onChange }: { value: Theatre; onChange: (value: Theatre) => void }) {
  const seats = value === 'seats' || value === 'tablets'
  return (
    <>
      <ToggleRow label="Show theatre seats" active={seats} onClick={() => onChange(seats ? 'steps' : 'seats')} />
      {seats && (
        <ToggleRow
          label="Fold out the writing tablets"
          active={value === 'tablets'}
          onClick={() => onChange(value === 'tablets' ? 'seats' : 'tablets')}
        />
      )}
    </>
  )
}
