import { MarkedBarRow } from '@/components/ui/marked-bar'
import { usePrinting } from '@/components/ui/print-sheet'
import { type Analysis, type Selection } from './analysis'
import { regionalReading } from './content'
import { annual, count } from './display'
import { DownloadRegions } from './Records'

const bars = [
  { key: 'mortality', label: 'Mortality', color: '#cc7741' },
  { key: 'recruitment', label: 'Recruitment', color: '#178578' },
  { key: 'turnover', label: 'Turnover', color: '#5775a3' },
] as const

export function RegionalRates({ result, selection }: { result: Analysis; selection: Selection }) {
  const { regional } = result
  const printing = usePrinting()
  const heading = printing ? 'printed-region-heading' : 'region-heading'
  // A common baseline for every region. Leave headroom even for the small broadleaf sample.
  const max = 2.5
  return (
    <section className="break-inside-avoid" aria-labelledby={heading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={heading} className="text-xl font-semibold tracking-tight">
          Mortality and recruitment by region
        </h2>
        {!printing && <DownloadRegions result={result} selection={selection} />}
      </div>
      <p className="mt-2 max-w-4xl text-pretty text-base leading-relaxed print:text-sm">
        {regionalReading(result, selection)}
      </p>
      <div className="mt-5 grid divide-y rounded-lg border bg-card md:grid-cols-3 md:divide-x md:divide-y-0 print:mt-3 print:grid-cols-3 print:divide-x print:divide-y-0">
        {regional.map(({ region, units, intervals, firstSurvey, lastSurvey, measures }) => (
          <div key={region} className="min-w-0 p-5 print:p-3">
            <h3 className="text-lg font-semibold">{region}</h3>
            <p className="mb-4 text-xs tabular-nums text-muted-foreground">
              {count(units, 'unit')} · {count(intervals, 'interval')}
              {measures && (
                <span className="block">
                  Surveys {firstSurvey}–{lastSurvey}
                </span>
              )}
            </p>
            {measures ? (
              <ul className="space-y-3">
                {bars.map(({ key, label, color }) => (
                  <MarkedBarRow
                    key={key}
                    label={<span className="text-sm">{label}</span>}
                    figure={<span className="text-sm font-semibold">{annual(measures[key])}</span>}
                    value={measures[key]}
                    max={max}
                    color={color}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No matching intervals</p>
            )}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        All bars run from 0 to {max}% per year. Turnover averages mortality and recruitment within each interval. Its
        median can differ from the average of the two displayed medians.
      </p>
    </section>
  )
}
