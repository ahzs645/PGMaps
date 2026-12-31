/** The receipt: what the trip comes to, by how sure each amount is, by day and for other numbers of people. */
import { ChevronRight, ExternalLink, ReceiptText } from 'lucide-react'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { TextButton } from '@/components/ui/text-button'
import { shown } from '@/lib/tripOptions/currency'
import { setAssumption, setParty } from '@/lib/tripOptions/edits'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import {
  STATUS_WORDS,
  categoryLines,
  comparePartySizes,
  shareWords,
  unitsInWords,
  type Receipt,
  type ReceiptLine,
} from '@/lib/tripOptions/receipt'
import { groupsOf, sharingWords } from '@/lib/tripOptions/party'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { DraftField } from '../trips/DraftField'
import { NoteList } from './NoteList'
import { ReceiptBar } from './ReceiptBar'
import { TONE, whenWords } from './receiptWords'
import { YOU, plural, type Edit } from './shared'

const number = (text: string) =>
  text.trim() && Number.isFinite(Number(text)) && Number(text) >= 0 ? Number(text) : null

/** Costs line by line, each saying whether it is paid, a price somebody saw or a guess. */
export function ReceiptLines({
  trip,
  lines,
  onDecision,
}: {
  trip: TripOptions
  lines: ReceiptLine[]
  /** Open what a line is the price of. */
  onDecision: (id: string) => void
}) {
  return (
    <ul className="space-y-1.5">
      {lines.map((line, index) => (
        <li key={index} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            {line.decision ? (
              <>
                <button
                  type="button"
                  className="text-left underline-offset-2 hover:underline"
                  onClick={() => onDecision(line.decision ?? '')}
                >
                  {line.label}
                </button>
                {line.link && (
                  <a
                    href={line.link}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open the page of ${line.label}`}
                    className="ml-1 inline-block align-middle text-muted-foreground hover:text-foreground"
                  >
                    <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
              </>
            ) : line.link ? (
              <a href={line.link} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                {line.label}
              </a>
            ) : (
              line.label
            )}
            {line.night && (
              <span className="text-muted-foreground">
                {' '}
                · night {line.night.of} of {line.night.nights}
              </span>
            )}{' '}
            {line.amount > 0 && <Badge tone={TONE[line.status]}>{STATUS_WORDS[line.status]}</Badge>}
          </span>
          <span className="shrink-0 tabular-nums">{shown(trip, line.amount)}</span>
        </li>
      ))}
    </ul>
  )
}

/** The receipt in short. Every line of it is in the whole bill, and the rest of the page is folded away. */
export function ReceiptPanel({
  trip,
  now,
  receipt,
  onDecision,
  onDay,
  onBill,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  onDecision: (id: string) => void
  onDay: (day: number) => void
  onBill: () => void
  edit: Edit
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [reserving, setReserving] = useState(false)
  const cash = (amount: number) => shown(trip, amount)
  const each = [...new Set(receipt.shares.map(({ perPerson }) => cash(perPerson)))].reverse()
  const notes = trip.work.notes.length
  const total = 'flex items-baseline justify-between gap-3 tabular-nums'
  return (
    <>
      <SidebarSection
        title="Receipt"
        subtitle={[plural(receipt.party, 'person', 'people'), trip.checked && `prices seen ${shortDate(trip.checked)}`]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <Button size="xs" variant="outline" onClick={onBill}>
            <ReceiptText aria-hidden /> Whole bill
          </Button>
        }
      >
        <div className="space-y-3 text-xs">
          <ReceiptBar trip={trip} receipt={receipt} />
          <ul>
            {now.categories.map(({ category, total: amount }) => {
              const shownIn = open === category
              return (
                <li key={category}>
                  <button
                    type="button"
                    aria-expanded={shownIn}
                    aria-label={category}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted touch:py-3"
                    onClick={() => setOpen(shownIn ? null : category)}
                  >
                    <span className="min-w-0 flex-1 font-medium">{category}</span>
                    <span className="tabular-nums">{cash(amount)}</span>
                    <ChevronRight
                      className={cn('size-4 text-muted-foreground transition-transform', shownIn && 'rotate-90')}
                      aria-hidden
                    />
                  </button>
                  {shownIn && <Category {...{ trip, receipt, onDecision, onDay }} name={category} />}
                </li>
              )
            })}
          </ul>
          <div className="space-y-1 border-t pt-2">
            <p className={cn(total, 'font-semibold')}>
              <span>{receipt.estimated > 0 ? 'Estimated total' : 'Total'}</span>
              <span>{cash(receipt.total)}</span>
            </p>
            {reserving ? (
              <FormField label={`Kept in reserve, ${trip.currency}`}>
                <DraftField
                  autoFocus
                  className={FORM_INPUT_CLASS}
                  inputMode="decimal"
                  value={String(now.reserve)}
                  onCommit={(text) => {
                    const reserve = number(text)
                    if (reserve !== null) void edit((t) => setAssumption(t, { reserve }, YOU))
                    setReserving(false)
                  }}
                />
              </FormField>
            ) : (
              <p className={cn(total, 'text-muted-foreground')}>
                <span>
                  {receipt.reserve ? `With ${cash(receipt.reserve)} in reserve` : 'Nothing in reserve'}{' '}
                  <TextButton tone="primary" className="ml-1" onClick={() => setReserving(true)}>
                    Change
                  </TextButton>
                </span>
                {receipt.reserve > 0 && <span>{cash(receipt.withReserve)}</span>}
              </p>
            )}
          </div>
        </div>
      </SidebarSection>
      <SidebarSection>
        <div className="-my-2 divide-y text-xs">
          <DisclosureRow title="For each person" summary={each.join(' to ')}>
            <Shares trip={trip} receipt={receipt} />
          </DisclosureRow>
          <DisclosureRow title="Other group sizes" summary="More or fewer people">
            <GroupSizes trip={trip} edit={edit} />
          </DisclosureRow>
          <DisclosureRow title="Notes" summary={notes ? String(notes) : 'None yet'}>
            <NoteList trip={trip} edit={edit} />
          </DisclosureRow>
          <DisclosureRow title="Changes" summary={trip.work.log.length ? String(trip.work.log.length) : 'None yet'}>
            <ul className="space-y-1.5">
              {[...trip.work.log].reverse().map((entry, index) => (
                <li key={index}>
                  <span className="text-muted-foreground">
                    {new Date(entry.at).toLocaleString('en-CA', { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
                    {entry.by}
                  </span>
                  <br />
                  {entry.text}
                </li>
              ))}
            </ul>
          </DisclosureRow>
        </div>
      </SidebarSection>
    </>
  )
}

/** What a category is made of, each opening what it is the price of or the day it falls on. */
function Category({
  trip,
  receipt,
  name,
  onDecision,
  onDay,
}: {
  trip: TripOptions
  receipt: Receipt
  name: string
  onDecision: (id: string) => void
  onDay: (day: number) => void
}) {
  return (
    <ul className="pb-2">
      {categoryLines(receipt, name).map((line) => {
        const { label, amount, days, decision, status } = line
        const open = decision ? () => onDecision(decision) : days.length === 1 ? () => onDay(days[0]) : undefined
        // "Hotel · room · terms": the name is enough here, and the whole bill has the rest.
        const [title, ...rest] = label.split(' · ')
        const words = (
          <>
            <span className="min-w-0 flex-1" title={label}>
              <span className="block truncate">{title}</span>
              <span className="block truncate text-muted-foreground">
                {[...(decision ? [] : rest), whenWords(receipt, line)].join(' · ')}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block tabular-nums">{shown(trip, amount)}</span>
              <span className={cn('block', status === 'paid' ? 'text-success' : 'text-muted-foreground')}>
                {STATUS_WORDS[status]}
              </span>
            </span>
          </>
        )
        const look = 'flex w-full gap-3 rounded-md px-2 py-1 text-left'
        return (
          <li key={`${label}/${decision}/${line.covers}`}>
            {open ? (
              <button type="button" className={cn(look, 'hover:bg-muted touch:py-2')} onClick={open}>
                {words}
              </button>
            ) : (
              <span className={look}>{words}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** What one person pays: rooms by who sleeps in them, everything else their own, beside an even split. */
function Shares({ trip, receipt }: { trip: TripOptions; receipt: Receipt }) {
  const { shares, party } = receipt
  const cash = (amount: number) => shown(trip, amount)
  const even = shares.length > 1
  const columns = shares.map(({ size }) => (party === 1 ? 'You' : `${shareWords(size)}, each`))
  const row = (label: string, each: number[], evenly: number, look?: string) => (
    <tr key={label} className={look}>
      <th scope="row" className="py-1 pr-2 text-left font-medium [font-weight:inherit]">
        {label}
      </th>
      {each.map((amount, index) => (
        <td key={index} className="py-1 pl-2 text-right">
          {cash(amount)}
        </td>
      ))}
      {even && <td className="py-1 pl-2 text-right text-muted-foreground">{cash(evenly)}</td>}
    </tr>
  )
  const categories = new Map<string, number>()
  for (const { category, amount } of receipt.days.flatMap(({ lines }) => lines))
    categories.set(category, (categories.get(category) ?? 0) + amount)
  return (
    <div className="space-y-1.5" data-testid="receipt-each">
      <p className="text-muted-foreground">
        {party > 1 ? `${sharingWords(receipt.groups)}. Rooms are paid by who sleeps in them.` : 'Travelling alone.'}
      </p>
      <table className="w-full tabular-nums">
        <thead>
          <tr className="text-muted-foreground">
            <td />
            {[...columns, ...(even ? ['Split evenly'] : [])].map((label) => (
              <th key={label} scope="col" className="py-1 pl-2 text-right align-bottom font-normal">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...categories].map(([category, total]) =>
            row(
              category,
              shares.map(({ categories: own }) => own.find((item) => item.category === category)?.perPerson ?? 0),
              total / party,
            ),
          )}
          {row(
            'Whole trip',
            shares.map(({ perPerson }) => perPerson),
            receipt.perPerson,
            'border-t font-semibold',
          )}
          {row(
            'An average day',
            shares.map(({ perPersonPerDay }) => perPersonPerDay),
            receipt.perPersonPerDay,
          )}
        </tbody>
      </table>
      {shares.some(({ size }) => size > 1) && (
        <p className="text-muted-foreground">
          {shares
            .filter(({ size }) => size > 1)
            .map(({ size, perGroup }) => `${size === 2 ? 'A couple' : `A group of ${size}`} pays ${cash(perGroup)}`)
            .join(', ')}
          . Everyone together spends {cash(receipt.perDay)} a day.
        </p>
      )}
    </div>
  )
}

/** This plan for fewer and more people, and for others sharing rooms. */
function GroupSizes({ trip, edit }: { trip: TripOptions; edit: Edit }) {
  const sizes = comparePartySizes(trip)
  const now = groupsOf(trip).join('+')
  return (
    <div>
      <ul className="divide-y">
        {sizes.map((size) => {
          const key = size.groups.join('+')
          return (
            <li key={key} className="space-y-0.5 py-2 first:pt-0" data-testid={`group-${key}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={cn('font-medium', key === now && 'font-semibold')}>
                  {plural(size.party, 'person', 'people')}
                  {size.party > 1 && `: ${sharingWords(size.groups)}`}
                </span>
                <span className="flex items-center gap-2">
                  <span className="font-semibold tabular-nums">{shown(trip, size.total)}</span>
                  {key === now ? (
                    <span className="w-10 text-center text-muted-foreground">Now</span>
                  ) : (
                    <Button
                      size="xs"
                      variant="outline"
                      className="w-10"
                      aria-label={`Plan for ${sharingWords(size.groups)}`}
                      onClick={() => void edit((t) => setParty(t, size.groups, YOU))}
                    >
                      Use
                    </Button>
                  )}
                </span>
              </div>
              <p className="text-muted-foreground tabular-nums">
                {size.party > 1 &&
                  size.shares
                    .map((share) => `${shareWords(share.size)} ${shown(trip, share.perPerson)} each`)
                    .join(' · ') + ' · '}
                {shown(trip, size.perDay)} a day in all
              </p>
              {!!size.units.length && <p className="text-muted-foreground">{unitsInWords(size.units)}</p>}
            </li>
          )
        })}
      </ul>
      <p className="border-t pt-2 leading-5 text-muted-foreground">
        Pods are one each. Rooms are counted by how many each sleeps, so a triple, or a double and a single, may cost
        less than shown.
      </p>
    </div>
  )
}
