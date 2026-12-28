import { csvRows } from '@pgmaps/geo-toolkit/export'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { usePrinting } from '@/components/ui/print-sheet'
import { TableFrame } from '@/components/ui/table-frame'
import { formatCell, humanizeKey } from '@/lib/bcer/data'
import type { BcerRecord } from '@/lib/bcer/types'
import { cn } from '@/lib/utils'

/** Columns the export repeats on every row of a well's own tables. */
const HIDDEN = new Set(['wa_num'])

function columnsOf(rows: readonly BcerRecord[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) if (!HIDDEN.has(key)) seen.add(key)
  return [...seen]
}

/** Text past this many characters wraps in a column this wide; everything else keeps to one line. */
const LONG_TEXT = 60
const WRAPPED = 'min-w-[22rem] !whitespace-normal'

/** More columns than a printed page has room for: print the sheet turned on its side, a few rows at a time. */
const PRINT_COLUMNS = 8
const PRINT_ROWS = 5
/** On paper every cell wraps: there is nothing to scroll sideways. */
const PRINTED = '[&_:is(td,th)]:!whitespace-normal'

/**
 * A source sheet's rows as a ruled table, every column the export carries, with its CSV.
 * Dates are read from their column names (`*_date`, `*_mon`), as the BCER workbook does.
 */
export function RecordTable({
  rows,
  label,
  labels,
  empty,
  fileName,
  maxHeight = 'max-h-80',
  fill = false,
}: {
  rows: readonly BcerRecord[]
  /** Accessible name of the table. */
  label: string
  labels?: Record<string, string>
  empty: string
  /** Offers a CSV of the rows when given (no extension). */
  fileName?: string
  maxHeight?: string
  /** Take the pane's height and scroll inside it, instead of `maxHeight`. */
  fill?: boolean
}) {
  const columns = columnsOf(rows)
  const heading = (key: string) => labels?.[key] ?? humanizeKey(key)
  const printing = usePrinting()
  const wraps = new Set(columns.filter((key) => rows.some((row) => String(row[key] ?? '').length > LONG_TEXT)))
  if (printing && rows.length > 0 && columns.length > PRINT_COLUMNS)
    return <TurnedTable rows={rows} columns={columns} heading={heading} label={label} />
  return (
    <TableFrame
      label={label}
      maxHeight={fill || printing ? undefined : maxHeight}
      fill={fill && !printing}
      count={rows.length}
      empty={empty}
      csv={
        fileName && !printing
          ? {
              fileName,
              content: () =>
                csvRows([columns.map(heading), ...rows.map((row) => columns.map((key) => row[key] ?? ''))]),
            }
          : undefined
      }
    >
      <EngineeringTable className={printing ? PRINTED : '[&_td]:whitespace-nowrap'}>
        <thead>
          <tr>
            {columns.map((key) => (
              <ColumnHeader key={key} label={heading(key)} className="whitespace-nowrap text-left" />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {columns.map((key) => (
                <td
                  key={key}
                  className={cn(
                    typeof row[key] === 'number' ? 'text-right' : 'text-left',
                    !printing && wraps.has(key) && WRAPPED,
                  )}
                >
                  {formatCell(key, row[key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}

/** A wide sheet on paper: a line per column and a column per row, so no field runs off the page. */
function TurnedTable({
  rows,
  columns,
  heading,
  label,
}: {
  rows: readonly BcerRecord[]
  columns: readonly string[]
  heading: (key: string) => string
  label: string
}) {
  const groups = Array.from({ length: Math.ceil(rows.length / PRINT_ROWS) }, (_, index) => index * PRINT_ROWS)
  return (
    <div className="space-y-2">
      {groups.map((start) => {
        const group = rows.slice(start, start + PRINT_ROWS)
        return (
          <TableFrame key={start} label={`${label}, rows ${start + 1} to ${start + group.length}`}>
            <EngineeringTable rowHeaders className={PRINTED}>
              <thead>
                <tr>
                  <ColumnHeader label="Row" className="text-left" />
                  {group.map((_, index) => (
                    <ColumnHeader key={index} label={String(start + index + 1)} className="text-left" />
                  ))}
                </tr>
              </thead>
              <tbody>
                {columns.map((key) => (
                  <tr key={key}>
                    <th scope="row" className="text-left">
                      {heading(key)}
                    </th>
                    {group.map((row, index) => (
                      <td key={index} className="text-left">
                        {formatCell(key, row[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
        )
      })}
    </div>
  )
}
