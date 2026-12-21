import { forwardRef, type HTMLAttributes, type Key, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { csvRows } from '@pgmaps/geo-toolkit/export'
import type { WordTableOptions } from '@/lib/tableWord/layout'
import { TableWordButton } from './table-word'
import { Button } from '@/components/ui/button'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { EmptyHint } from '@/components/ui/result-list'
import { downloadText } from '@/lib/download'
import { cn } from '@/lib/utils'

/** A table's CSV: the file name (with or without `.csv`) and its text, built when pressed. */
export interface TableCsv {
  fileName: string
  content: () => string
  /** The button's words. Default `CSV`. */
  label?: string
}

export interface TableFrameProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  /** The table, normally an `EngineeringTable` with a `<thead>`. */
  children: ReactNode
  /**
   * Names the scroll box for screen readers and makes it focusable, so it scrolls from the
   * keyboard. Also names the CSV button.
   */
  label?: string
  /** A Tailwind height cap for the scroll box (`max-h-80`). Omit to grow with the rows. */
  maxHeight?: string
  /** Take the rest of a flex column's height, scrolling inside it. */
  fill?: boolean
  /**
   * Draw the box's border. On by default; off where a card, dialog or schedule panel already
   * frames the table. With the border on, the table's own outer rules are dropped so edges are
   * drawn once.
   */
  bordered?: boolean
  /** Keep the header row in view as the rows scroll. On by default. */
  stickyHeader?: boolean
  /** Rows in the table, for the footer's count. Without it the footer shows no count. */
  count?: number
  /** Rows before a filter or page, for "12 of 40 rows". */
  total?: number
  /** Singular and plural for the count. Default row/rows. */
  noun?: readonly [string, string]
  /** A CSV button in the footer. */
  csv?: TableCsv
  /** More footer buttons, after the CSV. */
  actions?: ReactNode
  /** Shown in place of the box when `count` is 0. */
  empty?: ReactNode
  /** Classes for the outer wrapper (box and footer); `className` goes on the scroll box. */
  frameClassName?: string
}

// One rule for every framed table: the header sticks above pinned columns (`z-[1]`).
const STICKY_HEADER = '[&_thead]:sticky [&_thead]:top-0 [&_thead]:z-10'
// Inside a bordered box the box draws the edge, so the table's first, last and outer rules go.
const DROP_OUTER_RULES =
  '[&_tr>*:first-child]:!border-l-0 [&_tr>*:last-child]:!border-r-0 [&_thead_tr:first-child>*]:!border-t-0 [&_tbody_tr:last-child>*]:!border-b-0'

function plural(count: number, noun: readonly [string, string]) {
  return `${count.toLocaleString('en-CA')} ${count === 1 ? noun[0] : noun[1]}`
}

/**
 * The frame every data table shares: a scroll box with a sticky header, a height cap, and a
 * footer with the row count, a CSV button and any other actions. Pages keep their own toolbars
 * (filters, `ScheduleToolbar`) above it; the frame is only the box and what sits under it.
 */
export const TableFrame = forwardRef<HTMLDivElement, TableFrameProps>(function TableFrame(
  {
    children,
    label,
    maxHeight,
    fill = false,
    bordered = true,
    stickyHeader = true,
    count,
    total,
    noun = ['row', 'rows'],
    csv,
    actions,
    empty,
    className,
    frameClassName,
    ...props
  }: TableFrameProps,
  ref,
) {
  if (count === 0 && empty !== undefined)
    return <div className={frameClassName}>{typeof empty === 'string' ? <EmptyHint>{empty}</EmptyHint> : empty}</div>

  const showFooter = count !== undefined || csv || actions
  const download = csv
    ? () =>
        downloadText(
          csv.content(),
          csv.fileName.toLowerCase().endsWith('.csv') ? csv.fileName : `${csv.fileName}.csv`,
          'text/csv',
        )
    : undefined
  const box = (
    <div
      ref={ref}
      role={label ? 'region' : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
      data-table-frame=""
      className={cn(
        // A sideways swipe never becomes the browser's back gesture. A vertical scroll is held only by a box
        // that scrolls vertically itself: Chrome stops the wheel at any scroll box that contains it, so a table
        // that only overflows sideways would otherwise keep the page from scrolling under the pointer.
        'min-w-0 overflow-auto overscroll-x-none',
        (maxHeight || fill) && 'overscroll-y-none',
        bordered && 'rounded-md border',
        bordered && DROP_OUTER_RULES,
        stickyHeader && STICKY_HEADER,
        fill && 'min-h-0 flex-1',
        maxHeight,
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
  if (!showFooter && !frameClassName && !fill) return box
  return (
    <div className={cn('min-w-0 space-y-1.5', fill && 'flex min-h-0 flex-1 flex-col', frameClassName)}>
      {box}
      {showFooter && (
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="tabular-nums">
            {count === undefined
              ? null
              : total !== undefined && total !== count
                ? `${count.toLocaleString('en-CA')} of ${plural(total, noun)}`
                : plural(count, noun)}
          </span>
          {(csv || actions) && (
            <span className="flex flex-wrap items-center gap-1">
              {csv && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={download}
                  disabled={count === 0}
                  aria-label={label ? `Download ${label} as CSV` : undefined}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {csv.label ?? 'CSV'}
                </Button>
              )}
              {actions}
            </span>
          )}
        </div>
      )}
    </div>
  )
})

export interface DataTableColumn<Row> {
  /** Stable id, also the React key. */
  key: string
  label: string
  /** Shown under the label in the header and added to the CSV heading. */
  unit?: string
  /** Default: right for numbers (`value` is a number), left otherwise. */
  align?: 'left' | 'right'
  /** The cell's raw value: the CSV value, and the cell when there is no `render`. */
  value?: (row: Row) => unknown
  /** The cell as shown. Default: `value` as text, or an em dash when empty. */
  render?: (row: Row) => ReactNode
  /** Leave the column out of the CSV. */
  csv?: false
  className?: string
  headerClassName?: string
}

export interface DataTableProps<Row> extends Omit<TableFrameProps, 'children' | 'count' | 'csv'> {
  rows: readonly Row[]
  columns: readonly DataTableColumn<Row>[]
  rowKey: (row: Row, index: number) => Key
  /** `numeric` (default) or `text`, as `EngineeringTable`. */
  variant?: 'numeric' | 'text'
  compact?: boolean
  /** The first column is the row's header (`<th scope="row">`). */
  rowHeaders?: boolean
  /** Offer a CSV of every row, built from the columns, under this file name. */
  csvFileName?: string
  /** Available beside CSV, or independently with a layout. Pass false to opt out. */
  word?: WordTableOptions<Row> | false
  /** Marks a row `aria-selected`, which `EngineeringTable` tints. */
  isSelected?: (row: Row) => boolean
  /** Classes for the `EngineeringTable`. */
  tableClassName?: string
  /** A visible caption above the header. */
  caption?: ReactNode
}

function cellText(value: unknown): ReactNode {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'number') return Number.isFinite(value) ? value.toLocaleString('en-CA') : '—'
  return String(value)
}

function dataTableFields<Row>(columns: readonly DataTableColumn<Row>[]) {
  return columns.flatMap(({ key, csv, value, label, unit }) =>
    csv !== false && value ? [{ id: key, label: unit ? `${label} (${unit})` : label, value }] : [],
  )
}

/** The CSV text of a `DataTable`'s rows, one column per CSV-able column. */
export function dataTableCsv<Row>(rows: readonly Row[], columns: readonly DataTableColumn<Row>[]): string {
  const included = dataTableFields(columns)
  return csvRows([
    included.map((column) => column.label),
    ...rows.map((row) => included.map((column) => column.value(row) ?? '')),
  ])
}

/**
 * Rows and column definitions in, a framed `EngineeringTable` out: header with units, aligned
 * cells, selection, count and CSV. For a table whose rows need nothing a column can't say; build
 * the table by hand inside `TableFrame` otherwise.
 */
export function DataTable<Row>({
  rows,
  columns,
  rowKey,
  variant = 'numeric',
  compact,
  rowHeaders = false,
  csvFileName,
  word,
  actions,
  isSelected,
  tableClassName,
  caption,
  label,
  ...frame
}: DataTableProps<Row>) {
  const alignOf = (column: DataTableColumn<Row>, row?: Row) =>
    column.align ?? (row !== undefined && typeof column.value?.(row) === 'number' ? 'right' : 'left')
  const fields = word !== false && (csvFileName || word) ? dataTableFields(columns) : []
  return (
    <TableFrame
      label={label}
      count={rows.length}
      csv={csvFileName ? { fileName: csvFileName, content: () => dataTableCsv(rows, columns) } : undefined}
      actions={
        fields.length && word !== false ? (
          <>
            <TableWordButton title={label || csvFileName || 'Table'} rows={rows} fields={fields} options={word} />
            {actions}
          </>
        ) : (
          actions
        )
      }
      {...frame}
    >
      <EngineeringTable
        variant={variant}
        compact={compact}
        rowHeaders={rowHeaders}
        aria-label={caption ? undefined : label}
        className={tableClassName}
      >
        {caption && <caption className="mb-1 text-left text-xs text-muted-foreground">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <ColumnHeader
                key={column.key}
                label={column.label}
                unit={column.unit}
                className={cn(
                  'whitespace-nowrap',
                  (column.align ?? (rows[0] !== undefined ? alignOf(column, rows[0]) : 'left')) === 'left'
                    ? 'text-left'
                    : 'text-right',
                  column.headerClassName,
                )}
              />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={rowKey(row, index)} aria-selected={isSelected ? isSelected(row) : undefined}>
              {columns.map((column, columnIndex) => {
                const content = column.render ? column.render(row) : cellText(column.value?.(row))
                const className = cn(alignOf(column, row) === 'left' ? 'text-left' : 'text-right', column.className)
                return rowHeaders && columnIndex === 0 ? (
                  <th key={column.key} scope="row" className={className}>
                    {content}
                  </th>
                ) : (
                  <td key={column.key} className={className}>
                    {content}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </EngineeringTable>
    </TableFrame>
  )
}
