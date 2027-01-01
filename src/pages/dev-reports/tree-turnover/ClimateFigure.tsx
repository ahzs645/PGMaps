import { ScatterPlot } from '@pgmaps/geo-toolkit/visualizations/react'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { SelectField } from '@/components/ui/form-field'
import { LegendItem } from '@/components/ui/map-panels'
import type { Analysis } from './analysis'
import { axesFrom, balanceReading, colors, gradientLabels, responseLabels } from './content'
import { annual, balance, temperature } from './display'

type Props = {
  result: Analysis
  x: string | null
  y: string | null
  change: (key: string, value: string) => void
}

export function InteriorBalance({ result }: { result: Analysis }) {
  const reading = balanceReading(result)
  if (!reading) return null
  return (
    <div className="space-y-1 text-sm leading-6 print:text-xs print:leading-4">
      <h3 className="text-base font-semibold">{reading.title}</h3>
      <p>{reading.finding}</p>
      <p className="text-muted-foreground">{reading.limits}</p>
    </div>
  )
}

export function ClimateFigure({ result, x, y, change }: Props) {
  const { gradient, response } = axesFrom(x, y)
  const series = result.regional
    .filter((group) => group.measures)
    .map(({ region }) => ({
      color: colors[region],
      points: result.intervals
        .filter((r) => r.region === region)
        .map((row) => ({
          x: row[gradient],
          y: row[response],
          row,
        })),
    }))
  const xs = result.intervals.map((r) => r[gradient])
  const low = Math.min(...xs)
  const high = Math.max(...xs)
  const pad = Math.max(1, (high - low) * 0.04)
  const top = Math.max(1, Math.ceil(Math.max(...result.intervals.map((r) => r[response])) * 1.04))
  const yTitle = responseLabels[response] + ' (% per year)'
  const xTitle = gradientLabels[gradient]
  return (
    <section aria-labelledby="climate-heading" className="min-w-0">
      <h2 id="climate-heading" className="text-xl font-semibold tracking-tight">
        Climate and time
      </h2>
      <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
        Each dot represents one census interval. A unit can appear more than once.
        {gradient === 'balance' && ' Below zero, potential evapotranspiration exceeded precipitation.'}
        {gradient === 'temperature' && ' Temperature is the day-weighted mean across full years in the interval.'}
        {gradient === 'midpoint' &&
          ' A midpoint marks the middle of two surveys. The exact year a tree died or entered the count is unknown.'}
      </p>
      <figure className="mt-4 rounded-lg border bg-card p-4 sm:p-5">
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0 lg:order-last">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <SelectField label="Compare by" value={gradient} onChange={(e) => change('x', e.target.value)}>
                <option value="balance">Water balance</option>
                <option value="temperature">Temperature</option>
                <option value="midpoint">Census midpoint</option>
              </SelectField>
              <SelectField label="Annual rate" value={response} onChange={(e) => change('y', e.target.value)}>
                {Object.entries(responseLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </SelectField>
            </div>
            <p className="mb-2 mt-4 border-t pt-4 text-xs font-medium text-muted-foreground">Regional medians</p>
            <div className="space-y-2 text-sm">
              {result.regional.map(({ region, measures }) => (
                <LegendItem
                  key={region}
                  label={region}
                  color={colors[region]}
                  active={!!measures}
                  value={
                    measures
                      ? temperature(measures.temperature) + ' · ' + balance(measures.balance) + '/yr'
                      : 'No intervals'
                  }
                />
              ))}
            </div>
          </div>
          <ChartAxisTitles y={yTitle} x={xTitle}>
            <ScatterPlot
              key={[gradient, response, result.intervals.length, low, high].join('-')}
              height={300}
              series={series}
              label={yTitle + ' by ' + xTitle}
              extent={[low - pad, high + pad, 0, top]}
              opacity={0.76}
              radius={3.8}
              xAxis={gradient === 'midpoint' ? { format: String } : undefined}
              yAxis={{ width: 34 }}
              renderTooltip={({ row }) => (
                <div className="rounded-md border bg-popover p-2.5 text-xs leading-5 text-popover-foreground shadow-sm">
                  <div className="font-semibold">
                    {row.zone} · {row.unit} · {row.start}–{row.end}
                  </div>
                  <p>
                    {responseLabels[response]} {annual(row[response])} per year
                  </p>
                  <p>
                    {temperature(row.temperature)} · {balance(row.balance)}/yr
                  </p>
                </div>
              )}
            />
          </ChartAxisTitles>
        </div>
        <figcaption className="mt-4 border-t pt-3 text-xs leading-5 text-muted-foreground">
          Drag to zoom or focus the chart and use +, − and Home. The 0.5° climate grid combines sites at different
          elevations. Climate, species and stand structure vary together, so the dots alone cannot isolate a climate
          effect.
        </figcaption>
      </figure>
      {result.interiorBalance && (
        <div className="mt-5 max-w-4xl">
          <InteriorBalance result={result} />
        </div>
      )}
    </section>
  )
}
