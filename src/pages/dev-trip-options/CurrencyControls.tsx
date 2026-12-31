/** Money in other currencies: which one the page is read in, and the rate of each, by the day or set by hand. */
import { Plus, RefreshCw } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField, StyledSelect } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import {
  rateOf,
  ratesInUse,
  rateWords,
  shownCurrency,
  tripCurrencies,
  usedCurrencies,
} from '@/lib/tripOptions/currency'
import { setRate, showIn } from '@/lib/tripOptions/edits'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { DailyRates } from '@/lib/tripOptions/web/useDailyRates'
import { DraftField } from '../trips/DraftField'
import { YOU, type Edit } from './shared'

const names = new Intl.DisplayNames(['en'], { type: 'currency' })
const nameOf = (currency: string) => {
  try {
    return `${currency}, ${names.of(currency)}`
  } catch {
    return currency
  }
}

/** The trip's own and the ones it has prices in first, then every other with a rate. */
export function CurrencySelect({
  trip,
  value,
  onChange,
  label,
}: {
  trip: TripOptions
  value: string
  onChange: (currency: string) => void
  label?: string
}) {
  const known = tripCurrencies(trip)
  const first = [trip.currency, ...usedCurrencies(trip).filter((currency) => known.includes(currency))]
  const rest = known.filter((currency) => !first.includes(currency)).sort()
  const options = (list: string[]) =>
    list.map((currency) => (
      <option key={currency} value={currency}>
        {nameOf(currency)}
      </option>
    ))
  return (
    <StyledSelect aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
      {rest.length ? (
        <>
          <optgroup label="This trip">{options(first)}</optgroup>
          <optgroup label="Others">{options(rest)}</optgroup>
        </>
      ) : (
        options(first)
      )}
    </StyledSelect>
  )
}

/** Which currency the whole page is read in. The rates behind it are `RatesUsed`. */
export function ShownIn({ trip, edit }: { trip: TripOptions; edit: Edit }) {
  if (tripCurrencies(trip).length < 2) return null
  return (
    <div className="flex items-center justify-between gap-3 text-xs">
      <span className="whitespace-nowrap font-medium">Show amounts in</span>
      <span className="w-52 min-w-0">
        <CurrencySelect
          trip={trip}
          label="Show amounts in"
          value={shownCurrency(trip)}
          onChange={(currency) => void edit((t) => showIn(t, currency, YOU))}
        />
      </span>
    </div>
  )
}

/** The rates every converted amount uses, and where to change them. */
export function RatesUsed({ trip, onRates }: { trip: TripOptions; onRates: () => void }) {
  const words = ratesInUse(trip)
  if (!words) return null
  return (
    <p className="text-xs text-muted-foreground" data-testid="rates-used">
      {words}{' '}
      <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={onRates}>
        Change rates
      </button>
    </p>
  )
}

export function Rates({ trip, daily, edit }: { trip: TripOptions; daily: DailyRates; edit: Edit }) {
  const [adding, setAdding] = useState(false)
  const [code, setCode] = useState('')
  const [rate, setNewRate] = useState('')
  const [error, setError] = useState('')
  const used = usedCurrencies(trip)
  return (
    <SidebarSection
      title="Exchange rates"
      subtitle={`What one of each costs in ${trip.currency}. Prices stay as they were found. Card fees are not included.`}
      actions={
        <Button size="xs" variant="outline" disabled={daily.busy} onClick={daily.refresh}>
          <RefreshCw aria-hidden /> Update
        </Button>
      }
    >
      <div className="space-y-3 text-xs">
        {daily.error && (
          <p className="text-warning">No new rates: {daily.error} The last ones are still used, with their date.</p>
        )}
        {used.map((currency) => (
          <div key={currency} className="flex items-end gap-2" data-testid={`rate-${currency}`}>
            <div className="min-w-0 flex-1">
              <FormField label={`1 ${currency} in ${trip.currency}`} hint={rateWords(trip, currency) || 'No rate yet'}>
                <DraftField
                  className={FORM_INPUT_CLASS}
                  inputMode="decimal"
                  value={String(rateOf(trip, { currency }) ?? '')}
                  onCommit={(text) => {
                    const typed = Number(text)
                    if (typed > 0 && typed !== rateOf(trip, { currency }))
                      void edit((t) => setRate(t, currency, typed, YOU))
                  }}
                />
              </FormField>
            </div>
            {trip.work.rates?.[currency]?.set && (
              <Button size="sm" variant="ghost" onClick={() => void edit((t) => setRate(t, currency, null, YOU))}>
                Use daily rate
              </Button>
            )}
          </div>
        ))}
        {adding ? (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault()
              edit((t) => setRate(t, code.trim().toUpperCase(), Number(rate), YOU)).then(
                () => {
                  setAdding(false)
                  setCode('')
                  setNewRate('')
                  setError('')
                },
                (e: Error) => setError(e.message),
              )
            }}
          >
            <div className="grid grid-cols-2 gap-2">
              <FormField label="Currency" error={error || undefined}>
                <input
                  className={FORM_INPUT_CLASS}
                  value={code}
                  maxLength={3}
                  required
                  autoFocus
                  placeholder="USD"
                  onChange={(event) => setCode(event.target.value)}
                />
              </FormField>
              <FormField label={`1 of it in ${trip.currency}`}>
                <input
                  type="number"
                  step="any"
                  min={0}
                  className={FORM_INPUT_CLASS}
                  value={rate}
                  required
                  onChange={(event) => setNewRate(event.target.value)}
                />
              </FormField>
            </div>
            <div className="flex gap-2">
              <Button size="sm" type="submit">
                Set rate
              </Button>
              <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Plus aria-hidden /> Set another rate
          </Button>
        )}
      </div>
    </SidebarSection>
  )
}
