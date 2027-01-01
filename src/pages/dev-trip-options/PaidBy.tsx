/** Who paid: for one booking, and added up for all of them with what would make it even. */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { shown } from '@/lib/tripOptions/currency'
import type { TripOptions } from '@/lib/tripOptions/model'
import { namePayers, paidParts, payersOf, setPaidBy, tripPayments } from '@/lib/tripOptions/payments'
import type { BookingLine } from '@/lib/tripOptions/receipt'
import { Money, YOU, plural, type Edit } from './shared'

/** "You owe Ana" and "Ana owes you". */
const owes = (from: string, to: string) => `${from} ${from === 'You' ? 'owe' : 'owes'} ${to === 'You' ? 'you' : to}`

export function WhoPaid({ trip, lines, edit }: { trip: TripOptions; lines: BookingLine[]; edit: Edit }) {
  const [naming, setNaming] = useState<string[] | null>(null)
  const { payers, unsaid, owed } = tripPayments(trip, lines)
  if (payers.length < 2 || !lines.some(({ paid }) => paid > 0)) return null
  return (
    <SidebarSection
      title="Who paid"
      actions={
        !naming && (
          <Button size="xs" variant="ghost" onClick={() => setNaming(payers.map(({ name }) => name))}>
            Names
          </Button>
        )
      }
    >
      {naming ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            void edit((t) => namePayers(t, naming, YOU)).then(() => setNaming(null))
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {naming.map((name, index) => (
              <FormField key={index} label={payersOf({ ...trip, work: { ...trip.work, payers: undefined } })[index]}>
                <input
                  className={FORM_INPUT_CLASS}
                  value={name}
                  maxLength={60}
                  onChange={({ target }) => setNaming(naming.map((old, at) => (at === index ? target.value : old)))}
                />
              </FormField>
            ))}
          </div>
          <Button size="sm" type="submit">
            Save names
          </Button>{' '}
          <Button size="sm" variant="ghost" type="button" onClick={() => setNaming(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="space-y-1.5 text-xs" data-testid="who-paid">
          {payers.map(({ name, paid }, index) => (
            <p key={index} className="flex justify-between gap-3">
              <span>{name}</span>
              <Money trip={trip} amount={paid} />
            </p>
          ))}
          {unsaid.amount > 0 && (
            <div className="space-y-1 text-muted-foreground">
              <p className="flex justify-between gap-3">
                <span>Not said yet</span>
                <Money trip={trip} amount={unsaid.amount} />
              </p>
              {!!unsaid.keys.length && (
                <p className="flex flex-wrap gap-x-3">
                  <span>{plural(unsaid.keys.length, 'booking')}, all paid by</span>
                  {payers.map(({ name }, index) => (
                    <TextButton
                      key={index}
                      tone="primary"
                      onClick={() => void edit((t) => setPaidBy(t, unsaid.keys, index, YOU))}
                    >
                      {name}
                    </TextButton>
                  ))}
                </p>
              )}
            </div>
          )}
          {owed.map(({ from, to, amount }) => (
            <p key={from + to} className="flex justify-between gap-3 border-t pt-1.5 font-medium">
              <span>{owes(from, to)}</span>
              <Money trip={trip} amount={amount} />
            </p>
          ))}
          {!!owed.length && (
            <p className="text-muted-foreground">
              For what is paid so far: your own rooms, and everything else by person.
            </p>
          )}
        </div>
      )}
    </SidebarSection>
  )
}

/** Inside an open booking. */
export function PaidByPicker({ trip, line, edit }: { trip: TripOptions; line: BookingLine; edit: Edit }) {
  const [amounts, setAmounts] = useState<string[] | null>(null)
  const [error, setError] = useState('')
  const names = payersOf(trip)
  if (names.length < 2 || !line.paid) return null
  const by = trip.work.paidBy?.[line.key]
  const parts = paidParts(trip, line)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">Who paid {shown(trip, line.paid)}</p>
        {!amounts && (
          <TextButton
            onClick={() => setAmounts(names.map((_, i) => String(Math.round((parts?.[i] ?? 0) * 100) / 100)))}
          >
            Set amounts
          </TextButton>
        )}
      </div>
      {amounts ? (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault()
            edit((t) => setPaidBy(t, [line.key], amounts.map(Number), YOU)).then(
              () => setAmounts(null),
              (e: Error) => setError(e.message),
            )
          }}
        >
          <div className="grid grid-cols-2 gap-2">
            {names.map((name, index) => (
              <FormField key={index} label={`${name}, ${trip.currency}`} error={index ? undefined : error || undefined}>
                <input
                  type="number"
                  step="any"
                  min={0}
                  className={FORM_INPUT_CLASS}
                  value={amounts[index]}
                  onChange={({ target }) => setAmounts(amounts.map((old, at) => (at === index ? target.value : old)))}
                />
              </FormField>
            ))}
          </div>
          <Button size="xs" type="submit">
            Save
          </Button>{' '}
          <Button size="xs" variant="ghost" type="button" onClick={() => setAmounts(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <SegmentedControl
          label={`Who paid for ${line.title}`}
          size="sm"
          value={Array.isArray(by) ? '' : String(by ?? '')}
          options={[
            ...names.map((label, index) => ({ value: String(index), label })),
            { value: 'own', label: 'Each their own' },
          ]}
          onChange={(value) => void edit((t) => setPaidBy(t, [line.key], value === 'own' ? value : Number(value), YOU))}
        />
      )}
      {Array.isArray(by) && !amounts && parts && (
        <p className="text-muted-foreground">
          {parts.map((amount, index) => `${names[index]} ${shown(trip, amount)}`).join(' · ')}
        </p>
      )}
    </div>
  )
}
