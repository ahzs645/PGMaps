import { csvRows } from '@pgmaps/geo-toolkit/export'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { formatCell, humanizeKey } from '@/lib/bcer/data'
import type { BcerRecord } from '@/lib/bcer/types'

/** Columns the export repeats on every row of a well's own tables. */
const HIDDEN = new Set(['wa_num'])

function columnsOf(rows: readonly BcerRecord[]): string[] {
  const seen = new Set<string>()
  for (const row of rows) for (const key of Object.keys(row)) if (!HIDDEN.has(key)) seen.add(key)
  return [...seen]
}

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
}: {
  rows: readonly BcerRecord[]
  /** Accessible name of the table. */
  label: string
  labels?: Record<string, string>
  empty: string
  /** Offers a CSV of the rows when given (no extension). */
  fileName?: string
  maxHeight?: string
}) {
  const columns = columnsOf(rows)
  const heading = (key: string) => labels?.[key] ?? humanizeKey(key)
  return (
    <TableFrame
      label={label}
      maxHeight={maxHeight}
      count={rows.length}
      empty={empty}
      csv={
        fileName
          ? {
              fileName,
              content: () =>
                csvRows([columns.map(heading), ...rows.map((row) => columns.map((key) => row[key] ?? ''))]),
            }
          : undefined
      }
    >
      <EngineeringTable className="[&_td]:whitespace-nowrap">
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
                <td key={key} className={typeof row[key] === 'number' ? 'text-right' : 'text-left'}>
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
