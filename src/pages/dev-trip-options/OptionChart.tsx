/** What the options cost against how much they give: all of them as points, and the cheapest for each amount as bars. */
import { ScatterPlot } from '@pgmaps/geo-toolkit/visualizations/react'
import { useMemo } from 'react'
import { CartesianChart } from '@/components/CartesianChart'
import { shown } from '@/lib/tripOptions/currency'
import { optionName } from '@/lib/tripOptions/edits'
import { leastFor } from '@/lib/tripOptions/mix'
import type { DecisionNeed, TripDecision, TripOptions } from '@/lib/tripOptions/model'
import type { OptionPrice } from '@/lib/tripOptions/resolve'
import { amountOf, needAmount, tripFacts } from '@/lib/tripOptions/rules'

const COLOURS = { short: '#94a3b8', enough: '#257de0', open: '#f47230' }
const TICKS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
/** Where "Unlimited" stands: so many times the most that has an end. */
const BEYOND = 2.5

/** The need whose amount the options are set against, when enough of them say how much they give. */
export function chartedNeed({ needs, options }: TripDecision): DecisionNeed | undefined {
  return needs?.find(
    ({ id, amount }) =>
      amount !== undefined &&
      options.filter(({ gives }) => gives?.[id] !== undefined && typeof gives[id] !== 'boolean').length > 4,
  )
}

export function OptionChart({
  trip,
  decision,
  need,
  rows,
  focused,
  onFocus,
}: {
  trip: TripOptions
  decision: TripDecision
  need: DecisionNeed
  rows: OptionPrice[]
  focused: string | null
  onFocus: (id: string | null) => void
}) {
  const wanted = needAmount(trip, need) ?? 0
  const unit = need.unit ? ` ${need.unit}` : ''
  const { points, ticks, edge, low } = useMemo(() => {
    const facts = tripFacts(trip)
    const held = rows.flatMap((row) => {
      const given = row.option.gives?.[need.id]
      if (given === undefined || typeof given === 'boolean') return []
      return [{ row, has: given === 'unlimited' ? Infinity : amountOf(given, facts) }]
    })
    const ends = held.flatMap(({ has }) => (has > 0 && has < Infinity ? [has] : []))
    const [least, most] = [Math.min(wanted || 1, ...ends), Math.max(wanted || 1, ...ends)]
    const edge = Math.log10(most * BEYOND)
    return {
      edge,
      low: Math.log10(least * 0.8),
      points: held.flatMap(({ row, has }) =>
        has > 0 ? [{ x: has === Infinity ? edge : Math.log10(has), y: row.own, row, has }] : [],
      ),
      ticks: [...TICKS.filter((tick) => tick >= least * 0.8 && tick <= most).map(Math.log10), edge],
    }
  }, [trip, rows, need.id, wanted])
  const least = useMemo(() => {
    const priced = new Map(rows.map(({ option, own }) => [option.id, own]))
    return leastFor(
      trip,
      decision,
      need.id,
      ({ id }) => priced.get(id),
      rows.map(({ option }) => option),
    )
  }, [trip, decision, need.id, rows])
  const ownOf = (id: string) => rows.find(({ option }) => option.id === id)?.own ?? 0
  const amount = (has: number) =>
    has === Infinity ? 'Unlimited' : `${Number(has.toFixed(1)).toLocaleString('en-CA')}${unit}`
  if (!points.length) return <p className="text-sm text-muted-foreground">None of these says how much it gives.</p>
  const top = Math.max(...points.map(({ y }) => y)) || 1
  const is = (kind: keyof typeof COLOURS) =>
    points.filter(({ row, has }) =>
      row.option.id === focused ? kind === 'open' : kind === (has >= wanted - 1e-9 ? 'enough' : 'short'),
    )
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <section aria-label="Cheapest for each amount" className="min-w-0 space-y-2">
        <h4 className="text-sm font-semibold">The least you pay for at least so much</h4>
        <CartesianChart
          label="The lowest price for each amount"
          horizontal
          height={64 + least.length * 38}
          labels={least.map(({ label, option }) => `${label}: ${option.title}`)}
          series={[
            {
              id: 'price',
              kind: 'bar',
              label: 'For everyone',
              color: COLOURS.enough,
              values: least.map(({ option }) => ownOf(option.id)),
            },
          ]}
          formatValue={(value) => shown(trip, value)}
          formatTick={(value) => shown(trip, value)}
          selectedIndex={least.findIndex(({ option }) => option.id === focused)}
          onSelect={(index) => onFocus(least[index]?.option.id ?? null)}
        />
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {least.map(({ label, option }) => (
            <li key={label}>
              <button
                type="button"
                aria-pressed={option.id === focused}
                className="rounded-md border px-2 py-1 text-left hover:bg-muted aria-pressed:border-primary"
                onClick={() => onFocus(option.id === focused ? null : option.id)}
              >
                <span className="font-medium">{label}</span>{' '}
                <span className="tabular-nums text-muted-foreground">{shown(trip, ownOf(option.id))}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Price against amount" className="min-w-0 space-y-2">
        <h4 className="text-sm font-semibold">
          All {points.length}, price against {need.label.toLowerCase()}
        </h4>
        <ScatterPlot
          height={320}
          label={`Price for everyone against ${need.label.toLowerCase()}`}
          series={(['short', 'enough', 'open'] as const).map((kind) => ({ color: COLOURS[kind], points: is(kind) }))}
          extent={[low, edge + 0.08, 0, top * 1.05]}
          radius={5}
          hitRadius={14}
          opacity={0.75}
          xAxis={{
            label: `${need.label}, for the whole trip`,
            ticks,
            format: (value) => (Math.abs(value - edge) < 1e-6 ? 'No limit' : String(Math.round(10 ** value))),
          }}
          yAxis={{ label: 'For everyone', width: 76, format: (value) => shown(trip, Math.round(value)) }}
          renderTooltip={({ row, has }) => (
            <div className="max-w-64 rounded-md border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-sm">
              <div className="font-medium">{optionName(row.option)}</div>
              <div>
                {amount(has)}, {shown(trip, row.own)}
              </div>
            </div>
          )}
        />
        <p className="text-xs text-muted-foreground">
          Grey is less than the {amount(wanted)} each of you needs. Amounts grow tenfold along the scale.
        </p>
      </section>
    </div>
  )
}
