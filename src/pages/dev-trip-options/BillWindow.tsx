/** The whole bill in a window: every cost with its day, how sure it is and each person's part, by kind or by day. */
import { Download, ExternalLink } from 'lucide-react'
import { useMemo } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TableFrame } from '@/components/ui/table-frame'
import { downloadBlob } from '@/lib/download'
import { alsoIn, readAlso, shown } from '@/lib/tripOptions/currency'
import { packageName } from '@/lib/tripOptions/files'
import type { TripOptions } from '@/lib/tripOptions/model'
import { shareEach } from '@/lib/tripOptions/party'
import {
  STATUS_WORDS,
  categoryLines,
  receiptCsv,
  shareWords,
  type LineStatus,
  type Receipt,
} from '@/lib/tripOptions/receipt'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { ReceiptBar } from './ReceiptBar'
import { TONE, dayWords, whenWords } from './receiptWords'

/** Beside the name on a wide screen, and under it on a phone. */
const WIDE = 'hidden !text-left sm:table-cell'

export type BillBy = 'kind' | 'day'

interface BillLine {
  label: string
  when?: string
  amount: number
  status: LineStatus
  covers: number
  link?: string
  decision?: string
  day?: number
}

export function BillWindow({
  trip,
  now,
  receipt,
  by,
  onBy,
  onDecision,
  onDay,
}: {
  trip: TripOptions
  now: ResolvedTrip
  receipt: Receipt
  by: BillBy
  onBy: (by: BillBy) => void
  onDecision: (id: string) => void
  onDay: (day: number) => void
}) {
  const { shares, groups, days } = receipt
  const cash = (amount: number) => shown(trip, amount)
  const also = alsoIn(trip)
  const parts = useMemo(
    (): { title: string; note?: string; lines: BillLine[] }[] =>
      by === 'day'
        ? days
            .filter(({ lines }) => lines.length)
            .map((day) => ({
              title: dayWords(day),
              note: day.index === null ? undefined : day.title,
              lines: day.lines.map((line) => ({
                ...line,
                when: line.night && `Night ${line.night.of} of ${line.night.nights}`,
              })),
            }))
        : now.categories.map(({ category }) => ({
            title: category,
            lines: categoryLines(receipt, category).map((line) => ({
              ...line,
              when: whenWords(receipt, line),
              day: line.days.length === 1 ? line.days[0] : undefined,
            })),
          })),
    [by, days, now, receipt],
  )
  const each = (lines: BillLine[], size: number) =>
    lines.reduce((sum, line) => sum + line.amount * shareEach(groups, size, line.covers), 0)
  const figures = (lines: BillLine[]) => {
    const amount = lines.reduce((sum, line) => sum + line.amount, 0)
    return (
      <>
        <td className="text-right">{cash(amount)}</td>
        {receipt.party > 1 &&
          shares.map(({ size }) => (
            <td key={size} className="text-right">
              {cash(each(lines, size))}
            </td>
          ))}
        {also && (
          <td className="hidden text-right text-muted-foreground sm:table-cell">{readAlso(trip, amount, also)}</td>
        )}
      </>
    )
  }
  const saveCsv = () =>
    downloadBlob(
      new Blob(['\ufeff' + receiptCsv(trip)], { type: 'text/csv' }),
      packageName(trip, 'json').replace(/\.json$/, '-receipt.csv'),
    )
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4 text-xs">
      <ReceiptBar trip={trip} receipt={receipt} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl
          label="Group the costs"
          size="sm"
          value={by}
          options={[
            { value: 'kind', label: 'By kind' },
            { value: 'day', label: 'By day' },
          ]}
          onChange={onBy}
        />
        <Button size="xs" variant="outline" onClick={saveCsv}>
          <Download aria-hidden /> CSV
        </Button>
      </div>
      <TableFrame fill label="The whole bill">
        <EngineeringTable>
          <thead>
            <tr>
              <ColumnHeader label="What" className="text-left" />
              <ColumnHeader label={by === 'day' ? 'Night' : 'When'} className={WIDE} />
              <ColumnHeader label="Status" className={WIDE} />
              <ColumnHeader label={receipt.party > 1 ? 'Everyone' : 'Amount'} className="text-right" />
              {receipt.party > 1 &&
                shares.map(({ size }) => (
                  <ColumnHeader
                    key={size}
                    label={shares.length > 1 ? `${shareWords(size)}, each` : 'Each'}
                    className="text-right"
                  />
                ))}
              {also && <ColumnHeader label={`In ${also}`} className="hidden text-right sm:table-cell" />}
            </tr>
          </thead>
          {parts.map(({ title, note, lines }) => (
            <tbody key={title} className="tabular-nums">
              <tr className="bg-muted/60 font-semibold">
                <th scope="rowgroup" className="px-2 py-1.5 !text-left">
                  {title}
                  {note && <span className="font-normal text-muted-foreground"> · {note}</span>}
                </th>
                <td className={WIDE} colSpan={2} />
                {figures(lines)}
              </tr>
              {lines.map((line, index) => {
                const { label, when, status, link, decision, day, amount } = line
                const open = decision ? () => onDecision(decision) : day === undefined ? undefined : () => onDay(day)
                return (
                  <tr key={index}>
                    <td className="whitespace-normal !text-left">
                      {open ? (
                        <button
                          type="button"
                          className="text-left underline-offset-2 hover:underline touch:py-2"
                          onClick={open}
                        >
                          {label}
                        </button>
                      ) : (
                        label
                      )}
                      {link && (
                        <a
                          href={link}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open the page of ${label}`}
                          className="ml-1.5 inline-block align-middle text-muted-foreground hover:text-foreground"
                        >
                          <ExternalLink className="size-3" aria-hidden />
                        </a>
                      )}
                      <span className="block text-muted-foreground sm:hidden">
                        {[when, amount > 0 && STATUS_WORDS[status]].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className={cn(WIDE, 'whitespace-nowrap text-muted-foreground')}>{when}</td>
                    <td className={WIDE}>{amount > 0 && <Badge tone={TONE[status]}>{STATUS_WORDS[status]}</Badge>}</td>
                    {figures([line])}
                  </tr>
                )
              })}
            </tbody>
          ))}
          <tfoot className="font-semibold tabular-nums">
            <tr>
              <th scope="row" className="px-2 py-1.5 !text-left">
                Whole trip
              </th>
              <td className={WIDE} colSpan={2} />
              {figures(parts.flatMap(({ lines }) => lines))}
            </tr>
          </tfoot>
        </EngineeringTable>
      </TableFrame>
    </div>
  )
}
