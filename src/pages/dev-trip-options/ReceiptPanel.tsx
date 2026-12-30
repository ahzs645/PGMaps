/** The receipt: what the trip comes to, by how sure each amount is, by day and for other numbers of people. */
import { Download } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { downloadBlob } from '@/lib/download'
import { alsoIn, readAlso, shown } from '@/lib/tripOptions/currency'
import { setAssumption, setParty } from '@/lib/tripOptions/edits'
import { packageName } from '@/lib/tripOptions/files'
import { shortDate } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import {
  STATUS_WORDS,
  comparePartySizes,
  receiptCsv,
  shareWords,
  unitsInWords,
  type LineStatus,
  type Receipt,
  type ReceiptLine,
} from '@/lib/tripOptions/receipt'
import { groupsOf, sharingWords } from '@/lib/tripOptions/party'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { DraftField } from '../trips/DraftField'
import type { DailyRates } from '@/lib/tripOptions/web/useDailyRates'
import { Rates } from './CurrencyControls'
import { NoteList } from './NoteList'
import { ExternalLinks, YOU, plural, type Edit } from './shared'

const number = (text: string) =>
  text.trim() && Number.isFinite(Number(text)) && Number(text) >= 0 ? Number(text) : null

const TONE: Record<LineStatus, 'success' | 'info' | 'warning' | undefined> = {
  paid: 'success',
  part: 'info',
  seen: undefined,
  estimate: 'warning',
}

/** Costs line by line, each saying whether it is paid, a price somebody saw or a guess. */
export function ReceiptLines({ trip, lines }: { trip: TripOptions; lines: ReceiptLine[] }) {
  return (
    <ul className="space-y-1.5">
      {lines.map((line, index) => (
        <li key={index} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0">
            {line.link ? (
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

export function ReceiptPanel({
  trip,
  now,
  receipt,
  daily,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  daily: DailyRates
  edit: Edit
}) {
  const cash = (amount: number) => shown(trip, amount)
  const rows: [string, number, ('strong' | 'part')?][] = [
    ...now.categories.map(({ category, total }): [string, number] => [category, total]),
    ['Estimated total', receipt.total, 'strong'],
    ['Paid', receipt.paid, 'part'],
    ['To pay, price seen', receipt.seen, 'part'],
    ['To pay, estimate', receipt.estimated, 'part'],
    ['Reserve', receipt.reserve],
    ['Total with reserve', receipt.withReserve, 'strong'],
  ]
  const also = alsoIn(trip)
  const saveCsv = () =>
    downloadBlob(
      new Blob(['\ufeff' + receiptCsv(trip)], { type: 'text/csv' }),
      packageName(trip, 'json').replace(/\.json$/, '-receipt.csv'),
    )
  return (
    <>
      <SidebarSection
        title="Receipt"
        subtitle={`For ${plural(receipt.party, 'person', 'people')}${
          trip.checked ? `, prices seen ${trip.checked} for ${trip.party}` : ''
        }`}
        actions={
          <Button size="xs" variant="outline" onClick={saveCsv}>
            <Download aria-hidden /> CSV
          </Button>
        }
      >
        <div className="space-y-4 text-xs">
          <table className="w-full tabular-nums">
            <tbody>
              {rows.map(([label, amount, look]) => (
                <tr
                  key={label}
                  className={cn(
                    look === 'strong' ? 'border-t font-semibold' : 'font-normal',
                    look === 'part' && 'text-muted-foreground',
                  )}
                >
                  <th scope="row" className={cn('py-1 text-left [font-weight:inherit]', look === 'part' && 'pl-3')}>
                    {label}
                  </th>
                  <td className="py-1 text-right">{cash(amount)}</td>
                  {also && (
                    <td className="py-1 pl-3 text-right text-muted-foreground">{readAlso(trip, amount, also)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <Shares trip={trip} receipt={receipt} />
          <div className="grid grid-cols-2 gap-2">
            <FormField label={`Reserve (${trip.currency})`}>
              <DraftField
                className={FORM_INPUT_CLASS}
                inputMode="decimal"
                value={String(now.reserve)}
                onCommit={(text) => {
                  const reserve = number(text)
                  if (reserve !== null) void edit((t) => setAssumption(t, { reserve }, YOU))
                }}
              />
            </FormField>
          </div>
        </div>
      </SidebarSection>
      <SidebarSection title="Cost by day" subtitle="Each stay is spread over its nights.">
        <div className="text-xs">
          {receipt.days.map((day, at) => (
            <DisclosureRow
              key={day.index ?? 'other'}
              title={
                day.index === null ? 'Any day' : `Day ${day.index + 1}${day.date ? ` · ${shortDate(day.date)}` : ''}`
              }
              summary={cash(day.total)}
            >
              {day.lines.length ? (
                <div className="space-y-2">
                  {day.title && <p className="font-medium">{day.title}</p>}
                  <ReceiptLines lines={day.lines} trip={trip} />
                  <p className="border-t pt-1.5 text-muted-foreground">
                    {receipt.shares
                      .map(({ size, days }) => `${shareWords(size)}${size > 1 ? ', each' : ''} ${cash(days[at])}`)
                      .join(' · ')}
                  </p>
                  <p className="text-muted-foreground">
                    {[
                      day.paid > 0 && `${cash(day.paid)} paid`,
                      day.seen > 0 && `${cash(day.seen)} at prices seen`,
                      day.estimated > 0 && `${cash(day.estimated)} estimated`,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </p>
                </div>
              ) : (
                <p className="text-muted-foreground">No costs.</p>
              )}
            </DisclosureRow>
          ))}
        </div>
      </SidebarSection>
      <Rates trip={trip} daily={daily} edit={edit} />
      <GroupSizes trip={trip} edit={edit} />
      <SidebarSection title="Notes">
        <NoteList trip={trip} edit={edit} />
      </SidebarSection>
      <SidebarSection>
        <div className="space-y-2">
          <DisclosureCard title="Changes" summary={trip.work.log.length ? String(trip.work.log.length) : 'None yet'}>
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
          </DisclosureCard>
          {!!trip.sources.length && (
            <DisclosureCard title="Sources" summary={String(trip.sources.length)}>
              <ExternalLinks links={trip.sources} />
            </DisclosureCard>
          )}
        </div>
      </SidebarSection>
    </>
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
    <div className="space-y-1.5 border-t pt-3" data-testid="receipt-each">
      <h3 className="text-sm font-semibold">For each person</h3>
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
    <SidebarSection title="Other groups" subtitle="The same plan, by how many travel and who shares a room.">
      <div className="text-xs">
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
    </SidebarSection>
  )
}
