import { useState } from 'react'
import { CalculationTable } from '@/components/ui/calculation-results'
import { StatGroup } from '@/components/ui/stat-group'
import { bandsFor, type Rules } from './methods'
import { footprintName, type Plan } from '../plan'
import type { Comparison } from './compare'

type Side = Comparison['after']
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const ha = (n: number) => format.format(n) + ' ha'
const colour = ['#217b74', '#5268b0', '#a25913', '#963867', '#727984']
const path = (rings: number[][][]) =>
  rings.map((r) => 'M' + r.map(([x, y]) => [x, -y].join(',')).join('L') + 'Z').join('')

function Drawing({ plan, data, view, labels }: { plan: Plan; data: Side; view: string; labels: string[] }) {
  const [pick, setPick] = useState(0)
  const selected = data.drawn?.[pick]
  if (!data.drawn || !data.drawn.length) return null
  return (
    <div className="space-y-1">
      <svg
        viewBox={view}
        role="group"
        aria-label="Patch outlines and original young forest"
        className="h-28 w-full rounded-md border bg-muted/40"
      >
        {data.drawn.map((p, i) => (
          <g
            key={i}
            role="button"
            tabIndex={0}
            aria-label={`Patch ${i + 1} · ${ha(p.ha)}`}
            onClick={() => setPick(i)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setPick(i)
              }
            }}
            className="cursor-pointer"
            fillRule="evenodd"
            fill={colour[p.band]}
          >
            <path
              d={path(p.outline)}
              fillOpacity={0.18}
              stroke={colour[p.band]}
              vectorEffect="non-scaling-stroke"
              strokeWidth={pick === i ? 2 : 1}
            />
            <path d={path(p.original)} fillOpacity={pick === i ? 0.94 : 0.65} />
          </g>
        ))}
      </svg>
      {selected && (
        <p className="text-2xs text-muted-foreground">
          Patch {pick + 1} · {labels[selected.band]} · {ha(selected.ha)} counted · {ha(selected.whole)} for size
          <span className="block break-words font-medium text-foreground">
            {selected.ids
              .slice(0, 5)
              .map((id) => footprintName(plan, id))
              .join(' + ')}
            {selected.ids.length > 5 && ` + ${selected.ids.length - 5} more`}
          </span>
        </p>
      )}
    </div>
  )
}

export function Results({
  plan,
  result,
  reference,
  trial,
}: {
  plan: Plan
  result: Comparison
  reference: Rules
  trial: Rules
}) {
  const { before, after, changed } = result
  const left = bandsFor(reference),
    right = bandsFor(trial)
  const equal = left.join() === right.join()
  const rows = right.map((label, i) => ({ label, prior: left[i], a: before.totals[i], b: after.totals[i], i }))
  const areaShare = (n: number, total: number) =>
    total ? `${format.format(n)} · ${((100 * n) / total).toFixed(1)}%` : '—'
  const points = [before, after].flatMap((d) => d.drawn?.flatMap((p) => p.outline.flat()) ?? [])
  const x = points.map((p) => p[0]),
    y = points.map((p) => -p[1])
  const w = Math.max(...x) - Math.min(...x),
    h = Math.max(...y) - Math.min(...y)
  const pad = Math.max(w, h) * 0.055
  const view = [Math.min(...x) - pad, Math.min(...y) - pad, w + pad * 2, h + pad * 2].join(' ')
  return (
    <div className="space-y-3" data-testid="patch-lab-result" aria-live="polite">
      <StatGroup
        variant="tiles"
        size="sm"
        columns={3}
        items={[
          { label: 'Patches', value: before.number + ' → ' + after.number },
          { label: 'Young forest', value: ha(after.total), note: `Reference · ${ha(before.total)}` },
          { label: 'Changed class', value: changed === null ? '—' : ha(changed), tone: 'primary' },
        ]}
      />
      {changed === null && (
        <p className="text-xs">
          The {result.same ? 'class definitions' : 'eligible footprints'} differ. Compare each distribution separately.
        </p>
      )}
      {before.drawn && after.drawn && points.length > 0 ? (
        <div>
          <div className="grid grid-cols-2 gap-3">
            {[before, after].map((d, i) => (
              <div key={i} className="min-w-0 space-y-1">
                <div className="text-xs font-semibold">{i ? 'Trial' : 'Reference'}</div>
                {d.number ? (
                  <Drawing plan={plan} data={d} labels={i ? right : left} view={view} />
                ) : (
                  <p className="text-xs">No young area</p>
                )}
              </div>
            ))}
          </div>
          <p className="mt-1 text-2xs text-muted-foreground">
            Select a patch to inspect it. Solid areas show original footprints. Pale fills show connections. Outlines
            include any area beyond the reporting unit.
          </p>
        </div>
      ) : points.length || before.number || after.number ? (
        <p className="text-xs">
          These shapes are too detailed for the diagram. All vertices were used in the calculation.
        </p>
      ) : (
        <p className="text-xs">No young area in this year. Shares are undefined.</p>
      )}
      <CalculationTable
        caption="Hectares and share of young forest"
        rows={rows}
        rowKey={(row) => row.i}
        columns={[
          {
            label: equal ? 'Patch size' : 'Reference size',
            render: (r) => (
              <span className="inline-flex items-center gap-1">
                <span className="size-2 shrink-0 rounded-full" style={{ background: colour[r.i] }} />
                {r.prior}
              </span>
            ),
          },
          { label: 'Reference', render: (r) => areaShare(r.a, before.total) },
          ...(equal ? [] : [{ label: 'Trial size', render: (r: (typeof rows)[number]) => r.label }]),
          { label: 'Trial', render: (r) => areaShare(r.b, after.total) },
          ...(equal
            ? [
                {
                  label: 'Δ ha',
                  render: (r: (typeof rows)[number]) => format.format(Math.abs(r.b - r.a) < 0.005 ? 0 : r.b - r.a),
                },
              ]
            : []),
        ]}
      />
      <div className="space-y-1.5 rounded-md bg-muted/50 p-3 text-xs">
        <h4 className="font-semibold">Trial merge sequence</h4>
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {after.trace.map((step, i) => (
            <div key={i}>
              <div className="text-2xs text-muted-foreground">{step.label}</div>
              <strong>{step.count}</strong>
            </div>
          ))}
        </div>
        <p className="text-2xs text-muted-foreground">
          Patch counts include neighbours outside the unit until the final tally. The largest trial patch contributing
          to the unit measures {after.number ? ha(after.largest) : '—'}.
        </p>
      </div>
    </div>
  )
}
