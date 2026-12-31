import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { useState } from 'react'
import { ArrowUp, Wind } from 'lucide-react'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { clock, HEIGHTS, windAt, type Height, type Sample } from './weather'

type Props = { height: Height; setHeight: (v: Height) => void }
const heights = HEIGHTS.map((h) => ({ value: String(h), label: h + ' m' + (h === 20 ? '*' : '') }))
export function HeightControl({ height, setHeight }: Props) {
  return (
    <SegmentedControl
      label="Wind height"
      size="sm"
      options={heights}
      value={String(height)}
      onChange={(v) => setHeight(Number(v) as Height)}
    />
  )
}

export function WindPanel({
  sample,
  start,
  end,
  hour,
  setHour,
  height,
  setHeight,
}: Props & {
  sample: Sample
  start: number
  end: number
  hour: number
  setHour: (v: number) => void
}) {
  const [unit, setUnit] = useState('km/h')
  return (
    <SidebarSection
      icon={Wind}
      title="Wind by height"
      className="space-y-3"
      actions={
        <SegmentedControl
          label="Wind table units"
          size="sm"
          options={[
            { value: 'km/h', label: 'km/h' },
            { value: 'm/s', label: 'm/s' },
          ]}
          value={unit}
          onChange={setUnit}
        />
      }
    >
      <HeightControl height={height} setHeight={setHeight} />
      <p className="text-xs text-muted-foreground">
        Metres above ground. Arrows point downwind. *20 m is an estimate from 10 and 80 m. Choose a cell to change map
        height and time. Forecast heights do not indicate permitted altitudes.
      </p>
      <TableFrame>
        <EngineeringTable compact rowHeaders className="w-full table-fixed text-xs tabular-nums">
          <thead>
            <tr>
              <th scope="col">PT</th>
              {HEIGHTS.map((h) => (
                <th className="py-1" scope="col" key={h}>
                  {h} m{h === 20 ? '*' : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sample.hourly.time.slice(start, end).map((t, i) => (
              <tr key={t} className={'border-t ' + (hour === i + start ? 'bg-sky-500/10' : '')}>
                <th scope="row" className="font-medium">
                  {clock(t)}
                </th>
                {HEIGHTS.map((h) => {
                  const { speed, from } = windAt(sample, i + start, h)
                  const label = speed === null ? '—' : (speed * (unit === 'km/h' ? 3.6 : 1)).toFixed(1)
                  const title =
                    clock(t) +
                    ' · ' +
                    h +
                    ' m · ' +
                    label +
                    ' ' +
                    unit +
                    (from !== null && speed ? ' from ' + Math.round(from) + '°' : '')
                  return (
                    <td key={h}>
                      <button
                        title={title}
                        aria-label={title}
                        aria-pressed={hour === i + start && height === h}
                        onClick={() => {
                          setHour(i + start)
                          setHeight(h)
                        }}
                        className="flex w-full flex-col items-center gap-1 rounded py-1.5 hover:bg-muted aria-pressed:bg-sky-700 aria-pressed:text-white"
                      >
                        {from !== null && speed ? (
                          <ArrowUp size={15} style={{ transform: 'rotate(' + (from + 180) + 'deg)' }} />
                        ) : (
                          <span className="h-[15px]" />
                        )}
                        {label}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </EngineeringTable>
      </TableFrame>
      <a className="text-xs underline" href="https://open-meteo.com/" target="_blank" rel="noreferrer">
        Open-Meteo
      </a>
    </SidebarSection>
  )
}
