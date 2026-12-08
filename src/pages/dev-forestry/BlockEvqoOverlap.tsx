import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { ListHeader, ResultRow, ResultRowDetail } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { formatMeasure, formatNumber, formatPercentValue } from '@/lib/format'
import type { BlockEvqoRow, EvqoSort } from './evqoOverlap'
import type { BcSensitivityUnit } from './bcVisualInventory'
import type { TargetPolygon } from './types'
import { queryVisualInventory } from './visualInventoryQuery'
import { VISUAL_QUALITY_CLASSES, visualQualityClass } from './vqo'

// The overlay code (JSTS) loads on the first check, never with the page.
const loadOverlap = () => import('./evqoOverlap')

const SORTS: { value: EvqoSort; label: string; title: string }[] = [
  { value: 'objective', label: 'Objective', title: 'The most important objective a block lies on, Preservation first' },
  {
    value: 'share',
    label: 'Overlap %',
    title: 'The share of the block under any established objective, largest first',
  },
  { value: 'both', label: 'Both', title: 'By objective, then by the share of the block under it' },
]

type Check =
  | { status: 'idle' }
  | { status: 'reading'; done: number; total: number }
  | {
      status: 'done'
      rows: BlockEvqoRow[]
      geometries: Map<string, TargetPolygon['geometry']>
      /** The units read, by id: a share's unit is offered to adopt as the landform from here. */
      units: Map<string, BcSensitivityUnit>
      /** The loaded module's ordering, carried with the rows so render reads no ref. */
      order: Pick<Awaited<ReturnType<typeof loadOverlap>>, 'sortBlockEvqoRows' | 'evqoRowCounts'>
    }
  | { status: 'error'; message: string }

const pct = (value: number) => formatPercentValue(value, { maximumFractionDigits: value > 0 && value < 1 ? 1 : 0 })

/**
 * Step 1's *Established VQO overlap*: every block of the plan against the inventory's mapped established
 * objectives, read on the reviewer's click and sorted by objective, by share or both (`evqoOverlap.ts`).
 * A screen beside the blocks: it changes no scene, run or figure.
 */
export function BlockEvqoOverlap({
  blocks,
  selectedId,
  onSelect,
  onAdoptUnit,
  adoptedUnitIds,
}: {
  blocks: TargetPolygon[]
  selectedId: string | null
  onSelect: (id: string) => void
  /**
   * Adopts an inventory unit as a landform (`adoptCandidate`), as *Find a landform in the BC inventory* does: offered
   * under the selected block for each unit it lies on, and only ever on the reviewer's click.
   */
  onAdoptUnit?: (unit: BcSensitivityUnit) => void
  /** The units already adopted as a landform (`inventoryUnitId`). */
  adoptedUnitIds?: ReadonlySet<string>
}) {
  const [check, setCheck] = useState<Check>({ status: 'idle' })
  const [sort, setSort] = useState<EvqoSort>('both')
  const abortRef = useRef<AbortController | null>(null)
  useEffect(() => () => abortRef.current?.abort(), [])

  const run = async () => {
    abortRef.current?.abort()
    const abort = new AbortController()
    abortRef.current = abort
    const checked = blocks
    try {
      const { evqoReadAreas, readEvqoAreas, blockEvqoRows, sortBlockEvqoRows, evqoRowCounts } = await loadOverlap()
      const areas = evqoReadAreas(checked)
      setCheck({ status: 'reading', done: 0, total: areas.length })
      const outcomes = await readEvqoAreas(areas, queryVisualInventory, {
        signal: abort.signal,
        onProgress: (done, total) => {
          if (!abort.signal.aborted) setCheck({ status: 'reading', done, total })
        },
      })
      if (abort.signal.aborted) return
      setCheck({
        status: 'done',
        rows: blockEvqoRows(checked, outcomes),
        geometries: new Map(checked.map((block) => [block.id, block.geometry])),
        units: new Map(outcomes.flatMap((outcome) => outcome.read?.units ?? []).map((unit) => [unit.id, unit])),
        order: { sortBlockEvqoRows, evqoRowCounts },
      })
    } catch (error) {
      if (abort.signal.aborted) return
      setCheck({ status: 'error', message: error instanceof Error ? error.message : String(error) })
    }
  }

  // A block added, removed or reshaped since the check makes it out of date; it is never re-read unasked.
  const stale =
    check.status === 'done' &&
    (check.geometries.size !== blocks.length ||
      blocks.some((block) => check.geometries.get(block.id) !== block.geometry))
  const names = useMemo(() => new Map(blocks.map((block) => [block.id, block.name])), [blocks])

  const sorted = useMemo(
    () => (check.status === 'done' ? check.order.sortBlockEvqoRows(check.rows, sort) : []),
    [check, sort],
  )
  const counts = useMemo(() => (check.status === 'done' ? check.order.evqoRowCounts(check.rows) : null), [check])

  const reading = check.status === 'reading'
  return (
    <div className="space-y-2" data-evqo-overlap="">
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        disabled={reading || blocks.length === 0}
        onClick={() => void run()}
      >
        {reading
          ? `Reading the inventory… ${check.done} of ${check.total} areas`
          : check.status === 'done'
            ? 'Check again'
            : `Check ${formatNumber(blocks.length)} block${blocks.length === 1 ? '' : 's'}`}
      </Button>
      {check.status === 'error' && <InlineAlert tone="error">{check.message}</InlineAlert>}
      {stale && (
        <InlineAlert tone="info">The blocks have changed since this check. Check again to include them.</InlineAlert>
      )}
      {check.status === 'done' && counts && (
        <>
          <SegmentedControl
            size="sm"
            fullWidth
            label="Order blocks by"
            value={sort}
            onChange={setSort}
            options={SORTS}
          />
          <p className="text-2xs text-muted-foreground" data-evqo-counts="">
            {[
              ...VISUAL_QUALITY_CLASSES.filter((entry) => counts.byClass[entry.id]).map(
                (entry) => `${formatNumber(counts.byClass[entry.id] ?? 0)} on ${entry.code}`,
              ),
              `${formatNumber(counts.none)} on none`,
              ...(counts.notRead ? [`${formatNumber(counts.notRead)} not read`] : []),
            ].join(' · ')}
          </p>
          {counts.incomplete > 0 && (
            <InlineAlert tone="info">
              DataBC cut {counts.incomplete === 1 ? 'one read' : 'some reads'} short, so{' '}
              {formatNumber(counts.incomplete)} block{counts.incomplete === 1 ? '' : 's'} may lie on more units than
              listed.
            </InlineAlert>
          )}
          <div className="overflow-hidden rounded-md border border-border">
            <ListHeader
              count={sorted.length}
              noun={['block', 'blocks']}
              sticky={false}
              className="px-2 py-1.5 text-2xs"
            />
            <ul className="divide-y divide-border" aria-label="Blocks by established VQO">
              {sorted.map((row) => (
                <li key={row.blockId} data-evqo-row={row.blockId}>
                  <OverlapRow
                    row={row}
                    name={names.get(row.blockId) ?? row.name}
                    sort={sort}
                    selected={row.blockId === selectedId}
                    onSelect={names.has(row.blockId) ? () => onSelect(row.blockId) : undefined}
                  />
                  {onAdoptUnit && row.blockId === selectedId && row.shares.length > 0 && (
                    <ResultRowDetail className="flex flex-wrap gap-1.5">
                      {row.shares.flatMap((share) =>
                        share.unitIds.flatMap((id) => {
                          const unit = check.units.get(id)
                          if (!unit) return []
                          const adopted = adoptedUnitIds?.has(id) ?? false
                          return [
                            <Button
                              key={id}
                              type="button"
                              variant="outline"
                              size="xs"
                              title={
                                adopted
                                  ? 'Already a landform: this makes it the one assessed against'
                                  : 'Adds this inventory unit as a landform to assess against. Review the hillside from the road first: a unit the block lies on is a candidate, not the visible landform.'
                              }
                              onClick={() => onAdoptUnit(unit)}
                            >
                              {adopted ? 'Assess against' : 'Use'} VLI {unit.polygonNumber} ·{' '}
                              {visualQualityClass(share.classId).code}
                            </Button>,
                          ]
                        }),
                      )}
                    </ResultRowDetail>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  )
}

function OverlapRow({
  row,
  name,
  sort,
  selected,
  onSelect,
}: {
  row: BlockEvqoRow
  name: string
  sort: EvqoSort
  selected: boolean
  onSelect?: () => void
}) {
  const top = row.topClassId ? visualQualityClass(row.topClassId) : null
  // Measured in BC Albers with the inventory's overlays, so it can differ in the last place from the block list's
  // area, which is the run's own measure; said so beside it.
  const area = `${formatMeasure(row.blockHa, 'ha', { maximumFractionDigits: 1 })} (BC Albers)`
  const subtitle =
    row.status === 'not-read'
      ? `Not read: ${row.error ?? 'the inventory could not be reached'}`
      : row.shares.length
        ? `${row.shares
            .map(
              (share) =>
                `${visualQualityClass(share.classId).code} ${pct(share.percent)} (VLI ${share.polygonNumbers.join(', ')})`,
            )
            .join(' · ')} of ${area}`
        : `No established VQO · ${area}`
  const figure = sort === 'share' ? row.establishedPercent : row.topPercent
  return (
    <ResultRow
      className="px-2 py-2"
      selected={selected}
      onClick={onSelect}
      leading={
        <span
          className="mt-1 block h-2.5 w-2.5 rounded-sm border border-border/60"
          style={{ backgroundColor: top?.color ?? 'transparent' }}
        />
      }
      title={<span className="text-xs">{name}</span>}
      subtitle={
        <span className="whitespace-normal text-3xs leading-4">
          {subtitle}
          {row.status === 'incomplete' && ' · read cut short'}
        </span>
      }
      trailing={
        row.status === 'not-read' ? (
          <span className="text-xs font-normal text-muted-foreground">Not read</span>
        ) : top ? (
          <span className="text-xs tabular-nums">
            {sort !== 'share' && <span className="mr-1 font-semibold">{top.code}</span>}
            {pct(figure)}
          </span>
        ) : (
          <span className="text-xs font-normal text-muted-foreground">–</span>
        )
      }
    />
  )
}
