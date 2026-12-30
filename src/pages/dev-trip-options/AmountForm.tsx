/** One or two amounts of money in any currency and a button: recording a booking, or a price somebody saw. */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { convertTo, rateWords } from '@/lib/tripOptions/currency'
import type { TripOptions } from '@/lib/tripOptions/model'
import { CurrencySelect } from './CurrencyControls'

export function AmountForm({
  trip,
  fields,
  action,
  onSave,
  onClose,
}: {
  trip: TripOptions
  /** Values in the trip's currency. */
  fields: { label: string; value: number | '' }[]
  action: string
  /** Rejects with what is wrong, which the form then says. */
  onSave: (amounts: number[], currency: string) => Promise<unknown>
  onClose: () => void
}) {
  const [currency, setCurrency] = useState(trip.currency)
  /** What was typed. A field not typed in follows the currency. */
  const [typed, setTyped] = useState<Record<number, string>>({})
  const [error, setError] = useState('')
  const texts = fields.map(({ value }, index) =>
    index in typed ? typed[index] : value === '' ? '' : String(convertTo(trip, value, currency)),
  )
  return (
    <form
      className="space-y-3 pt-2"
      onSubmit={(event) => {
        event.preventDefault()
        onSave(texts.map(Number), currency).then(onClose, (e: Error) => setError(e.message))
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {fields.map(({ label }, index) => (
          <FormField key={label} label={label} error={index ? undefined : error || undefined}>
            <input
              type="number"
              step="any"
              min={0}
              required
              autoFocus={!index}
              className={FORM_INPUT_CLASS}
              value={texts[index]}
              onChange={(event) => setTyped({ ...typed, [index]: event.target.value })}
            />
          </FormField>
        ))}
        <FormField label="Currency" hint={currency === trip.currency ? undefined : rateWords(trip, currency)}>
          <CurrencySelect trip={trip} value={currency} onChange={setCurrency} />
        </FormField>
      </div>
      <div className="flex gap-2">
        <Button size="sm" type="submit">
          {action}
        </Button>
        <Button size="sm" variant="ghost" type="button" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
