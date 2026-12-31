/** No trip open: open a package, start one, try the example, or go on with one kept here. */
import { FileUp, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { FileButton } from '@/components/ui/file-button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { MAX_DAYS, createTripOptions, type TripOptions } from '@/lib/tripOptions/model'
import { roadTripSample } from '@/lib/tripOptions/roadTripSample'
import { sampleTrip } from '@/lib/tripOptions/sample'
import type { TripHead } from '@/lib/tripOptions/web/tripOptionsStore'

const day = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' })

export function StartPanel({
  kept,
  busy,
  onFile,
  onStart,
  onOpen,
  onRemove,
}: {
  kept: TripHead[] | null
  busy: boolean
  onFile: (file: File) => void
  onStart: (trip: TripOptions) => void
  onOpen: (id: string) => void
  onRemove: (id: string) => void
}) {
  const [title, setTitle] = useState('')
  const [start, setStart] = useState('')
  const [days, setDays] = useState('7')
  const [party, setParty] = useState('2')
  const [currency, setCurrency] = useState('CAD')
  const [byCar, setByCar] = useState(false)
  const example = (id: string, make: () => TripOptions) =>
    kept?.some((trip) => trip.id === id) ? onOpen(id) : onStart(make())
  return (
    <>
      <SidebarSection title="Open a trip package">
        <div className="space-y-3">
          <p className="text-xs leading-5 text-muted-foreground">
            A zip or JSON file with a trip-options.json. It stays in this browser and is never uploaded.
          </p>
          <div className="flex flex-wrap gap-2">
            <FileButton
              label="Open a trip package"
              accept=".zip,.json,application/zip,application/json"
              variant="default"
              disabled={busy}
              onFiles={([file]) => onFile(file)}
            >
              <FileUp aria-hidden /> {busy ? 'Opening…' : 'Open package'}
            </FileButton>
            <Button size="sm" variant="outline" onClick={() => example('sample-long-weekend', sampleTrip)}>
              Try the example
            </Button>
            <Button size="sm" variant="outline" onClick={() => example('sample-road-trip', roadTripSample)}>
              Try a road trip
            </Button>
          </div>
        </div>
      </SidebarSection>
      {!!kept?.length && (
        <SidebarSection title="Your trips">
          <ul className="space-y-1">
            {kept.map((trip) => (
              <li key={trip.id} className="flex items-center gap-1">
                <button
                  type="button"
                  className="min-w-0 flex-1 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  onClick={() => onOpen(trip.id)}
                >
                  <span className="block truncate text-sm font-medium">{trip.title}</span>
                  <span className="block text-xs text-muted-foreground">Changed {day(trip.updatedAt)}</span>
                </button>
                <ConfirmRemoveButton
                  label={`Remove ${trip.title}`}
                  question="Remove this trip from this browser?"
                  detail="Export the package first if you want to keep your choices and notes."
                  onConfirm={() => onRemove(trip.id)}
                />
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
      <SidebarSection title="Start a trip">
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            onStart(
              createTripOptions({
                title,
                startDate: start,
                dayCount: Number(days),
                party: Number(party),
                currency: currency.toUpperCase(),
                byCar,
              }),
            )
          }}
        >
          <FormField label="Name">
            <input
              className={FORM_INPUT_CLASS}
              value={title}
              maxLength={120}
              required
              onChange={(event) => setTitle(event.target.value)}
            />
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            <FormField label="First day">
              <input
                type="date"
                className={FORM_INPUT_CLASS}
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </FormField>
            <FormField label="Days">
              <input
                type="number"
                className={FORM_INPUT_CLASS}
                value={days}
                min={1}
                max={MAX_DAYS}
                required
                onChange={(event) => setDays(event.target.value)}
              />
            </FormField>
            <FormField label="Travellers">
              <input
                type="number"
                className={FORM_INPUT_CLASS}
                value={party}
                min={1}
                max={50}
                required
                onChange={(event) => setParty(event.target.value)}
              />
            </FormField>
            <FormField label="Currency">
              <input
                className={FORM_INPUT_CLASS}
                value={currency}
                pattern="[A-Za-z]{3}"
                title="Three letters, such as CAD"
                maxLength={3}
                required
                onChange={(event) => setCurrency(event.target.value)}
              />
            </FormField>
          </div>
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={byCar} onChange={(event) => setByCar(event.target.checked)} />
            We get around by car
          </label>
          <Button size="sm" type="submit" disabled={!title.trim()}>
            <Plus aria-hidden /> Start
          </Button>
        </form>
      </SidebarSection>
    </>
  )
}
