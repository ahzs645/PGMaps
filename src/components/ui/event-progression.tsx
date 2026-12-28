import { useEffect, useMemo, useRef } from 'react'
import { MapTimeline } from '@pgmaps/geo-toolkit/ui/map-timeline'
import { eventAt, eventLabel, type EventGrid } from '@/lib/geo/observationGrid'
import type { Position } from '@/lib/geo/sceneCamera'

/** Overview of dated satellite detections. The raster stays at its supplied resolution. */
export function EventProgression({
  grid,
  point,
  year,
  start,
  end,
  day,
  onChange,
  onClose,
  title,
  description,
}: {
  grid: EventGrid
  point: Position
  year: number
  start: number
  end: number
  day: number
  onChange: (day: number) => void
  onClose: () => void
  title: string
  description: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const buckets = useMemo(
    () =>
      Array.from({ length: end - start + 1 }, (_, i) => {
        const d = start + i,
          date = new Date(year, 0, d)
        return {
          key: String(d),
          label: eventLabel(year, d),
          tickLabel: eventLabel(year, d).slice(0, -5),
          periodStart: date.getDate() === 1,
          start: date,
          end: date,
        }
      }),
    [start, end, year],
  )
  const counts = useMemo(() => {
    const values = new Map<string, number>()
    for (const d of grid.days) if (d >= start && d <= end) values.set(String(d), (values.get(String(d)) ?? 0) + 1)
    return values
  }, [grid, start, end])
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    const {
      width,
      height,
      bounds: [w, s, e, n],
    } = grid
    const image = ctx.createImageData(width, height)
    for (let k = 0; k < grid.days.length; k++) {
      const d = grid.days[k]
      if (d >= start && d <= day) image.data.set(d >= day - 1 ? [255, 187, 56, 255] : [190, 69, 38, 255], k * 4)
    }
    ctx.putImageData(image, 0, 0)
    ctx.strokeStyle = 'white'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.arc(((point[0] - w) * width) / (e - w), ((n - point[1]) * height) / (n - s), 7, 0, 2 * Math.PI)
    ctx.stroke()
  }, [grid, day, start, point])
  const here = eventAt(grid, ...point)
  return (
    <section className="border-t bg-background" aria-label={title}>
      <div className="flex items-center gap-3 px-3 pt-2">
        <canvas
          ref={canvas}
          aria-label="Regional progression, white ring marks study site"
          width={grid.width}
          height={grid.height}
          className="h-24 max-sm:h-16 rounded-md bg-slate-900"
        />
        <div className="text-xs space-y-1">
          <strong>{title}</strong>
          <p>
            {here
              ? 'Site estimate · ' + eventLabel(year, here.day) + ' ± ' + here.error + ' days'
              : 'No detection for this cell'}
          </p>
          <p className="text-muted-foreground">{description}</p>
        </div>
      </div>
      <MapTimeline
        placement="inline"
        label="Event date"
        buckets={buckets}
        values={counts}
        valueLabel="new pixels"
        value={day - start}
        onValueChange={(i) => onChange(i + start)}
        onClose={onClose}
        speeds={[
          { intervalMs: 300, label: '1×' },
          { intervalMs: 120, label: '2.5×' },
        ]}
      />
    </section>
  )
}
