/** The receipt: what the trip comes to, by how sure each amount is, by day and for other numbers of people. */
import { Download } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DisclosureCard, DisclosureRow } from '@/components/ui/disclosure'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { downloadBlob } from '@/lib/download'
import { setAssumption, setParty } from '@/lib/tripOptions/edits'
import { packageName } from '@/lib/tripOptions/files'
import { converted, money, shortDate } from '@/lib/tripOptions/format'
import type { TripOptions } from '@/lib/tripOptions/model'
import {
  STATUS_WORDS,
  comparePartySizes,
  receiptCsv,
  unitsInWords,
  type LineStatus,
  type Receipt,
  type ReceiptLine,
} from '@/lib/tripOptions/receipt'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { DraftField } from '../trips/DraftField'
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
export function ReceiptLines({ lines, currency }: { lines: ReceiptLine[]; currency: string }) {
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
          <span className="shrink-0 tabular-nums">{money(line.amount, currency)}</span>
        </li>
      ))}
    </ul>
  )
}

export function ReceiptPanel({
  trip,
  now,
  receipt,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  edit: Edit
}) {
  const cash = (amount: number) => money(amount, trip.currency)
  const rows: [string, number, ('strong' | 'part')?][] = [
    ...now.categories.map(({ category, total }): [string, number] => [category, total]),
    ['Estimated total', receipt.total, 'strong'],
    ['Paid', receipt.paid, 'part'],
    ['To pay, price seen', receipt.seen, 'part'],
    ['To pay, estimate', receipt.estimated, 'part'],
    ['Reserve', receipt.reserve],
    ['Total with reserve', receipt.withReserve, 'strong'],
  ]
  const each: [string, number, number][] = [
    ['Whole trip', receipt.total, receipt.perPerson],
    ['An average day', receipt.perDay, receipt.perPersonPerDay],
  ]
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
                  {trip.exchange && (
                    <td className="py-1 pl-3 text-right text-muted-foreground">{converted(trip, amount)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <table className="w-full border-t tabular-nums" data-testid="receipt-each">
            <thead>
              <tr className="text-muted-foreground">
                <td />
                <th scope="col" className="py-1 text-right font-normal">
                  Everyone
                </th>
                <th scope="col" className="py-1 text-right font-normal">
                  Each person
                </th>
              </tr>
            </thead>
            <tbody>
              {each.map(([label, all, one]) => (
                <tr key={label}>
                  <th scope="row" className="py-1 text-left font-medium">
                    {label}
                  </th>
                  <td className="py-1 text-right">{cash(all)}</td>
                  <td className="py-1 text-right">{cash(one)}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
            {trip.exchange && (
              <FormField label={`${trip.currency} for one ${trip.exchange.currency}`}>
                <DraftField
                  className={FORM_INPUT_CLASS}
                  inputMode="decimal"
                  value={String(trip.work.rate ?? trip.exchange.rate)}
                  onCommit={(text) => {
                    const rate = number(text)
                    if (rate) void edit((t) => setAssumption(t, { rate }, YOU))
                  }}
                />
              </FormField>
            )}
          </div>
        </div>
      </SidebarSection>
      <SidebarSection title="Cost by day" subtitle="Each stay is spread over its nights.">
        <div className="text-xs">
          {receipt.days.map((day) => (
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
                  <ReceiptLines lines={day.lines} currency={trip.currency} />
                  <p className="border-t pt-1.5 text-muted-foreground">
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
      <GroupSizes trip={trip} party={now.party} edit={edit} />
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

/** This plan for a person fewer and a few more, with what each needs to sleep in. */
function GroupSizes({ trip, party, edit }: { trip: TripOptions; party: number; edit: Edit }) {
  const sizes = comparePartySizes(trip)
  return (
    <SidebarSection title="Other group sizes" subtitle="The same plan, by how many are travelling.">
      <div className="space-y-2 text-xs">
        <table className="w-full tabular-nums">
          <thead>
            <tr className="text-muted-foreground">
              {['People', 'Total', 'Each', 'A day'].map((label, index) => (
                <th key={label} scope="col" className={cn('py-1 font-normal', index ? 'text-right' : 'text-left')}>
                  {label}
                </th>
              ))}
              <td />
            </tr>
          </thead>
          {sizes.map((size) => (
            <tbody key={size.party} className="border-t" data-testid={`group-${size.party}`}>
              <tr className={cn(size.party === party && 'font-semibold')}>
                <th scope="row" className="pt-1.5 text-left [font-weight:inherit]">
                  {size.party}
                </th>
                {[size.total, size.perPerson, size.perDay].map((amount, index) => (
                  <td key={index} className="pt-1.5 text-right">
                    {money(amount, trip.currency)}
                  </td>
                ))}
                <td className="w-14 pt-1.5 text-right">
                  {size.party === party ? (
                    <span className="font-normal text-muted-foreground">Now</span>
                  ) : (
                    <Button
                      size="xs"
                      variant="ghost"
                      aria-label={`Plan for ${size.party}`}
                      onClick={() => void edit((t) => setParty(t, size.party, YOU))}
                    >
                      Use
                    </Button>
                  )}
                </td>
              </tr>
              {!!size.units.length && (
                <tr>
                  <td colSpan={5} className="pb-1.5 text-muted-foreground">
                    {unitsInWords(size.units)}
                  </td>
                </tr>
              )}
            </tbody>
          ))}
        </table>
        <p className="leading-5 text-muted-foreground">
          Pods are one each. Rooms are counted by how many each sleeps, so a triple, or a double and a single, may cost
          less than shown.
        </p>
      </div>
    </SidebarSection>
  )
}
