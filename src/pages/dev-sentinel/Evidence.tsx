import { typeColors, types } from './canlad'
import { useState } from 'react'
import { CalendarDays, Download, Flame, Trees } from 'lucide-react'
import { SidebarSection } from '@/components/ui/map-panels'
import { StatGroup } from '@/components/ui/stat-group'
import { Button } from '@/components/ui/button'
import { downloadText } from '@/lib/download'
import { classify, labels, monthKey, months, summarize, summerNbr, years, type Cover, type Sample } from './analysis'
import type { History } from './bcHistory'
import { nbrScale, observation, swatches } from './display'
import type { Point } from './examples'

const coverOrder: Cover[] = ['bare', 'mixed', 'green', 'unknown']
export function CoverKey() {
  return (
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
      {coverOrder.map((k) => (
        <span key={k} className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm" style={{ background: swatches[k] }} />
          {labels[k]}
        </span>
      ))}
    </div>
  )
}

export function SoilSummary({ samples, period }: { samples: Sample[]; period: number[] }) {
  const summary = summarize(samples, period)
  const { days, usable, greenShare, winterGreen, winterUsable } = summary
  const total = Object.values(days).reduce((a, b) => a + b, 0)
  const enough = usable >= 6 * period.length
  return (
    <div className="space-y-3">
      <StatGroup
        columns={3}
        size="sm"
        items={[
          {
            label: 'Green share',
            value: greenShare !== null ? Math.round(greenShare) + '%' : '—',
            valueClassName: 'text-emerald-700 dark:text-emerald-400',
          },
          {
            label: 'Possibly bare',
            value: enough ? '≈ ' + Math.round(days.bare / period.length) + ' d' : '—',
            valueClassName: 'text-orange-700 dark:text-orange-300',
          },
          { label: 'Unknown', value: Math.round(days.unknown / period.length) + ' d' },
        ]}
      />
      <div className="flex h-2 overflow-hidden rounded-sm" aria-hidden>
        {coverOrder.map((k) => (
          <span key={k} style={{ width: (100 * days[k]) / total + '%', backgroundColor: swatches[k] }} />
        ))}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {usable} of {period.length * 12} months usable. Green share counts only those months.{' '}
        {enough ? 'Days per year assume each scene represents its month.' : 'Too few months for a bare-days estimate.'}
      </p>
      <p className="text-xs leading-relaxed">
        <strong>Winter green</strong> ·{' '}
        {winterUsable ? winterGreen + ' of ' + winterUsable + ' usable Dec–Feb months.' : 'No usable Dec–Feb scenes.'}{' '}
        Winter crops, pasture and weeds can look alike.
      </p>
    </div>
  )
}

export function Records({ history }: { history: History }) {
  const year = new Date().getUTCFullYear()
  return (
    <div className="space-y-3 text-xs leading-relaxed">
      {(['fire', 'harvest'] as const).map((kind) => {
        const result = history[kind]
        const Icon = kind === 'fire' ? Flame : Trees
        const name = kind === 'fire' ? 'Fire' : 'Harvest'
        return (
          <div key={kind} className="flex items-start gap-2">
            <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              {result.error ? (
                <p>
                  {name} · {result.error}
                </p>
              ) : !result.events.length ? (
                <p>{name} · No matching record</p>
              ) : (
                result.events.map((e) => (
                  <div key={e.id} className="mb-1 last:mb-0">
                    <strong className="text-sm">
                      {e.basis} · {e.year ?? 'Year unknown'}
                    </strong>
                    {e.year !== null && (
                      <span>
                        {' '}
                        · {year - e.year} {year - e.year === 1 ? 'year' : 'years'} ago
                      </span>
                    )}
                    <div className="text-muted-foreground">
                      {e.id}
                      {e.source && ' · ' + e.source}
                    </div>
                  </div>
                ))
              )}
              {result.truncated && <p>Partial results. More records may exist.</p>}
            </div>
          </div>
        )
      })}
      <div className="text-muted-foreground">
        Calendar years to {year}. A perimeter can include unaffected ground. Records may be incomplete.
      </div>
    </div>
  )
}

export function ForestWindows({ annual }: { annual: number[][] }) {
  return (
    <SidebarSection title="Change around the pin" subtitle="CanLaD · 30 m cells in a 150 m square">
      <div className="flex justify-between gap-2">
        {annual.map((cells, i) => {
          const fire = cells.filter((c) => c === 1).length
          const cut = cells.filter((c) => c === 2).length
          const title =
            years[i] +
            ' · ' +
            fire +
            ' fire, ' +
            cut +
            ' harvest, ' +
            (25 - fire - cut) +
            ' no detection. Centre · ' +
            types[cells[12]]
          return (
            <div key={i} className="flex-1 text-center text-[11px] tabular-nums">
              <div className="mb-1 grid aspect-square grid-cols-5 gap-px" role="img" title={title} aria-label={title}>
                {cells.map((code, j) => (
                  <span
                    key={j}
                    className={j === 12 ? 'ring-1 ring-foreground z-10' : ''}
                    style={{ background: code ? typeColors[code] : '#c6cdd2' }}
                  />
                ))}
              </div>
              {years[i]}
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-3 text-[11px]">
        {['No detection', 'Fire', 'Harvest'].map((label, i) => (
          <span key={label} className="flex items-center gap-1">
            <span className="size-2.5 rounded-sm" style={{ background: i ? typeColors[i] : '#c6cdd2' }} />
            {label}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        The outline marks the pin. In 2023, {annual[2].filter(Boolean).length} of 25 cells show{' '}
        {annual[2].includes(1) ? 'fire' : 'harvest or clearing'}. The larger map shows the latest detection since 1985.
      </p>
    </SidebarSection>
  )
}

export function ForestSummary({ samples, period }: { samples: Sample[]; period: number[] }) {
  const summers = period.map((y) => summerNbr(samples, y))
  return (
    <div className="mt-3 space-y-2 border-t pt-3 text-xs">
      <h3 className="font-semibold">Summer burn ratio · June–August</h3>
      <div className="flex gap-1">
        {period.map((year, i) => {
          const v = summers[i]
          return (
            <div key={year} className="flex-1 text-center tabular-nums">
              <div className="mb-1 h-1.5 rounded-sm" style={{ background: nbrScale.colorForValue(v) }} />
              <div className="text-muted-foreground">{year}</div>
              <strong>{v === null ? '—' : v.toFixed(2)}</strong>
            </div>
          )
        })}
      </div>
      <p className="leading-relaxed text-muted-foreground">
        A drop in NBR can reflect canopy loss or dryness. Regrowth can raise it before trees recover. Each median needs
        two clear dates.
      </p>
    </div>
  )
}

interface CalendarProps {
  samples: Sample[]
  period: number[]
  point: Point
  forest: boolean
  site: string
  onFocusMonth?: (month: string | null) => void
}

function exportCsv({ samples, forest, point, site, period }: CalendarProps) {
  const columns = [
    'site',
    'longitude',
    'latitude',
    'month',
    'date',
    'scene',
    'usable_cells',
    'total_cells',
    'ndvi',
    'nbr',
    'nbr2',
    'field_screen',
  ]
  const rows = period.flatMap((y) =>
    months.map((_, i) => {
      const key = monthKey(y, i)
      const sample = samples.find((s) => s.date.startsWith(key))
      return [
        site,
        ...point,
        key,
        sample?.date,
        sample?.id,
        sample?.clear,
        sample?.total,
        sample?.ndvi,
        sample?.nbr,
        sample?.nbr2,
        forest ? '' : labels[classify(sample)],
      ]
    }),
  )
  downloadText(
    [columns, ...rows].map((r) => r.join(',')).join('\n'),
    'sentinel-' + site + '.csv',
    'text/csv;charset=utf-8',
  )
}

export function Calendar(props: CalendarProps) {
  const { samples, period, forest, onFocusMonth } = props
  const [selected, setSelected] = useState<string | null>(null)
  const active =
    selected ||
    samples
      .filter((s) => period.includes(Number(s.date.slice(0, 4))) && s.ndvi !== null)
      .at(-1)
      ?.date.slice(0, 7) ||
    monthKey(period[0], 0)
  const sample = samples.find((s) => s.date.slice(0, 7) === active)
  const byMonth = new Map(samples.map((s) => [s.date.slice(0, 7), s]))
  return (
    <SidebarSection
      title="Monthly observations"
      icon={CalendarDays}
      actions={
        <Button size="sm" variant="ghost" className="px-2" onClick={() => exportCsv(props)}>
          <Download />
          CSV
        </Button>
      }
    >
      <div className="grid grid-cols-[2.4rem_repeat(12,minmax(0,1fr))] items-center gap-[3px] text-center text-[11px] font-medium tabular-nums">
        <span />
        {months.map((m) => (
          <span key={m} className="text-muted-foreground">
            {m[0]}
          </span>
        ))}
        {period.map((y) => (
          <div className="contents" key={y}>
            <span className="text-left">{y}</span>
            {months.map((m, i) => {
              const key = monthKey(y, i)
              const { color, label } = observation(byMonth.get(key), forest)
              const title = m + ' ' + y + ' · ' + label
              return (
                <button
                  key={key}
                  title={title}
                  aria-label={title}
                  aria-pressed={selected === key}
                  onClick={() => {
                    const next = selected === key ? null : key
                    setSelected(next)
                    onFocusMonth?.(next)
                  }}
                  className="relative h-6 rounded-[4px] transition hover:brightness-110 focus-visible:z-10 focus-visible:outline focus-visible:outline-2 aria-pressed:z-10 aria-pressed:ring-2 aria-pressed:ring-foreground aria-pressed:ring-offset-1 aria-pressed:ring-offset-background sm:h-7"
                  style={{ backgroundColor: color }}
                >
                  {label === labels.unknown && <span className="text-slate-700">–</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="mt-3">
        {forest ? (
          <div className="flex items-center gap-2 text-[11px]">
            <span>Low NBR</span>
            <div className="flex flex-1 overflow-hidden rounded-sm">
              {nbrScale.colors.map((c) => (
                <span key={c} className="h-2 flex-1" style={{ background: c }} />
              ))}
            </div>
            <span>High NBR</span>
            <span className="ml-1">– Unknown</span>
          </div>
        ) : (
          <CoverKey />
        )}
      </div>
      <div className="mt-3 space-y-1.5 rounded-lg bg-muted/60 p-3 text-xs" aria-live="polite">
        {sample ? (
          <>
            <p className="flex flex-wrap items-center justify-between gap-1">
              <strong>
                {sample.date} · {observation(sample, forest).label}
              </strong>
              <span>
                {sample.clear}/{sample.total} cells
              </span>
            </p>
            {sample.ndvi === null ? (
              <p>Too few valid land cells. Snow, cloud, shadow, water or reflectance checks can hide the surface.</p>
            ) : (
              <p className="flex flex-wrap justify-between gap-1 tabular-nums">
                {(['ndvi', 'nbr', 'nbr2'] as const).map((k) => (
                  <span key={k}>
                    {k.toUpperCase()} <strong>{sample[k]?.toFixed(4)}</strong>
                  </span>
                ))}
              </p>
            )}
            <p className="break-all text-[11px] text-muted-foreground">{sample.id}</p>
          </>
        ) : (
          <p>{active} · No sample returned.</p>
        )}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {onFocusMonth ? 'Select a month to map it. Select it again to return.' : 'Select a month to inspect its scene.'}
      </p>
    </SidebarSection>
  )
}
