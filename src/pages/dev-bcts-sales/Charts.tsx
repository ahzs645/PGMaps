import { FigureMenu } from '@/components/FigureMenu'
import * as plots from '@/lib/plotExport'
import { SelectableBarChart } from '@pgmaps/geo-toolkit/visualizations/react'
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
  const bars = periods.map((p) => {
    const value = p[metric]
    const ariaLabel = `FY ${p.key} · ${number(value)} ${volume ? 'm³' : metric}`
    return {
      id: p.key,
      label: p.quarter,
      detail: `FY ${p.fiscal ?? '—'}`,
      color: quarterColor(p.quarter),
      value,
      ariaLabel,
      tooltip: [ariaLabel, p.months, volume && p.unreported ? `${p.unreported} missing volumes` : null]
        .filter(Boolean)
        .join(' · '),
    }
  })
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
        <>
          <FigureMenu
            className="flex min-h-0 flex-1 flex-col"
            build={() =>
              plots.bars(
                title + ' by quarter',
                volume ? 'm³' : count,
                bars.map((b) => b.id),
                [{ name: metric, values: bars.map((b) => b.value), colors: bars.map((b) => b.color) }],
                false,
                help,
                false,
              )
            }
          >
            <ListState empty={!periods.length && !loading} emptyLabel="No blocks in view.">
              {periods.length > 0 && (
                <SelectableBarChart
                  label={volume ? 'Volume by quarter' : 'Count by quarter'}
                  items={bars}
                  selectedId={selected || null}
                  onSelectionChange={(id) => onChange(id ?? '')}
                  formatValue={compact.format}
                />
              )}
            </ListState>
          </FigureMenu>
        </>
      )}
    </FullscreenPanel>
  )
}
