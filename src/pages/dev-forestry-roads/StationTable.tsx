import { RoadSelect } from './Controls'
import { Columns3, Download, ListFilter } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DocumentContents } from '@/components/ui/document-contents'
import { downloadText } from '@/lib/download'
import { orderedKeys } from '@/lib/documentContents/contents'
import { FormField, NumberField } from '@/components/ui/form-field'
import { Fragment, memo, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ColumnHeader, EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { ActiveFilterChip, ToolbarPopover } from '@/components/ui/toolbar-popover'
import { formatRoadStation, useChartHeaderControls } from './Charts'
import { nearestStation } from './engine'
import {
  activeStationing,
  describeStationEquation,
  equationChainage,
  hasStationing,
  resolveTypedStation,
  stationAtChainage,
} from './roadStationing'
import { useScheduleToolbar } from './scheduleToolbar'
import {
  availableStationColumns,
  columnTotal,
  reportingRows,
  rowFlags,
  stationReportCsv,
  STATION_COLUMNS,
  tableTotals,
  totalsNote,
  type StationColumn,
  type StationRow,
} from './stationReport'
import { stationExtras } from './stationExtras'
import { exportGrid } from './terrain'
import type { Alignment, RoadAnalysis, TerrainMetadata } from './types'

// Cached formatters: `toLocaleString` with options builds one per call, and the table formats
// every cell of every row (153 ms of a single render in a recorded trace).
const formats = new Map<string, Intl.NumberFormat>()
const formatter = (min: number, max: number) => {
  const key = `${min}:${max}`
  let format = formats.get(key)
  if (!format)
    formats.set(
      key,
      (format = new Intl.NumberFormat('en-CA', { minimumFractionDigits: min, maximumFractionDigits: max })),
    )
  return format
}
const number = (v: number | null | undefined, decimals = 1) =>
  v == null || !Number.isFinite(v) ? '—' : formatter(0, decimals).format(v)
const fixed = (v: number | null | undefined, decimals: number) =>
  v == null || !Number.isFinite(v) ? '—' : formatter(decimals, decimals).format(v)

const STORAGE = 'pgmaps-road-station-columns-v2'
/** The first version kept only the hidden ids, so a column added later could not stay hidden by default. */
const STORAGE_V1 = 'pgmaps-road-station-columns'
const ORDER_STORAGE = 'pgmaps-road-station-column-order-v1'
const INTERVALS = [0, 20, 50, 100, 200, 500]
const COLUMN_CHOICES = [
  { value: 'on', label: 'Shown', included: true },
  { value: 'off', label: 'Hidden', included: false },
] as const

/** Each column the person has switched on (true) or off (false); others follow their default. */
function readChoices(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE) ?? 'null')
    if (value && typeof value === 'object' && Object.values(value).every((v) => typeof v === 'boolean'))
      return value as Record<string, boolean>
    const old: unknown = JSON.parse(localStorage.getItem(STORAGE_V1) ?? 'null')
    if (Array.isArray(old) && old.every((v) => typeof v === 'string'))
      return Object.fromEntries(STATION_COLUMNS.map((c) => [c.id, !old.includes(c.id)]))
  } catch {
    /* Column choice is a convenience. */
  }
  return {}
}

function readOrder(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(ORDER_STORAGE) ?? 'null')
    if (Array.isArray(value) && value.every((id) => typeof id === 'string')) return [...new Set(value)]
  } catch {
    /* Column order is a convenience. */
  }
  return []
}

/**
 * Memoized, with memoized rows: the page re-renders on every drainage, sidebar or panel click,
 * and redrawing every row's formatted numbers took about 85 ms each time (dev build) though
 * nothing in the table had changed. A station change now re-renders only the two rows whose
 * selection flips.
 */
export const StationTable = memo(function StationTable({
  analysis,
  station,
  onStation,
  terrainOnly = false,
  roadName,
  alignment,
  terrain,
}: {
  analysis: RoadAnalysis
  /** With these the table offers the builder's columns: stakes, ditches, clearing, grid E/N. */
  alignment?: Alignment
  terrain?: TerrainMetadata
  station: number
  onStation: (value: number) => void
  terrainOnly?: boolean
  /** Names the CSV file. */
  roadName?: string
}) {
  const active = nearestStation(analysis.stations, station)
  const [flagged, setFlagged] = useState(false)
  const [range, setRange] = useState<{ start: number; end: number | null }>({ start: 0, end: null })
  const [every, setEvery] = useState(0)
  const [choices, setChoices] = useState<Record<string, boolean>>(readChoices)
  const [order, setOrder] = useState<string[]>(readOrder)
  const scroller = useRef<HTMLDivElement>(null)
  // Keep the selected row in view inside the table's own scroll port, never scrolling the page.
  useEffect(() => {
    const port = scroller.current
    const row = port?.querySelector<HTMLElement>('tbody tr[aria-selected="true"]')
    if (!port || !row) return
    const box = port.getBoundingClientRect(),
      target = row.getBoundingClientRect()
    const header = port.querySelector('thead')?.getBoundingClientRect().height ?? 0
    if (target.top < box.top + header) port.scrollTop -= box.top + header - target.top
    else if (target.bottom > box.bottom) port.scrollTop += target.bottom - box.bottom
  }, [active?.index])
  const shown = (c: StationColumn) => choices[c.id] ?? !c.hidden
  const changeChoices = (changes: Record<string, string>) => {
    const next = {
      ...choices,
      ...Object.fromEntries(Object.entries(changes).map(([id, state]) => [id, state === 'on'])),
    }
    setChoices(next)
    try {
      localStorage.setItem(STORAGE, JSON.stringify(next))
    } catch {
      /* Column choice is a convenience. */
    }
  }
  const changeOrder = (next: string[]) => {
    setOrder(next)
    try {
      localStorage.setItem(ORDER_STORAGE, JSON.stringify(next))
    } catch {
      /* Column order is a convenience. */
    }
  }
  const moveColumn = (_key: string, _toIndex: number, next: string[]) => {
    // Retain the places of columns this road cannot offer (haul, material or builder columns).
    const present = new Set(next)
    let index = 0
    const merged = order.map((id) => (present.has(id) ? next[index++] : id))
    changeOrder([...merged, ...next.slice(index)])
  }
  const end = Math.min(analysis.length, range.end ?? analysis.length)
  const extras = useMemo(() => {
    if (!alignment || !analysis.stations.length) return null
    try {
      const grid = terrain ? exportGrid(terrain, alignment.points[0].coordinate) : null
      return stationExtras(alignment, analysis, grid?.toGrid)
    } catch {
      return null
    }
  }, [alignment, analysis, terrain])
  const reported = useMemo(() => {
    const inRange = analysis.stations.filter((s) => s.chainage >= range.start - 0.001 && s.chainage <= end + 0.001)
    return reportingRows(analysis, inRange, every, extras)
  }, [analysis, range.start, end, every, extras])
  const rows = useMemo(
    () => reported.filter((r) => !flagged || r.station.flags.length || (!terrainOnly && r.unknownM > 1e-6)),
    [reported, flagged, terrainOnly],
  )
  // Totals are the sum of the reported rows, whether or not the flag filter is showing them all.
  const totals = useMemo(() => tableTotals(reported), [reported])
  const available = useMemo(
    () => availableStationColumns(analysis, terrainOnly, !!extras),
    [analysis, terrainOnly, extras],
  )
  const ordered = useMemo(() => {
    const byId = new Map(available.map((column) => [column.id, column]))
    return orderedKeys(
      available.map((column) => column.id),
      order,
    ).keys.map((id) => byId.get(id)!)
  }, [available, order])
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `shown` reads only `choices`
  const columns = useMemo(() => ordered.filter(shown), [ordered, choices])
  const narrowed = range.start > 0.001 || end < analysis.length - 0.001
  // A road with a start station or equations takes station names in From and To, and marks each
  // equation between the rows it falls between (`roadStationing.ts`).
  const stationing = terrainOnly ? undefined : activeStationing()
  const named = hasStationing(stationing)
  const toChainage = (n: number) =>
    named ? resolveTypedStation(n, stationing, analysis.length, { near: range.start }).chainage : n
  const equationRows = useMemo(() => {
    if (!named) return new Map<number, string[]>()
    const at = new Map<number, string[]>()
    for (const e of stationing.equations) {
      const c = equationChainage(e, stationing)
      const before = [...rows].reverse().find((r) => r.station.chainage < c - 1e-6)
      if (!before || c > analysis.length + 1e-6) continue
      at.set(before.station.index, [
        ...(at.get(before.station.index) ?? []),
        `Station equation: ${describeStationEquation(e, stationing)}${e.description ? ` · ${e.description}` : ''}`,
      ])
    }
    return at
  }, [named, stationing, rows, analysis.length])
  const clearRange = () => setRange({ start: 0, end: null })
  const field = 'w-full min-w-0 rounded-md border bg-background px-1.5 py-1 text-base text-foreground md:text-xs'
  // In a panel the toolbar buttons join its header; only active filters take a row above the table.
  // Inside the road data schedule they join its tab row instead.
  const panelHeader = useChartHeaderControls()
  const scheduleRow = useScheduleToolbar()
  const headerControls = panelHeader ?? scheduleRow
  const popover = panelHeader
    ? ({ variant: 'ghost', buttonClassName: 'size-8', align: 'end' } as const)
    : scheduleRow
      ? ({ buttonClassName: 'size-8', align: 'end' } as const)
      : ({} as const)
  const csvName = `${
    (roadName ?? '')
      .replace(/[^a-z0-9]+/gi, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 70) || 'road'
  }-${terrainOnly ? 'profile' : 'volumes'}${every ? `-${every}m` : ''}`
  const invalidCsv = analysis.invalidInput
    ? 'Correct the invalid input first: this table leaves it out, and a CSV cannot say so'
    : undefined
  const toolbarButtons = (
    <>
      <ToolbarPopover
        {...popover}
        label="Filter stations"
        icon={<ListFilter />}
        count={Number(flagged) + Number(every > 0) + Number(narrowed)}
      >
        <div className="grid gap-2.5 p-2.5 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />
            Flagged only
          </label>
          <FormField label="Report every" hint={every ? 'Volumes are summed since the previous row.' : undefined}>
            <RoadSelect
              ariaLabel="Station table reporting interval"
              className={field}
              value={String(every)}
              onValueChange={(value) => setEvery(Number(value))}
            >
              {INTERVALS.map((v) => (
                <option key={v} value={v}>
                  {v ? `${v} m` : 'Every station'}
                </option>
              ))}
            </RoadSelect>
          </FormField>
          <div className="grid grid-cols-2 gap-2">
            {/* These commit on blur or Enter: clamping each keystroke would rewrite a half-typed number. */}
            <NumberField
              label={named ? 'From (station)' : 'From (m)'}
              aria-label="Station table range start"
              inputClassName={field}
              updateOn="commit"
              precision={1}
              min={named ? undefined : 0}
              max={named ? undefined : end}
              value={named ? stationAtChainage(range.start, stationing) : range.start}
              onValueChange={(n) => setRange((r) => ({ ...r, start: Math.max(0, Math.min(end, toChainage(n))) }))}
            />
            <NumberField
              label={named ? 'To (station)' : 'To (m)'}
              aria-label="Station table range end"
              inputClassName={field}
              updateOn="commit"
              precision={1}
              min={named ? undefined : range.start}
              max={named ? undefined : analysis.length}
              value={named ? stationAtChainage(end, stationing) : end}
              onValueChange={(n) =>
                setRange((r) => ({ ...r, end: Math.max(range.start, Math.min(analysis.length, toChainage(n))) }))
              }
            />
          </div>
        </div>
      </ToolbarPopover>
      <ToolbarPopover {...popover} label="Choose columns" icon={<Columns3 />} width={320}>
        <div className="grid max-h-96 gap-2 overflow-y-auto p-2.5 text-xs">
          <DocumentContents
            title="Columns"
            subject="the station table"
            parts={ordered.map((c) => ({
              key: c.id,
              label: c.label,
              detail: c.unit,
              help: c.title,
              state: shown(c) ? 'on' : 'off',
            }))}
            choices={COLUMN_CHOICES}
            summary={`${columns.length} of ${available.length} shown · Station and Flags stay fixed`}
            onState={(id, state) => changeChoices({ [id]: state })}
            onStates={changeChoices}
            onMove={moveColumn}
            onResetOrder={order.length ? () => changeOrder([]) : undefined}
          />
          {!terrainOnly && !analysis.engineering?.haul.enabled && (
            <p className="mt-1 whitespace-normal text-2xs text-muted-foreground">
              Borrow and waste columns appear when haul allocation is on.
            </p>
          )}
        </div>
      </ToolbarPopover>
      <ToolbarPopover {...popover} label="Download table as CSV" icon={<Download />} width={264}>
        {(close) => (
          <div className="grid gap-2 p-2.5">
            <Button
              size="sm"
              variant="outline"
              className="justify-start"
              title={
                invalidCsv ??
                `Download ${rows.length} shown rows in the visible column order, with station IDs and quality flags${terrainOnly ? '' : ' and totals for these rows'}`
              }
              disabled={!rows.length || !!analysis.invalidInput}
              onClick={() => {
                downloadText(
                  stationReportCsv(
                    analysis,
                    rows,
                    terrainOnly,
                    stationing,
                    columns.map((c) => c.id),
                  ),
                  `${csvName}-shown.csv`,
                  'text/csv;charset=utf-8',
                )
                close()
              }}
            >
              Shown rows and columns
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="justify-start"
              title={
                invalidCsv ??
                `Download all ${reported.length} rows in the selected range and reporting interval, with every column in its usual order${terrainOnly ? '' : ' and the totals'}`
              }
              disabled={!reported.length || !!analysis.invalidInput}
              onClick={() => {
                downloadText(
                  stationReportCsv(analysis, reported, terrainOnly, stationing),
                  `${csvName}.csv`,
                  'text/csv;charset=utf-8',
                )
                close()
              }}
            >
              All rows and columns
            </Button>
          </div>
        )}
      </ToolbarPopover>
    </>
  )
  const filtered = flagged || every > 0 || narrowed
  return (
    <div className="flex h-full min-h-0 flex-col">
      {headerControls ? createPortal(toolbarButtons, headerControls) : null}
      {(!headerControls || filtered) && (
        <div className="mb-2 flex min-w-0 items-center gap-1.5">
          {!headerControls && toolbarButtons}
          <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-none [scrollbar-width:none]">
            {flagged && (
              <ActiveFilterChip label="Flagged" clearLabel="Show all stations" onClear={() => setFlagged(false)} />
            )}
            {every > 0 && (
              <ActiveFilterChip
                label={`Every ${every} m`}
                clearLabel="Report every station"
                onClear={() => setEvery(0)}
              />
            )}
            {narrowed && (
              <ActiveFilterChip
                label={`${formatRoadStation(range.start)} – ${formatRoadStation(end)}`}
                clearLabel="Show the full range"
                onClear={clearRange}
              />
            )}
          </div>
        </div>
      )}
      <TableFrame ref={scroller} label="Station table" fill bordered={false}>
        <EngineeringTable data-testid="road-station-table">
          <thead>
            <tr>
              <ColumnHeader label="L-Stn" unit="m" />
              {columns.map((c) => (
                <ColumnHeader key={c.id} label={c.label} unit={c.unit} title={c.title} />
              ))}
              <ColumnHeader label="Flags" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <Fragment key={row.station.index}>
                <StationTableRow
                  row={row}
                  columns={columns}
                  terrainOnly={terrainOnly}
                  selected={active?.index === row.station.index}
                  onStation={onStation}
                />
                {equationRows.get(row.station.index)?.map((text) => (
                  <tr key={text} data-testid="road-station-equation-row">
                    <td colSpan={columns.length + 2} className="text-left font-medium text-info">
                      {text}
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
          {!terrainOnly && (
            <tfoot>
              <tr className="font-semibold">
                <td className="text-left">Cum. tot.</td>
                {columns.map((c) => (
                  <td key={c.id}>{c.sum || c.materialId ? number(columnTotal(c, totals)) : ''}</td>
                ))}
                <td className="text-left font-normal text-warning">{totalsNote(totals)}</td>
              </tr>
            </tfoot>
          )}
        </EngineeringTable>
      </TableFrame>
    </div>
  )
})

const StationTableRow = memo(function StationTableRow({
  row,
  columns,
  terrainOnly,
  selected,
  onStation,
}: {
  row: StationRow
  columns: StationColumn[]
  terrainOnly: boolean
  selected: boolean
  onStation: (value: number) => void
}) {
  const s = row.station
  const flags = terrainOnly ? s.flags : rowFlags(row)
  const partial = !terrainOnly && row.unknownM > 1e-6
  return (
    <tr aria-selected={selected}>
      <td>
        <button
          className="font-mono underline decoration-dotted"
          aria-label={`Select station ${s.chainage.toFixed(1)}`}
          onClick={() => onStation(s.chainage)}
        >
          {formatRoadStation(s.chainage)}
        </button>
      </td>
      {columns.map((c) => (
        <td
          key={c.id}
          className={partial && (c.sum || c.materialId) ? 'text-warning' : undefined}
          title={partial && (c.sum || c.materialId) ? flags[0] : undefined}
        >
          {fixed(c.value(row), c.decimals)}
        </td>
      ))}
      <td
        className="max-w-64 truncate text-left text-warning"
        title={flags.join('; ')}
        data-partial={partial || undefined}
      >
        {flags.join('; ') || '—'}
      </td>
    </tr>
  )
})
