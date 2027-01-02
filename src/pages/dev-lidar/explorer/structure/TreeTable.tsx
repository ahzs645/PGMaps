import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { StyledSelect, NullableNumberField } from '@/components/ui/form-field'
import { PaginationControls } from '@/components/ui/pagination-controls'
import { useKeyedState } from '../../useKeyedState'
import { ACTION, SELECT } from '../DisplayControls'
import { num } from '../viewState'
import { fields, orderTrees, type Field, type Ranges, type Sort, type Tree } from './model'

const pageSize = 25
type Limits = [number | null, number | null]
function RangeEditor({
  field,
  value,
  onApply,
}: {
  field: Field
  value: Limits | undefined
  onApply: (range: Limits) => void
}) {
  const [[lo, hi], set] = useState<Limits>(value ?? [null, null])
  const invalid = lo !== null && hi !== null && lo > hi
  return (
    <>
      {(['Minimum', 'Maximum'] as const).map((label, i) => (
        <NullableNumberField
          key={label}
          label={label + ' ' + fields[field]}
          hideLabel
          value={i ? hi : lo}
          placeholder={i ? 'Max' : 'Min'}
          step={field === 'cylinders' || field === 'faces' ? 1 : 0.01}
          inputClassName={SELECT + ' w-full px-1.5 tabular-nums touch:min-h-10'}
          aria-invalid={invalid}
          onValueChange={(n) => set(i ? [lo, n] : [n, hi])}
        />
      ))}
      <Button
        variant="outline"
        size="field"
        touchSize="default"
        className={ACTION}
        disabled={invalid || (!value && lo === null && hi === null)}
        onClick={() => onApply([lo, hi])}
      >
        Apply
      </Button>
      {invalid && (
        <span className="col-span-full text-destructive" role="alert">
          Minimum exceeds maximum.
        </span>
      )}
    </>
  )
}

export function TreeTable({
  trees,
  rows,
  selected,
  linked,
  ranges,
  onSelect,
  onFilter,
  compact = false,
}: {
  /** For the narrow row of the Layers panel: the height and the measurement being filtered only. */
  compact?: boolean
  trees: Tree[]
  rows: Tree[]
  selected: Tree | null
  linked: boolean
  ranges: Ranges
  onSelect: (tree: Tree) => void
  onFilter: (ranges: Ranges, linked: boolean) => void
}) {
  const [sort, setSort] = useKeyedState<Sort>(trees, () => ({ field: 'height', descending: true }))
  const [field, setField] = useKeyedState<Field>(trees, () => 'height')
  const metrics = useMemo(
    () => (Object.keys(fields) as Field[]).filter((k) => trees.some((t) => t.values[k] !== null)),
    [trees],
  )
  const columns = compact
    ? metrics.filter((k) => k === 'height' || k === (field === 'height' ? 'volume' : field))
    : metrics
  const sorted = useMemo(() => orderTrees(rows, sort), [rows, sort])
  const [page, setPage] = useKeyedState(
    useMemo(() => ({ sorted, selected }), [sorted, selected]),
    () => Math.max(0, Math.floor((selected ? sorted.indexOf(selected) : 0) / pageSize)),
  )
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const pane = scroll.current
    if (!pane) return
    const row = pane.querySelector<HTMLTableRowElement>('tr[aria-selected=true]')
    const header = pane.querySelector('thead')?.offsetHeight ?? 0
    if (!row) pane.scrollTop = 0
    else if (
      row.offsetTop < pane.scrollTop + header ||
      row.offsetTop + row.offsetHeight > pane.scrollTop + pane.clientHeight
    )
      pane.scrollTop = row.offsetTop - header
  }, [selected, sorted, page])
  function apply(k: Field, [lo, hi]: Limits) {
    const next = { ...ranges }
    if (lo === null && hi === null) delete next[k]
    else next[k] = [lo, hi]
    onFilter(next, linked)
  }
  const active = Object.keys(ranges) as Field[]
  return (
    <section aria-label="Tree table" className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-semibold">
          Trees{' '}
          <span className="font-normal text-muted-foreground">
            {num(rows.length)} of {num(trees.length)}
          </span>
        </h3>
        <label className="flex items-center gap-1.5 text-[11px] touch:min-h-9">
          <input type="checkbox" checked={linked} onChange={(e) => onFilter(ranges, e.target.checked)} />
          Filter 3D view
        </label>
      </div>
      <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-1">
        <StyledSelect
          className={SELECT + ' col-span-full w-full px-1.5 touch:min-h-10'}
          aria-label="Tree range field"
          value={field}
          onChange={(e) => setField(e.target.value as Field)}
        >
          {metrics.map((k) => (
            <option key={k} value={k}>
              {fields[k]}
            </option>
          ))}
        </StyledSelect>
        <RangeEditor
          key={field + JSON.stringify(ranges[field])}
          value={ranges[field]}
          field={field}
          onApply={(limits) => apply(field, limits)}
        />
      </div>
      {!!active.length && (
        <div className="flex flex-wrap gap-1">
          {active.map((k) => {
            const [lo, hi] = ranges[k]!
            return (
              <Button
                key={k}
                variant="secondary"
                size="xs"
                touchSize="default"
                className="px-2 text-[11px]"
                aria-label={'Clear ' + fields[k] + ' range'}
                onClick={() => apply(k, [null, null])}
              >
                {fields[k]} {lo === null ? '≤ ' + hi : hi === null ? '≥ ' + lo : lo + ' – ' + hi} <X />
              </Button>
            )
          })}
          {active.length > 1 && (
            <Button
              variant="ghost"
              size="field"
              touchSize="default"
              className={ACTION}
              onClick={() => onFilter({}, linked)}
            >
              Clear all
            </Button>
          )}
        </div>
      )}
      {(!compact || !linked) && (
        <p className="text-[11px] text-muted-foreground">
          Inclusive limits use unrounded values. {linked ? '' : 'Ranges apply to the table only.'}
        </p>
      )}
      {!rows.length ? (
        <p className="rounded-md bg-muted p-3">No trees match the ranges. Missing values are excluded.</p>
      ) : (
        <div
          ref={scroll}
          className={'relative min-h-16 overflow-auto rounded border ' + (compact ? 'max-h-48' : 'max-h-[48dvh]')}
        >
          <EngineeringTable aria-label="Tree model measurements">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                {(['id', ...columns] as const).map((k) => {
                  const title = k === 'id' ? 'Tree' : fields[k]
                  const current = sort.field === k
                  const Icon = !current ? ArrowUpDown : sort.descending ? ArrowDown : ArrowUp
                  return (
                    <th
                      key={k}
                      scope="col"
                      aria-sort={current ? (sort.descending ? 'descending' : 'ascending') : undefined}
                      className={k === 'id' ? 'sticky left-0 bg-muted' : ''}
                    >
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 px-2 py-2 font-medium hover:underline touch:min-h-10"
                        aria-label={'Sort by ' + title}
                        onClick={() => setSort({ field: k, descending: current && !sort.descending })}
                      >
                        {title}
                        <Icon aria-hidden className="size-3" />
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(page * pageSize, (page + 1) * pageSize).map((tree) => (
                <tr key={tree.id} aria-selected={tree === selected}>
                  <td className="sticky left-0 bg-background text-left">
                    <Button
                      variant="link"
                      size="xs"
                      touchSize="default"
                      className="max-w-28 justify-start px-0 text-xs underline"
                      aria-label={'Inspect tree ' + tree.id}
                      aria-pressed={selected === tree}
                      onClick={() => onSelect(tree)}
                    >
                      <span
                        className={
                          'size-2 shrink-0 rounded-full ' + (tree === selected ? 'bg-amber-500' : 'bg-teal-500')
                        }
                      />
                      <span className="truncate" title={tree.id}>
                        {tree.id}
                      </span>
                    </Button>
                  </td>
                  {columns.map((k) => {
                    const value = tree.values[k]
                    return (
                      <td key={k} title={value === null ? 'Unavailable' : String(value)}>
                        {value === null ? '—' : num(value, k === 'volume' ? 4 : 3)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </EngineeringTable>
        </div>
      )}
      {rows.length > pageSize && (
        <PaginationControls
          label="Tree model pages"
          page={page}
          pageCount={Math.ceil(rows.length / pageSize)}
          onPageChange={setPage}
          className="px-0 py-1"
        />
      )}
      {selected && !rows.includes(selected) && (
        <p className="text-muted-foreground">Selected tree is outside the table ranges.</p>
      )}
    </section>
  )
}
