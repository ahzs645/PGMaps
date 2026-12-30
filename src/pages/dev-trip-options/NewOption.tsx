/** Adds an option the file did not come with, priced for everyone and placed on the map by its coordinates. */
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { addOption, optionName } from '@/lib/tripOptions/edits'
import { readUrl, type TripDecision, type TripOptions } from '@/lib/tripOptions/model'
import { partyOf } from '@/lib/tripOptions/party'
import { readTripPlace } from '@/lib/trips/place'
import { CurrencySelect } from './CurrencyControls'
import { YOU, type Edit } from './shared'

export function NewOption({
  trip,
  decision,
  edit,
  onAdded,
}: {
  trip: TripOptions
  decision: TripDecision
  edit: Edit
  onAdded: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [price, setPrice] = useState('')
  const party = partyOf(trip)
  const [link, setLink] = useState('')
  const [currency, setCurrency] = useState(trip.currency)
  const [where, setWhere] = useState('')
  const [sleeps, setSleeps] = useState('')
  const [note, setNote] = useState('')
  const chosen = trip.work.chosen[decision.id] ?? decision.options[0]?.id ?? ''
  const [like, setLike] = useState(chosen)
  const [error, setError] = useState('')
  // Only decisions that came with days have any to borrow.
  const generated = trip.decisions.some(({ id }) => id === decision.id) && decision.options.length > 0
  if (!open)
    return (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setLike(chosen)
          setOpen(true)
        }}
      >
        <Plus aria-hidden /> Add an option
      </Button>
    )
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (link && !readUrl(link)) return setError('The link must start with https:// or http://.')
        const place = where.trim() ? readTripPlace(where) : null
        if (place && place.kind !== 'point')
          return setError(place.kind === 'wrong' ? place.reason : 'Paste a map link or "latitude, longitude".')
        const base = decision.options.find(({ id }) => id === like)
        let id = ''
        edit((now) => {
          const added = addOption(
            now,
            decision.id,
            {
              title,
              price: Number(price),
              currency,
              at: place ? [place.place.lng, place.place.lat] : undefined,
              ...(sleeps ? { sleeps: Number(sleeps), ...(sleeps === '1' ? { unit: 'pod' } : {}) } : {}),
              note: note || undefined,
              links: link ? [{ title: 'Listing', url: link }] : undefined,
              basedOn: generated ? base?.id : undefined,
            },
            YOU,
          )
          id = added.option.id
          return added.trip
        }).then(
          () => {
            setOpen(false)
            setTitle('')
            setPrice('')
            setLink('')
            setWhere('')
            setSleeps('')
            setNote('')
            setError('')
            onAdded(id)
          },
          (e: Error) => setError(e.message),
        )
      }}
    >
      <FormField label="Name" error={error || undefined}>
        <input
          className={FORM_INPUT_CLASS}
          value={title}
          maxLength={120}
          required
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
      </FormField>
      <div className="grid grid-cols-2 gap-2">
        <FormField label={`Total for ${party === 1 ? '1 person' : `all ${party}`}`}>
          <input
            type="number"
            step="any"
            min={0}
            className={FORM_INPUT_CLASS}
            value={price}
            required
            onChange={(event) => setPrice(event.target.value)}
          />
        </FormField>
        <FormField label="Currency">
          <CurrencySelect trip={trip} value={currency} onChange={setCurrency} />
        </FormField>
      </div>
      {decision.kind === 'stay' && (
        <FormField label="Where" hint="A Google Maps link with the place open, or latitude, longitude.">
          <input className={FORM_INPUT_CLASS} value={where} onChange={(event) => setWhere(event.target.value)} />
        </FormField>
      )}
      {decision.kind === 'stay' && (
        <FormField label="One room sleeps" hint="1 for a pod or a dorm bed. Left empty, one is enough for everyone.">
          <input
            type="number"
            min={1}
            max={100}
            className={FORM_INPUT_CLASS}
            value={sleeps}
            onChange={(event) => setSleeps(event.target.value)}
          />
        </FormField>
      )}
      <FormField label="Link">
        <input type="url" className={FORM_INPUT_CLASS} value={link} onChange={(event) => setLink(event.target.value)} />
      </FormField>
      <FormField label="Note">
        <input
          className={FORM_INPUT_CLASS}
          value={note}
          maxLength={500}
          onChange={(event) => setNote(event.target.value)}
        />
      </FormField>
      {generated && (
        <FormField
          label="Days work like"
          hint="Its travel and meals are used until someone works out this option’s own."
        >
          <StyledSelect value={like} onChange={(event) => setLike(event.target.value)}>
            {decision.options.map((option) => (
              <option key={option.id} value={option.id}>
                {optionName(option)}
              </option>
            ))}
          </StyledSelect>
        </FormField>
      )}
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!title.trim() || price === ''}>
          Add
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
