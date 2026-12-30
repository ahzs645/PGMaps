import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CollapsibleSection, MapGradientLegendItem } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { dateLabel } from '../time'
import { CHANGE_COLORS, cloudChange, precedingScan, readChange } from './change'
import { MotionPanel } from './MotionPanel'

interface Props {
  current: SatelliteGrid | null
  previous: SatelliteGrid | null
  live: boolean
}

const signed = new Intl.NumberFormat('en-CA', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})
function distance(metres: number, delta = false) {
  if (!Number.isFinite(metres)) return '—'
  return (delta ? signed.format(metres / 1000) : (metres / 1000).toFixed(1)) + ' km'
}

/** This inset always compares full, unfiltered retrievals in the fixed
 * satellite footprint. Rotating or slicing the 3D scene leaves it unchanged. */
export function CloudChangePanel({ current, previous, live }: Props) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'change' | 'motion'>('change')
  const [cursor, setCursor] = useState<{ footprint: string; x: number; y: number }>()
  const canvas = useRef<HTMLCanvasElement>(null)
  const reading = useId()
  const image = useMemo(
    () => (open && current && previous ? cloudChange(current, previous) : null),
    [open, current, previous],
  )
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (ctx && image) ctx.putImageData(new ImageData(image.rgba, ctx.canvas.width, ctx.canvas.height), 0, 0)
  }, [image, mode])
  if (!current) return null
  const { width, height, site, bounds } = current
  const paired = previous && precedingScan(current, previous)
  const footprint = [site, width, height, ...bounds].join()
  const { x, y } = cursor?.footprint === footprint ? cursor : { x: Math.floor(width / 2), y: Math.floor(height / 2) }
  const point = paired ? readChange(current, previous, x, y) : null
  function select(col: number, row: number) {
    setCursor({
      footprint,
      x: Math.max(0, Math.min(width - 1, Math.floor(col))),
      y: Math.max(0, Math.min(height - 1, Math.floor(row))),
    })
  }
  return (
    <CollapsibleSection
      label="Cloud-top change"
      summary={paired ? '10 min' : live ? 'Needs two scans' : 'First scan'}
      summaryWhenCollapsedOnly
      open={open}
      onOpenChange={setOpen}
      className="rounded-md border bg-transparent"
      contentClassName="space-y-2 px-3 pb-3 text-[11px] leading-4 text-muted-foreground"
    >
      {open && (
        <SegmentedControl
          label="Cloud-top comparison"
          size="sm"
          variant="solid"
          options={[
            { value: 'change', label: 'Height change' },
            { value: 'motion', label: 'Pattern motion' },
          ]}
          value={mode}
          onChange={setMode}
        />
      )}
      {open &&
        (!image || !previous || !point ? (
          <p>
            {live
              ? 'View two scans 10 minutes apart in order over the same area. This comparison uses only scans already loaded.'
              : 'Advance one frame on the timeline to compare with the previous scan.'}
          </p>
        ) : !image.paired ? (
          <p>No grid cells have valid cloud tops in both scans.</p>
        ) : (
          <>
            <div className="flex flex-wrap justify-between gap-x-1 tabular-nums">
              <span className="text-foreground">
                {dateLabel(Date.parse(previous.time), 'utc', 'short')} →{' '}
                {dateLabel(
                  Date.parse(current.time),
                  'utc',
                  previous.time.slice(0, 10) === current.time.slice(0, 10) ? 'hour' : 'short',
                )}{' '}
                UTC
              </span>
              <span>{((image.paired * 100) / (width * height)).toFixed(1)}% paired cells</span>
            </div>
            {mode === 'motion' ? (
              <MotionPanel current={current} previous={previous} />
            ) : (
              <>
                <div className="relative mx-auto" style={{ maxWidth: Math.max(100, (190 * width) / height) }}>
                  <canvas
                    ref={canvas}
                    width={width}
                    height={height}
                    role="button"
                    tabIndex={0}
                    aria-label="Inspect cloud-top change. North is up. Use arrow keys to move, Shift for ten cells, Enter to centre."
                    aria-describedby={reading}
                    className="block max-h-[190px] min-h-[64px] w-full cursor-crosshair rounded ring-1 ring-border [image-rendering:pixelated]"
                    style={{ background: 'repeating-linear-gradient(135deg,#06101c 0 3px,#182335 3px 5px)' }}
                    onClick={(event) => {
                      const box = event.currentTarget.getBoundingClientRect()
                      if (!event.detail) return setCursor(undefined)
                      select(
                        ((event.clientX - box.left) * width) / box.width,
                        ((event.clientY - box.top) * height) / box.height,
                      )
                    }}
                    onKeyDown={(event) => {
                      const step = event.shiftKey ? 10 : 1
                      if (event.key === 'Enter' || event.key === ' ') setCursor(undefined)
                      else if (event.key === 'ArrowLeft') select(x - step, y)
                      else if (event.key === 'ArrowRight') select(x + step, y)
                      else if (event.key === 'ArrowUp') select(x, y - step)
                      else if (event.key === 'ArrowDown') select(x, y + step)
                      else return
                      event.preventDefault()
                      event.stopPropagation()
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white ring-1 ring-black"
                    style={{ left: ((x + 0.5) * 100) / width + '%', top: ((y + 0.5) * 100) / height + '%' }}
                  />
                </div>
                <div className="relative">
                  <MapGradientLegendItem colors={CHANGE_COLORS} minLabel="≤ −3 km" maxLabel="≥ +3 km" />
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 text-xs">0</span>
                </div>
                <div id={reading} role="status" aria-atomic="true" className="space-y-1 tabular-nums">
                  <p className="text-center">
                    {Math.abs(point.lat).toFixed(2)}°{point.lat < 0 ? 'S' : 'N'} · {Math.abs(point.lng).toFixed(2)}°
                    {point.lng < 0 ? 'W' : 'E'} · Tops above sea level
                  </p>
                  <StatGroup
                    className="[&_dd]:text-xs"
                    items={[
                      { label: 'Earlier', value: distance(point.before) },
                      { label: 'Current', value: distance(point.after) },
                      {
                        label: 'Change',
                        value: distance(point.delta, true),
                        valueClassName: 'text-[var(--ws-accent)]',
                      },
                    ]}
                  />
                </div>
                <p>Tap or use arrow keys to inspect the full grid, north up. Stripes mark missing pairs.</p>
                <p>
                  Differences at a fixed location can reflect passing clouds, different layers or retrieval error. They
                  do not measure storm motion.
                </p>
              </>
            )}
          </>
        ))}
    </CollapsibleSection>
  )
}
