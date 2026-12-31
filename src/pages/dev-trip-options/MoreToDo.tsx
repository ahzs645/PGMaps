/** More to do: one thing written in by hand, or many found by an agent from a brief with this trip's days. */
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import type { TripOptions } from '@/lib/tripOptions/model'
import { tripAreas } from '@/lib/tripOptions/places'
import { readResearchText } from '@/lib/tripOptions/research'
import { THINGS_FORMAT, addThings, thingsBrief } from '@/lib/tripOptions/thingEdits'
import { tripThings } from '@/lib/tripOptions/things'
import { AnswerForm } from './AnswerForm'
import { YOU, type Edit } from './shared'

const LENGTHS = [
  { label: 'About 1 hour', minutes: 60 },
  { label: 'About 2 hours', minutes: 120 },
  { label: 'Half a day', minutes: 240 },
  { label: 'Whole day', minutes: 480 },
]

export function MoreToDo({ trip, edit, onAdded }: { trip: TripOptions; edit: Edit; onAdded: (id: string) => void }) {
  const [open, setOpen] = useState<'own' | 'find' | null>(null)
  const [topic, setTopic] = useState('')
  const add = async (read: () => unknown) => {
    let id = ''
    await edit((now) => {
      const added = addThings(now, read(), YOU)
      id = added.ids[0]
      return added.trip
    })
    setOpen(null)
    onAdded(id)
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          aria-expanded={open === 'own'}
          onClick={() => setOpen(open === 'own' ? null : 'own')}
        >
          <Plus aria-hidden /> Add your own
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-expanded={open === 'find'}
          onClick={() => setOpen(open === 'find' ? null : 'find')}
        >
          Have an agent find more
        </Button>
      </div>
      {open === 'own' && <OwnThing trip={trip} onAdd={(thing) => add(() => [thing])} />}
      {open === 'find' && (
        <div className="space-y-3">
          <FormField label="What to look for">
            <input
              className={FORM_INPUT_CLASS}
              value={topic}
              maxLength={300}
              placeholder="Rainy days, gardens, live music…"
              onChange={(event) => setTopic(event.target.value)}
            />
          </FormField>
          <AnswerForm
            format={THINGS_FORMAT}
            brief={() => thingsBrief(trip, topic)}
            onAnswer={(text) => add(() => readResearchText(text))}
          />
        </div>
      )}
    </div>
  )
}

/** To start with. Any other word does as well. */
const CATEGORIES = ['Sight', 'Museum', 'Food', 'Shopping', 'Outdoors', 'Theme park', 'Bath', 'City day', 'Day trip']

function OwnThing({ trip, onAdd }: { trip: TripOptions; onAdd: (thing: Record<string, unknown>) => Promise<void> }) {
  const areas = tripAreas(trip)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('')
  const [area, setArea] = useState(areas[0] ?? '')
  const [minutes, setMinutes] = useState(120)
  const [price, setPrice] = useState('')
  const [travel, setTravel] = useState('30')
  const [link, setLink] = useState('')
  const [onTheWay, setOnTheWay] = useState(false)
  const [error, setError] = useState('')
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        onAdd({
          title,
          minutes,
          ...(category ? { category } : {}),
          ...(onTheWay ? { onTheWay } : area ? { areas: [area] } : {}),
          ...(travel ? { travel: { minutes: Number(travel) } } : {}),
          ...(price ? { rules: [{ label: 'Each', amount: Number(price) }] } : {}),
          ...(link ? { links: [{ title: 'Link', url: link }] } : {}),
        }).catch((e: Error) => setError(e.message))
      }}
    >
      <FormField label="What to do">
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
        <FormField label="Category">
          <input
            className={FORM_INPUT_CLASS}
            value={category}
            maxLength={60}
            list="thing-categories"
            onChange={(event) => setCategory(event.target.value)}
          />
          <datalist id="thing-categories">
            {[...new Set([...tripThings(trip).map((thing) => thing.category), ...CATEGORIES])].map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </FormField>
        <FormField label="How long">
          <StyledSelect value={minutes} onChange={(event) => setMinutes(Number(event.target.value))}>
            {LENGTHS.map((item) => (
              <option key={item.minutes} value={item.minutes}>
                {item.label}
              </option>
            ))}
          </StyledSelect>
        </FormField>
        {!!areas.length && !onTheWay && (
          <FormField label="Near">
            <StyledSelect value={area} onChange={(event) => setArea(event.target.value)}>
              {areas.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </StyledSelect>
          </FormField>
        )}
        <FormField label={onTheWay ? 'Minutes off the road' : 'Minutes to get there'}>
          <input
            type="number"
            min={0}
            className={FORM_INPUT_CLASS}
            value={travel}
            onChange={(event) => setTravel(event.target.value)}
          />
        </FormField>
        <FormField label={`Price each, ${trip.currency}`}>
          <input
            type="number"
            min={0}
            step="any"
            className={FORM_INPUT_CLASS}
            value={price}
            onChange={(event) => setPrice(event.target.value)}
          />
        </FormField>
        <FormField label="Link">
          <input
            type="url"
            className={FORM_INPUT_CLASS}
            value={link}
            onChange={(event) => setLink(event.target.value)}
          />
        </FormField>
      </div>
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={onTheWay}
          onChange={(event) => {
            setOnTheWay(event.target.checked)
            setTravel(event.target.checked ? '0' : '30')
          }}
        />
        A stop on the way between two nights
      </label>
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      <Button size="sm" type="submit" disabled={!title.trim()}>
        Add
      </Button>
    </form>
  )
}
