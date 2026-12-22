import { useMemo, useState, type PointerEvent } from 'react'
import { analysisArtwork, profileCursor, svgDataUrl, type Panels, type FigureFormat } from '@/lib/reportFigure'
import { InlineAlert } from '@/components/ui/map-panels'
import { FigureMenu } from './FigureMenu'

interface Props {
  figure: Panels
  value?: number
  onSelect: (x: number) => void
  onLeave?: () => void
  fileName?: (format: FigureFormat) => string
}

/** A small subscriber owns the cursor. Keep the geometry and calculations stable during scrubbing. */
export function LinkedProfile({ figure, value, onSelect, onLeave, fileName }: Props) {
  const [local, setLocal] = useState<number>()
  const ready = useMemo(() => {
    try {
      const { svg, width, height, plots } = analysisArtwork(figure)
      const lines = figure.panels.flatMap((p) => p.series.map((s) => ({ unit: p.unit, ...s })))
      const stations = lines[0].points.map((p) => p.x)
      if (lines.some((l) => l.points.length !== stations.length || l.points.some((p, i) => p.x !== stations[i])))
        throw Error('The profiles need the same stations.')
      return {
        width,
        height,
        plots,
        stations,
        lines,
        cursor: profileCursor(stations, plots[0]),
        image: svgDataUrl(svg),
      }
    } catch (e) {
      return { error: String(e) }
    }
  }, [figure])
  if (!ready.cursor) return <InlineAlert tone="error">{ready.error}</InlineAlert>
  const { width, height, plots, stations, lines, cursor, image } = ready
  const index = cursor.nearest(value ?? local ?? stations[0])
  const x = stations[index]
  const marker = cursor.position(x)
  const readout = [
    lines[0].points[index].note ?? x.toFixed(1) + ' m',
    ...lines.map((s) => {
      const y = s.points[index].y
      return s.name + ' ' + (y === null ? 'unknown' : y.toFixed(2) + ' ' + s.unit)
    }),
  ].join(' · ')
  function select(i: number) {
    if (value === undefined) setLocal(stations[i])
    onSelect(stations[i])
  }
  function pick(e: PointerEvent<SVGSVGElement>) {
    if (e.button > 0) return
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width) select(cursor.at(((e.clientX - box.left) * width) / box.width))
  }
  return (
    <div className="min-w-0 space-y-2">
      <FigureMenu build={() => figure} fileName={fileName}>
        <svg
          role="slider"
          tabIndex={0}
          aria-label={figure.options.title}
          aria-valuemin={stations[0]}
          aria-valuemax={stations[stations.length - 1]}
          aria-valuenow={x}
          aria-valuetext={readout}
          viewBox={`0 0 ${width} ${height}`}
          className="block w-full cursor-crosshair touch-pan-y outline-none"
          onPointerDown={pick}
          onPointerMove={(e) => {
            if (e.buttons === 1 || (onLeave && e.pointerType === 'mouse')) pick(e)
          }}
          onPointerLeave={onLeave}
          onBlur={onLeave}
          onPointerCancel={onLeave}
          onKeyDown={(e) => {
            const next = cursor.move(index, e.key)
            if (next !== undefined) {
              e.preventDefault()
              e.stopPropagation()
              select(next)
            }
          }}
        >
          <image href={image} width={width} height={height} />
          {plots.map((p) => (
            <line key={p.top} x1={marker} x2={marker} y1={p.top} y2={p.bottom} stroke="#991b1b" strokeWidth={3} />
          ))}
        </svg>
      </FigureMenu>
      <p className="text-xs tabular-nums">{readout}</p>
      <p className="text-2xs text-muted-foreground">
        Drag or use the arrow keys to inspect samples. The file includes the full profile.
      </p>
    </div>
  )
}
