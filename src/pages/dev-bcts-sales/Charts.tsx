import { useState } from 'react'
import { FullscreenPanel } from '@/components/ui/fullscreen-panel'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ListState } from '@/components/ui/result-list'
import { byPeriod, number, quarterColor } from './data'

type Metric = 'licences' | 'blocks' | 'volume'
interface ChartProps {
  periods: ReturnType<typeof byPeriod>
  selected: string
  onChange: (key: string) => void
  loading: boolean
  volume?: boolean
}

const compact = new Intl.NumberFormat('en-CA', { notation: 'compact', maximumFractionDigits: 2 })

export function QuarterChart({ periods, selected, onChange, loading, volume }: ChartProps) {
  const [count, setCount] = useState<'licences' | 'blocks'>('licences')
  const metric: Metric = volume ? 'volume' : count
  const max = Math.max(...periods.map((p) => p[metric] ?? 0), 1)
  const title = volume ? 'Volume (m³)' : 'Count'
  const help = volume
    ? 'Sum of reported block volumes in cubic metres. Missing volumes are excluded.'
    : 'Licences count distinct timber sale licence IDs in each fiscal quarter. One licence may cover several blocks.'
  return (
    <FullscreenPanel
      compact
      title={title}
      className="flex min-h-0 flex-1 flex-col p-2.5"
      loading={loading}
      help={
        <>
          {help} Select a bar to filter the map and block list. Select it again to clear. Both charts retain all
          quarters in view.
        </>
      }
      actions={
        !volume && (
          <SegmentedControl
            size="sm"
            label="Count by"
            value={count}
            onChange={setCount}
            options={[
              { value: 'licences', label: 'Licences' },
              { value: 'blocks', label: 'Blocks' },
            ]}
          />
        )
      }
    >
      {() => (
        <ListState empty={!periods.length && !loading} emptyLabel="No blocks in view.">
          {periods.length > 0 && (
            <div className="flex min-h-0 flex-1 flex-col overflow-x-auto">
              <div
                className="relative mx-auto flex min-h-32 w-full max-w-3xl flex-1 items-stretch gap-1 pt-2"
                style={{ minWidth: periods.length * 58 }}
              >
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-1 bottom-12 top-7 flex flex-col justify-between"
                >
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className={i === 4 ? 'border-b' : 'border-b border-dashed border-border/70'} />
                  ))}
                </div>
                {periods.map((p) => {
                  const value = p[metric]
                  const active = selected === p.key
                  const label = `FY ${p.key} · ${number(value)} ${volume ? 'm³' : metric}`
                  return (
                    <button
                      key={p.key}
                      type="button"
                      aria-label={label}
                      title={[label, p.months, volume && p.unreported ? `${p.unreported} missing volumes` : null]
                        .filter(Boolean)
                        .join(' · ')}
                      aria-pressed={active}
                      onClick={() => onChange(active ? '' : p.key)}
                      className="group relative flex min-w-0 flex-1 flex-col items-center rounded-md pt-5 text-xs hover:bg-muted/50 focus-visible:outline-ring aria-pressed:bg-accent"
                    >
                      <span className="flex w-full flex-1 items-end justify-center">
                        <span
                          className="relative w-[60%] max-w-24 rounded-t transition-opacity group-hover:opacity-100"
                          style={{
                            height: `${(100 * (value ?? 0)) / max}%`,
                            backgroundColor: quarterColor(p.quarter),
                            opacity: selected && !active ? 0.35 : 1,
                          }}
                        >
                          <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap font-semibold tabular-nums">
                            {value == null ? '—' : compact.format(value)}
                          </span>
                        </span>
                      </span>
                      <span className="flex h-12 flex-col justify-center">
                        <strong>{p.quarter}</strong>
                        <span className="text-[11px] text-muted-foreground">FY {p.fiscal ?? '—'}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </ListState>
      )}
    </FullscreenPanel>
  )
}
