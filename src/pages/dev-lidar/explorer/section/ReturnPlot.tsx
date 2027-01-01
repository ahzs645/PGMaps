import { useLayoutEffect, useMemo, useRef } from 'react'
import { ticks } from 'd3'
import { ChartViewport, SizedChart, plotBounds } from '@pgmaps/geo-toolkit/visualizations/react'
import type { SceneController } from '../useScene'
import { PlanBand } from './PlanBand'
import {
  adjustBand,
  indexReturns,
  pickReturn,
  projectedPoint,
  projection,
  sectionFrame,
  type Band,
  type Projection,
} from './projection'

interface PlotProps {
  c: SceneController
  band: Band
  plan?: boolean
  equal?: boolean
  onPick: (row: number | null) => void
}

function Axes({
  p,
  horizontalLabel,
  verticalLabel,
}: {
  p: Projection
  horizontalLabel: string
  verticalLabel: string
}) {
  const { width, height } = p
  return (
    <svg
      className="pointer-events-none absolute inset-0 overflow-visible text-[11px] tabular-nums"
      width={width}
      height={height}
      aria-hidden
    >
      {ticks(p.start, p.start + p.size, Math.min(10, Math.max(1, width / 56))).map((v) => (
        <g key={v} transform={'translate(' + (v - p.start) * p.sx + ' 0)'}>
          <path d={'M0 0V' + height} stroke="#324451" />
          <text fill="#cbd5e1" y={height + 16} textAnchor="middle">
            {v}
          </text>
        </g>
      ))}
      {ticks(p.min, p.max, Math.min(10, Math.max(1, height / 48))).map((v) => (
        <g key={v} transform={'translate(0 ' + (p.max - v) * p.sy + ')'}>
          <path d={'M0 0H' + width} stroke={v === 0 ? '#99aebc' : '#324451'} />
          <text x={-8} dy="0.32em" fill="#cbd5e1" textAnchor="end">
            {v}
          </text>
        </g>
      ))}
      <text fill="#dce8ee" transform={`translate(-34 ${height / 2}) rotate(-90)`} textAnchor="middle">
        {verticalLabel} (m)
      </text>
      <text x={width / 2} y={height + 36} fill="#dce8ee" textAnchor="middle">
        {horizontalLabel}
        {' · Vertical ×' + (p.sy / p.sx).toFixed(2)}
      </text>
    </svg>
  )
}

function Plot({ c, band, plan, equal, onPick, width, height }: PlotProps & { width: number; height: number }) {
  const { cloud, colors, selection, picked } = c
  const { positions, heightRange } = cloud
  const { east, north, offset, size } = sectionFrame(cloud, band)
  const local = { ...band, center: band.center - offset }
  const canvas = useRef<HTMLCanvasElement>(null)
  const frame = plan
    ? { width, height, top: 0, left: 0 }
    : plotBounds(width, height, 0, { left: 48, right: 20, top: 14, bottom: 47 })
  const view = plan ? 'plan' : band.axis
  const p = useMemo(
    () => projection(view, size, heightRange, frame.width, frame.height, east, north, equal),
    [view, size, heightRange, frame.width, frame.height, east, north, equal],
  )
  const ratio = Math.max(1, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2_000_000 / (p.width * p.height))))
  const dim = plan || c.s.ghost
  const context = useMemo(() => (dim ? indexReturns(p, positions, null, ratio) : null), [dim, p, positions, ratio])
  const matches = useMemo(
    () => indexReturns(p, positions, selection.rows, ratio),
    [p, positions, selection.rows, ratio],
  )

  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx || !colors) return
    const image = ctx.createImageData(matches.width, matches.height)
    const bytes = image.data
    for (let j = 0; j < matches.data.length; j++) {
      const row = matches.data[j]
      const k = j * 4
      if (row >= 0) {
        bytes[k] = colors[row * 3]
        bytes[k + 1] = colors[row * 3 + 1]
        bytes[k + 2] = colors[row * 3 + 2]
      } else {
        const behind = context?.data[j] ?? -1
        if (behind < 0) continue
        const shade = plan ? 32 + (92 * Math.max(positions[behind * 3 + 2], 0)) / Math.max(heightRange[1], 1) : 40
        bytes[k] = shade * 0.77
        bytes[k + 1] = shade
        bytes[k + 2] = shade + 12
      }
      bytes[k + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
  }, [colors, context, matches, plan, positions, heightRange])

  const marker = picked !== null && (plan || selection.visible[picked]) ? projectedPoint(p, positions, picked) : null
  const change = (section: Band) => c.filter({ section: { ...section, center: section.center + offset } })
  const inspect = (x: number, y: number) => onPick(pickReturn(matches, x, y))
  const horizontal = cloud.crs
    ? p.column === 0
      ? 'Local easting (m) · W → E'
      : 'Local northing (m) · S → N'
    : p.column === 0
      ? 'Local X (m)'
      : 'Local Y (m)'
  return (
    <div
      role="application"
      tabIndex={0}
      aria-label={plan ? 'Section plan' : cloud.local && !cloud.local.normalized ? 'Z profile' : 'Height profile'}
      aria-description={
        plan
          ? 'Arrow keys move the band. Shift and arrows resize it. Escape clears inspection.'
          : horizontal +
            ' from ' +
            p.start +
            ' to ' +
            (p.start + size) +
            ' m. ' +
            c.height.label +
            ' from ' +
            p.min +
            ' to ' +
            p.max +
            ' m. Arrow keys inspect matching returns. Home and End jump to the first and last. Escape clears inspection.'
      }
      className="absolute outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
      style={{
        left: frame.left + (frame.width - p.width) / 2,
        top: frame.top + (frame.height - p.height) / 2,
        width: p.width,
        height: p.height,
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key === 'Escape' && picked !== null) {
          e.preventDefault()
          e.stopPropagation()
          return onPick(null)
        }
        if (!plan && (e.key === 'Home' || e.key === 'End')) {
          e.preventDefault()
          if (selection.rows.length) onPick(selection.rows[e.key === 'Home' ? 0 : selection.rows.length - 1])
          return
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        const delta = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1
        if (plan) {
          change(
            e.shiftKey
              ? { ...local, width: Math.min(size, Math.max(0.5, band.width + delta * 0.5)) }
              : adjustBand(local, 'move', local.center + delta * 0.5, size),
          )
        } else {
          const rows = selection.rows
          const index = picked === null ? -1 : rows.indexOf(picked)
          if (!rows.length) return
          const next = index < 0 ? (delta > 0 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
          onPick(rows[next])
        }
      }}
    >
      {!plan && <Axes p={p} horizontalLabel={horizontal} verticalLabel={c.height.label} />}
      <canvas
        aria-hidden
        ref={canvas}
        width={matches.width}
        height={matches.height}
        className="absolute inset-0 size-full cursor-crosshair"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          inspect(e.clientX - rect.left, e.clientY - rect.top)
        }}
      />
      {plan && <PlanBand band={local} size={size} localAxes={!cloud.crs} onChange={change} onPick={inspect} />}
      {marker && (
        <>
          {!plan && (
            <span
              className="pointer-events-none absolute inset-y-0 border-l border-dashed border-white/70"
              style={{ left: marker.x }}
            />
          )}
          <span
            className="pointer-events-none absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-rose-500/80 ring-2 ring-slate-950"
            style={{ left: marker.x, top: marker.y }}
          />
        </>
      )}
    </div>
  )
}

export function ReturnPlot(props: PlotProps) {
  return (
    <ChartViewport
      className={
        props.plan
          ? 'relative aspect-square w-full overflow-hidden rounded-md bg-[#0b1821]'
          : 'relative min-h-[218px] flex-1'
      }
    >
      {(height) => (
        <div className="absolute inset-0">
          <SizedChart height={height}>{(width) => <Plot {...props} width={width} height={height} />}</SizedChart>
        </div>
      )}
    </ChartViewport>
  )
}
