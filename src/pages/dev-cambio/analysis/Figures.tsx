import { LiveLine, Point } from '@/lib/chartMarks'
import { FigureMenu } from '@/components/FigureMenu'
import { panelsFigure } from '@/lib/analysisFigures'
import { useEffect, useRef } from 'react'
import {
  cellCenter,
  type LocalPoint,
  type screenInfrastructure,
  type annualPeakFrequency,
} from '@pgmaps/geo-toolkit/hydrology-analysis'
import { formatNumber } from '@/lib/format'
import type { Study, drainage } from './model'

export const fmt = (n: number, digits = 2) => formatNumber(n, { maximumFractionDigits: digits })
type Frequency = ReturnType<typeof annualPeakFrequency>
export function FrequencyPlot({ fit, period }: { fit: Frequency; period: number }) {
  const { empirical, estimates } = fit
  const max =
    Math.max(empirical[0].dischargeM3s, ...estimates.map((e) => e.upperM3s), ...estimates.map((e) => e.dischargeM3s)) *
    1.05
  const x = (years: number) => 60 + (406 * Math.log(years)) / Math.log(Math.max(200, fit.n + 1))
  const y = (q: number) => 255 - (220 * Math.max(q, 0)) / max
  const points = (key: 'dischargeM3s' | 'upperM3s' | 'lowerM3s', reverse = false) =>
    (reverse ? [...estimates].reverse() : estimates).map((e) => [x(e.years), y(e[key])].join(',')).join(' ')
  return (
    <figure className="rounded-lg border bg-background p-3">
      <figcaption className="text-sm font-medium">Instantaneous peak flow · m³/s</figcaption>

      <FigureMenu
        build={() =>
          panelsFigure(
            'Annual peak flow',
            'Return period (years)',
            [
              {
                label: 'Instantaneous peak',
                unit: 'm³/s',
                series: [
                  {
                    name: 'Gumbel',
                    band: '90% resampling interval',
                    points: estimates
                      .map((e) => ({ x: e.years, y: e.dischargeM3s, range: [e.lowerM3s, e.upperM3s] as const }))
                      .sort((a, b) => a.x - b.x),
                  },
                  {
                    name: 'Observed',
                    marksOnly: true,
                    points: empirical.map((e) => ({ x: e.years, y: e.dischargeM3s })).sort((a, b) => a.x - b.x),
                  },
                ],
              },
            ],
            { marker: period },
            'Return periods are shown on a linear scale.',
          )
        }
      >
        <svg
          viewBox="0 0 500 312"
          className="w-full text-muted-foreground"
          role="img"
          aria-label="Annual maxima at empirical return periods, with Gumbel estimates and a 90 percent resampling band"
        >
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <g key={f}>
              <line x1={60} x2={466} y1={y(max * f)} y2={y(max * f)} stroke="currentColor" opacity=".18" />
              <text x={54} y={y(max * f) + 4} textAnchor="end" fill="currentColor" fontSize="11">
                {fmt(max * f, 1)}
              </text>
            </g>
          ))}
          {estimates.map((e) => (
            <text key={e.years} x={x(e.years)} y="277" fontSize="12" textAnchor="middle" fill="currentColor">
              {e.years}
            </text>
          ))}
          <polygon points={points('upperM3s') + ' ' + points('lowerM3s', true)} fill="#14b8a6" opacity=".22" />
          <LiveLine
            points={estimates.map((e) => ({ x: x(e.years), y: y(e.dischargeM3s) }))}
            stroke="#0d9488"
            strokeWidth={2.8}
          />
          {empirical.map((p) => (
            <Point key={p.years} cx={x(p.years)} cy={y(p.dischargeM3s)} r="3.1" fill="currentColor" opacity=".74" />
          ))}
          <line x1={x(period)} x2={x(period)} y1="32" y2="255" stroke="#d97706" strokeDasharray="4 4" />
          <text x="267" y="304" textAnchor="middle" fill="currentColor" fontSize="12">
            Return period in years · log scale
          </text>
        </svg>
      </FigureMenu>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Dots show annual peaks ranked by size. The teal line joins Gumbel estimates. Shading spans the 5th to 95th
        percentiles of 500 resamples. The dashed line marks the selected period.
      </p>
    </figure>
  )
}

interface DiagramProps {
  study: Study
  network: ReturnType<typeof drainage>
  basin: Uint8Array
  outlet: number
  depth?: Float64Array
  exposure: ReturnType<typeof screenInfrastructure>
  activeAsset?: string
  onPick?: (i: number, precise: boolean) => void
  accumulation: boolean
}

function draw(canvas: HTMLCanvasElement, options: DiagramProps) {
  const {
    study,
    network: { flow, lines },
    basin,
    outlet,
    depth,
    exposure,
    activeAsset,
    accumulation,
  } = options
  const { width: w, height: h, elevationM: z, cellM } = study.grid
  const factor = Math.min(12, Math.max(2, Math.ceil(1000 / Math.max(w, h))))
  canvas.width = w * factor
  canvas.height = h * factor
  const ctx = canvas.getContext('2d')!
  ctx.scale(factor, factor)
  const maxZ = flow.sequence.reduce((m, i) => Math.max(m, z[i]), -Infinity)
  const minZ = flow.sequence.reduce((m, i) => Math.min(m, z[i]), Infinity)
  const maxA = flow.sequence.reduce((m, i) => Math.max(m, flow.areaM2[i]), 0)
  for (let i = 0; i < z.length; i++) {
    const col = i % w,
      row = Math.floor(i / w)
    if (flow.next[i] === -2) continue
    const hill = (z[i] - minZ) / Math.max(0.01, maxZ - minZ)
    const grade =
      (z[col < w - 1 ? i + 1 : i] - z[col ? i - 1 : i] + z[row < h - 1 ? i + w : i] - z[row ? i - w : i]) / (2 * cellM)
    const shade = Math.min(10, Math.max(-10, (grade || 0) * 28))
    ctx.fillStyle = accumulation
      ? 'hsl(196 55% ' +
        (96 - (67 * Math.log(flow.areaM2[i] / (cellM * cellM))) / Math.log(Math.max(2, maxA / (cellM * cellM)))) +
        '%)'
      : 'hsl(' + (89 - 48 * hill) + ' 24% ' + (93 - 25 * hill + shade) + '%)'
    ctx.fillRect(col, row, 1, 1)
    if (depth?.[i]) {
      ctx.fillStyle =
        'hsl(' + (181 + Math.min(1, depth[i] / 3) * 34) + ' 73% ' + (76 - 41 * Math.min(1, depth[i] / 3)) + '%)'
      ctx.fillRect(col, row, 1, 1)
    } else if (!depth && basin[i]) {
      ctx.fillStyle = 'rgba(13,148,136,.16)'
      ctx.fillRect(col, row, 1, 1)
    }
  }
  const px = w / 580
  if (!depth) {
    ctx.beginPath()
    for (let i = 0; i < basin.length; i++) {
      if (!basin[i]) continue
      const x = i % w,
        y = Math.floor(i / w)
      if (!x || !basin[i - 1]) {
        ctx.moveTo(x, y)
        ctx.lineTo(x, y + 1)
      }
      if (x === w - 1 || !basin[i + 1]) {
        ctx.moveTo(x + 1, y)
        ctx.lineTo(x + 1, y + 1)
      }
      if (!basin[i - w]) {
        ctx.moveTo(x, y)
        ctx.lineTo(x + 1, y)
      }
      if (!basin[i + w]) {
        ctx.moveTo(x, y + 1)
        ctx.lineTo(x + 1, y + 1)
      }
    }
    ctx.lineWidth = 1.7 * px
    ctx.strokeStyle = '#087b68'
    ctx.stroke()
  }
  function stroke(path: readonly LocalPoint[], color: string, width: number) {
    ctx.beginPath()
    path.forEach(([x, y], k) => (k ? ctx.lineTo(x / cellM, y / cellM) : ctx.moveTo(x / cellM, y / cellM)))
    ctx.lineWidth = px * width
    ctx.strokeStyle = color
    ctx.stroke()
  }
  function dot([x, y]: LocalPoint, color: string, r: number) {
    ctx.beginPath()
    ctx.arc(x / cellM, y / cellM, r * px, 0, 2 * Math.PI)
    ctx.fillStyle = color
    ctx.fill()
    ctx.strokeStyle = 'white'
    ctx.lineWidth = px * 1.7
    ctx.stroke()
  }
  if (!depth)
    for (const l of lines)
      stroke(
        l.cells.map((i) => cellCenter(study.grid, i)),
        '#036989',
        0.7 + l.order * 1.05,
      )
  for (const asset of study.assets) {
    const active = activeAsset === asset.id
    const color = active ? '#bb4e11' : '#273648'
    if (asset.path.length === 1) dot(asset.path[0], color, active ? 8 : 6)
    else {
      stroke(asset.path, '#ffffff', active ? 6 : 4)
      stroke(asset.path, color, active ? 4 : 2)
    }
  }
  for (const asset of exposure) for (const p of asset.crossings) dot(p, '#d96420', 5)
  if (!depth) dot(cellCenter(flow.grid, outlet), '#0e766a', 8)
}

export function Diagram(props: DiagramProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (ref.current) draw(ref.current, props)
  }, [props])
  const { width, height } = props.study.grid
  const { onPick } = props
  const select = (x: number, y: number, precise = false) => {
    const i = y * width + x
    if (x >= 0 && y >= 0 && props.network.flow.next[i] !== -2) onPick?.(i, precise)
  }
  return (
    <figure className="space-y-2">
      <canvas
        ref={ref}
        style={{ width: '100%', maxWidth: (52 * width) / height + 'vh' }}
        className={
          'block max-h-[52vh] max-w-full rounded-lg border bg-muted mx-auto ' +
          (onPick ? 'cursor-crosshair outline-none focus-visible:border-foreground' : '')
        }
        aria-label={
          onPick
            ? 'Choose watershed outlet on the drainage grid'
            : props.depth
              ? 'Connected water depths across the reach'
              : 'Drainage grid and channel intersections'
        }
        role={onPick ? 'button' : 'img'}
        tabIndex={onPick ? 0 : undefined}
        onKeyDown={(event) => {
          if (!onPick) return
          const dir: Record<string, number[]> = {
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
          }
          const change = dir[event.key]
          if (!change) return
          event.preventDefault()
          select(
            Math.max(0, Math.min(width - 1, (props.outlet % width) + change[0])),
            Math.max(0, Math.min(height - 1, Math.floor(props.outlet / width) + change[1])),
            true,
          )
        }}
        onClick={(event) => {
          if (!onPick) return
          const box = event.currentTarget.getBoundingClientRect()
          select(
            Math.min(width - 1, Math.floor(((event.clientX - box.left) / box.width) * width)),
            Math.min(height - 1, Math.floor(((event.clientY - box.top) / box.height) * height)),
          )
        }}
      />
      <figcaption className="space-y-1 text-xs leading-relaxed text-muted-foreground">
        {props.depth ? (
          <div className="flex items-center gap-2">
            <span>0 m</span>
            <span className="h-2 flex-1 rounded bg-gradient-to-r from-cyan-200 via-sky-500 to-blue-800" />
            <span>3+ m depth</span>
          </div>
        ) : (
          <p>
            Blue channels · Teal watershed and outlet
            {props.accumulation ? ' · Darker blue means more contributing area (log scale)' : ''}
          </p>
        )}
        {props.study.assets.length > 0 && (
          <p>Dark lines and dots mark assets. Orange circles mark channel intersections.</p>
        )}
        <p>
          {width} × {height} cells · {fmt(props.study.grid.cellM)} m each ·{' '}
          {fmt((width * props.study.grid.cellM) / 1000, 2)} km across
        </p>
      </figcaption>
    </figure>
  )
}
