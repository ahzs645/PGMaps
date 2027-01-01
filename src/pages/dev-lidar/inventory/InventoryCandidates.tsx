import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { StyledSelect, NullableNumberField } from '@/components/ui/form-field'
import { TableFrame } from '@/components/ui/table-frame'
import { DEFAULT_LOCALE } from '@/lib/format'
import {
  candidateMetrics,
  sortCandidates,
  type CandidateColumn,
  type CandidateMetric,
  type CandidateRange,
} from './candidateTable'
import type { EstimatedTree } from './summary'

const metrics = Object.keys(candidateMetrics) as CandidateMetric[]
// Build the formatters once, even when viewing all seven cores at once.
const cells = metrics.map((metric) => ({
  metric,
  read: candidateMetrics[metric].read,
  format: new Intl.NumberFormat(DEFAULT_LOCALE, { maximumFractionDigits: candidateMetrics[metric].digits }).format,
}))
const columns: CandidateColumn[] = ['candidate', ...metrics, 'review']
const inputClass = 'h-7 rounded border bg-background px-1.5 text-xs touch:min-h-10'

// Keep unchanged rows intact when a pick or sort updates a multi-core table.
const CandidateRow = memo(function CandidateRow({
  row,
  selected,
  onSelect,
}: {
  row: EstimatedTree
  selected: boolean
  onSelect: (id: string) => void
}) {
  const { id, chunk, label } = row.tree.properties
  return (
    <tr aria-selected={selected}>
      <td>
        <Button
          type="button"
          size="sm"
          variant="link"
          className="px-0 underline"
          aria-label={`Inspect candidate ${label} in core ${chunk}`}
          aria-pressed={selected}
          onClick={() => onSelect(id)}
        >
          {chunk} · #{label}
        </Button>
      </td>
      {cells.map(({ metric, read, format }) => {
        const value = read(row)
        return <td key={metric}>{value === null ? 'Unavailable' : format(value)}</td>
      })}
      <td>{row.review.status}</td>
    </tr>
  )
})

export function InventoryCandidates({
  rows,
  total,
  range,
  invalid,
  onRange,
  active,
  onSelect,
  onClear,
}: {
  rows: EstimatedTree[]
  total: number
  range: CandidateRange
  invalid: boolean
  onRange: (filter: CandidateRange) => void
  active: EstimatedTree | null
  onSelect: (id: string) => void
  onClear: () => void
}) {
  const [sort, setSort] = useState<{ column: CandidateColumn; descending: boolean }>({
    column: 'candidate',
    descending: false,
  })
  const ordered = useMemo(() => sortCandidates(rows, sort.column, sort.descending), [rows, sort])
  const scroll = useRef<HTMLDivElement>(null)
  const selection = active?.tree.properties.id
  // Follow an explicit map or sidebar pick without scrolling the entire workspace.
  useEffect(() => {
    const pane = scroll.current
    const row = pane?.querySelector<HTMLTableRowElement>('tr[aria-selected="true"]')
    if (!pane || !row) return
    const header = pane.querySelector('thead')!.offsetHeight
    if (
      row.offsetTop < pane.scrollTop + header ||
      row.offsetTop + row.offsetHeight > pane.scrollTop + pane.clientHeight
    )
      pane.scrollTop = row.offsetTop - header
  }, [selection])
  const reset = { ...range, minimum: null, maximum: null }
  return (
    <div className="flex h-full min-h-[155px] flex-col gap-1 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <StyledSelect
          className={inputClass + ' w-32'}
          aria-label="Candidate range attribute"
          value={range.metric}
          onChange={(event) => onRange({ ...reset, metric: event.target.value as CandidateMetric })}
        >
          {metrics.map((metric) => (
            <option key={metric} value={metric}>
              {candidateMetrics[metric].label}
            </option>
          ))}
        </StyledSelect>
        {(['minimum', 'maximum'] as const).map((side) => (
          <NullableNumberField
            key={side}
            hideLabel
            label={`${side === 'minimum' ? 'Minimum' : 'Maximum'} ${candidateMetrics[range.metric].label}`}
            placeholder={side === 'minimum' ? 'Min' : 'Max'}
            inputClassName={inputClass + ' w-[76px]'}
            step={range.metric === 'returns' ? 1 : 10 ** -candidateMetrics[range.metric].digits}
            aria-invalid={invalid}
            value={range[side]}
            onValueChange={(value) => onRange({ ...range, [side]: value })}
          />
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="px-2"
          disabled={range.minimum === null && range.maximum === null}
          onClick={() => onRange(reset)}
        >
          Clear range
        </Button>
        <label className="flex items-center gap-1.5 px-1 touch:min-h-10">
          <input
            type="checkbox"
            aria-label="Filter map by candidate range"
            checked={range.linked}
            onChange={(event) => onRange({ ...range, linked: event.target.checked })}
          />
          Filter map
        </label>
        <Button type="button" variant="outline" size="sm" className="px-2" disabled={!active} onClick={onClear}>
          Clear selection
        </Button>
        <strong role="status" className="ml-auto whitespace-nowrap tabular-nums">
          {rows.length} of {total}
        </strong>
      </div>
      {invalid ? (
        <p role="alert" className="text-destructive">
          Minimum exceeds maximum. Range paused.
        </p>
      ) : (
        <p className="text-[11px] text-muted-foreground">
          {range.linked ? 'Map linked in this tab.' : 'Table only.'} Inclusive limits use unrounded values. Summaries
          and inventory exports stay unchanged.
          {active && !rows.includes(active) && ' Selection outside range.'}
        </p>
      )}
      {!rows.length ? (
        <p className="p-2">
          {total
            ? 'No candidates in this range. Missing values are excluded.'
            : 'No candidates in this area meet the model filters.'}
        </p>
      ) : (
        <TableFrame ref={scroll} label="Candidate rows" fill frameClassName="min-h-[85px]" className="relative">
          <EngineeringTable aria-label="Inventory candidates">
            <caption className="sr-only">
              Core and candidate number, observed height, crown or point-envelope area, estimated or entered diameter,
              modelled total stem volume, assigned returns and review status.
            </caption>
            <thead className="bg-muted">
              <tr>
                {columns.map((column) => {
                  const label =
                    column === 'candidate'
                      ? 'Core · ID'
                      : column === 'review'
                        ? 'Review'
                        : candidateMetrics[column].label
                  const sorted = column === sort.column
                  const Icon = !sorted ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp
                  return (
                    <th
                      key={column}
                      scope="col"
                      aria-sort={sorted ? (sort.descending ? 'descending' : 'ascending') : undefined}
                    >
                      <button
                        type="button"
                        aria-label={`Sort by ${label}`}
                        className="inline-flex w-full items-center justify-end gap-1 px-2 py-1 font-medium hover:underline focus-visible:outline-offset-[-2px] touch:min-h-10"
                        onClick={() => {
                          setSort({ column, descending: sorted && !sort.descending })
                          if (scroll.current) scroll.current.scrollTop = 0
                        }}
                      >
                        {label}
                        <Icon aria-hidden="true" className="size-3" />
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {ordered.map((row) => (
                <CandidateRow
                  key={row.tree.properties.id}
                  row={row}
                  selected={selection === row.tree.properties.id}
                  onSelect={onSelect}
                />
              ))}
            </tbody>
          </EngineeringTable>
        </TableFrame>
      )}
    </div>
  )
}
