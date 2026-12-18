import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'

import type { Inventory } from './inventory'
import { searches, type Search } from './recovery'
import { reviewRow } from './reports'
import { fmt, Readouts } from './Results'

// Frozen plot replay in scripts/lidar/hybrid/check_recovery.py, 2 m / 3 m.
const checks: Record<Search, [number, number, number, number]> = {
  fine: [777, 364, 295, 38.9],
  lower: [197, 33, 26, 29.7],
  combined: [846, 376, 308, 38.9],
  relaxed: [1391, 603, 493, 43.0],
  shoulders: [642, 249, 216, 35.5],
}

export function ReviewPanel({
  data,
  method,
  change,
  selected,
  clear,
  show,
}: {
  data: Inventory
  method: Search
  change: (m: Search) => void
  selected: string
  clear: () => void
  show: (mode: string) => void
}) {
  const dots = data.review[method]
  if (!dots)
    return <p className="text-xs">This search needs measured canopy heights. Choose a BC example or local LiDAR.</p>
  const found = dots.find((p) => p.key === selected)
  const cell = data.cells.find((c) => c.id === (found?.cell ?? selected) || c.trees.some((t) => t.key === selected))
  const base = cell?.trees.find((t) => t.key === selected)
  const row = found ? reviewRow(found, method) : null
  const original = data.cells.reduce((n, c) => n + c.trees.length, 0)
  const count = data.property?.values.stems
  const [proposed, matched, rotated, f1] = checks[method]
  return (
    <div className="space-y-2 text-xs">
      <SelectField label="Search method" value={method} onChange={(e) => change(e.target.value as Search)}>
        {Object.entries(searches)
          .filter(([key]) => data.review[key as Search])
          .map(([key, title]) => (
            <option key={key} value={key}>
              {title}
            </option>
          ))}
      </SelectField>
      <div className="flex flex-wrap gap-1">
        {(
          [
            ['review', 'All dots'],
            ['extra', 'New only'],
            ['photos', 'Imagery'],
            ['beforeAfter', 'Compare'],
          ] as const
        ).map(([key, name]) => (
          <Button key={key} size="sm" variant="outline" onClick={() => show(key)}>
            {name}
          </Button>
        ))}
      </div>
      <div className="rounded-md border p-2 tabular-nums" aria-live="polite">
        <Readouts
          row={{
            'Original crowns': fmt(original, 0),
            'To review': fmt(dots.length, 0),
            'Hybrid stems': fmt(count, 0),
            'All dots': fmt(original + dots.length, 0),
          }}
        />
        {cell && (
          <div className="mt-2 space-y-1 border-t pt-2">
            <div className="flex items-center justify-between">
              <strong>
                {selected} {selected !== cell.id && ' · ' + cell.id}
              </strong>
              <Button variant="ghost" size="sm" onClick={clear}>
                Clear selection
              </Button>
            </div>
            {found && row && (
              <>
                <p className="font-medium">
                  {found.evidence} · {fmt(found.h)} m · unverified
                </p>
                <p>
                  {found.evidence === 'Shoulder'
                    ? found.support + ' lower neighbours in the 1 m canopy grid'
                    : found.support + ' supporting half-metre pixels · ' + found.above + ' with a higher layer'}
                </p>
                <p>
                  {fmt(Number(row.lat), 6)}° N, {fmt(-Number(row.lon), 6)}° W
                </p>
              </>
            )}
            {base && <p>Original crown · {fmt(base.h)} m</p>}
            <p>
              Cell · {cell.trees.length} original · {dots.filter((p) => p.cell === cell.id).length} to review ·{' '}
              {fmt(cell.summary?.values.stems, 1)} hybrid
            </p>
          </div>
        )}
      </div>
      {method === 'shoulders' ? (
        <p>
          {!data.s.echoes && 'Only the canopy grid is available. '}
          The 1 m grid shows a local shoulder. A branch can produce the same shape.
        </p>
      ) : (
        <p>
          {fmt(data.s.echoes?.returns, 0)} returns in the buffered tile.{' '}
          {method === 'relaxed'
            ? 'Three supporting pixels and 1.5 m separation allow more branches.'
            : 'Five supporting pixels and at least 2 m separation.'}
        </p>
      )}
      <p>
        Each cell limits new dots to the whole stems left in its hybrid estimate. Counts overlap. Review dots stay out
        of all inventory totals.
      </p>
      <p>Click a dot to check its evidence. Imagery is for visual review and can be from a different year.</p>
      <details className="rounded-md border p-2">
        <summary className="cursor-pointer font-medium">Field check · 43 separate BC plots</summary>
        <p className="mt-2">
          With this search, {matched} of {fmt(proposed, 0)} new dots matched a remaining field tree within 2 m
          horizontally and 3 m in height. Overall F1 rose from 29.5% to {f1.toFixed(1)}%.
        </p>
        <p className="mt-1">
          Rotating the new dots around each plot still gave about {rotated} matches on average. Nearby stems and
          branches can explain a match. These results cannot confirm tree identity here.
        </p>
      </details>
    </div>
  )
}
