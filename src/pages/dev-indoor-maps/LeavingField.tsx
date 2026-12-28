import { FORM_INPUT_CLASS, SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { readCampusTime, writeCampusTime } from './openHours'
import type { TripNotice } from './planTrip'

/** When a trip is walked: now, or a time on campus wherever the viewer is. */
export function LeavingField({ value, onChange }: { value?: string; onChange: (value?: string) => void }) {
  return (
    <div className="space-y-1.5">
      <SelectField
        label="Leaving"
        value={value ? 'at' : 'now'}
        onChange={(e) => onChange(e.target.value === 'at' ? writeCampusTime(new Date()) : undefined)}
      >
        <option value="now">Now</option>
        <option value="at">At a time</option>
      </SelectField>
      {value && (
        <input
          type="datetime-local"
          aria-label="Leaving at, in campus time"
          className={FORM_INPUT_CLASS}
          value={value}
          onChange={(e) => {
            const time = e.target.value.slice(0, 16)
            if (readCampusTime(time)) onChange(time)
          }}
        />
      )}
    </div>
  )
}

/** Doors and areas to know about before setting out, the ones in the way first. */
export function TripNotices({ notices }: { notices: readonly TripNotice[] }) {
  return (['warning', 'info'] as const).map((tone) => {
    const said = notices.filter((n) => n.tone === tone)
    return (
      said.length > 0 && (
        <InlineAlert key={tone} tone={tone} title={tone === 'warning' ? 'Closed or locked' : 'Doors and areas'}>
          {said.map((n) => n.text).join(' ')}
        </InlineAlert>
      )
    )
  })
}
