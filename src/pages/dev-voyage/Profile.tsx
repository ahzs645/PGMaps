import { useMemo, useState } from 'react'
import { Timeline } from '../../../vendor/graph-kit/src/interactive/Timeline'
import { plotBounds } from '../../../vendor/graph-kit/src/interactive/geometry'
import { KeyValueRows } from '@/components/ui/map-panels'
import { MapTooltipCard } from '@/components/ui/map-tooltip-card'
import { contact, series, voyageProfile } from './profileData'
import { clock, DURATION, type Frame } from './voyage'

interface ProfileProps {
  width: number
  height: number
  frame: Frame
  draught: number
  visible: string[]
  seek: (time: number) => void
}

const insets = { left: 36, top: 10, right: 10, bottom: 24 }
const xAxis = { format: (value: number) => value + 's' }
const yAxis = { format: (value: number) => value + ' m' }
const axisStyle = { stroke: 'hsl(var(--muted-foreground))', fontFamily: 'inherit' }
const contactBand = [{ id: 'contact', from: null, to: 0, color: 'hsl(var(--danger))', opacity: 0.14 }]

export function Profile({ width, height, frame, draught, visible, seek }: ProfileProps) {
  const [hover, setHover] = useState<number | null>(null)
  const { rows, nearest, yDomain } = useMemo(() => voyageProfile(draught), [draught])
  const active = useMemo(() => series.filter((item) => visible.includes(item.id)), [visible])
  const plot = plotBounds(width, height, 0, insets)
  const cursor = nearest(frame.time)
  const preview = hover === null ? null : rows[nearest(hover)]
  const timeText = [
    clock(frame.time),
    ...active.map((item) => item.label + ' ' + rows[cursor][item.id].toFixed(1) + ' m'),
  ].join(', ')

  return (
    <>
      <Timeline
        label="Clearance, charted depth and water level in metres by clip time"
        width={width}
        height={height}
        insets={insets}
        series={active}
        rows={rows}
        xAxis={xAxis}
        yAxis={yAxis}
        axisStyle={axisStyle}
        verticalGrid={false}
        yDomain={yDomain}
        references={contact}
        bands={yDomain[0] < 0 ? contactBand : undefined}
        cursor={cursor}
        markers={preview ? [{ id: 'preview', x: preview.x, color: axisStyle.stroke }] : undefined}
        interactive={false}
        readout={false}
      />
      {!active.length && (
        <span className="absolute inset-x-0 top-1/3 bg-card p-1 text-center text-xs text-muted-foreground">
          Select a line to show it.
        </span>
      )}
      {/* One native seek control for mouse, touch and keyboard. Hovering previews
          a separate marker without moving the video cursor or pausing playback. */}
      <input
        className="absolute top-0 h-full cursor-crosshair appearance-none opacity-0"
        style={{ left: plot.left, width: plot.width }}
        type="range"
        min={0}
        max={DURATION}
        step={0.1}
        value={frame.time}
        aria-label="Seek on clearance chart"
        aria-valuetext={timeText}
        onChange={(event) => seek(event.target.valueAsNumber)}
        onPointerMove={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          setHover(Math.round(((event.clientX - rect.left) * DURATION * 10) / rect.width) / 10)
        }}
        onPointerLeave={() => setHover(null)}
        onPointerCancel={() => setHover(null)}
      />
      {preview && (
        <MapTooltipCard
          role="tooltip"
          className="absolute top-0 z-10 w-36 px-2 py-1 shadow-sm"
          style={preview.x > DURATION / 2 ? { left: plot.left } : { right: 0 }}
        >
          <strong>{clock(preview.x)}</strong>
          <KeyValueRows
            className="space-y-0"
            rows={active.map((item) => ({
              label: item.label,
              value: preview[item.id].toFixed(1) + ' m',
            }))}
          />
        </MapTooltipCard>
      )}
    </>
  )
}
