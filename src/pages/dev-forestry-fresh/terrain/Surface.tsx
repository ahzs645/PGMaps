import { useLayoutEffect, useMemo, useRef } from 'react'
import { interpolateYlGnBu } from 'd3'
import { colorRamp, colorRampCss } from '@pgmaps/geo-toolkit/scales'
import type { Movement, Position, TerrainData, TerrainRun } from './profile'

const ramp = colorRampCss(colorRamp('ylgnbu')!.colors, true)
const WIDTH = 520
const HEIGHT = 360

/** Fixed oblique plot of the Quesnel DEM. The raster samples are at pixel centres. */
function groundPlot({ x, y, z, n }: TerrainData['crop']) {
  const low = Math.min(...z)
  const high = Math.max(...z)
  const height = (i: number, j: number) => z[j * n + i]
  const project = (i: number, j: number, h: number): Position => [
    WIDTH / 2 + ((i - j) * 230) / n,
    72 + ((i + j) * 130) / n - (h - low) * 7,
  ]
  const onGround = ([east, north]: Position, h?: number) => {
    const i = east - x,
      j = y - north
    return project(i, j, h ?? height(Math.floor(i), Math.floor(j)))
  }
  const path = (points: Position[], elevations?: number[]) =>
    points.map((p, i) => onGround(p, elevations?.[i]).join(',')).join(' ')
  const grid = z.map((h, index) => project((index % n) + 0.5, Math.floor(index / n) + 0.5, h))
  function paint(ctx: CanvasRenderingContext2D) {
    ctx.setTransform(2, 0, 0, 2, 0, 0)
    ctx.clearRect(0, 0, WIDTH, HEIGHT)
    ctx.lineWidth = 0.7
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i
        const mean = (z[a] + z[a + 1] + z[a + n + 1] + z[a + n]) / 4
        const colour = interpolateYlGnBu(1 - (mean - low) / (high - low || 1))
        ctx.beginPath()
        ctx.moveTo(...grid[a])
        ctx.lineTo(...grid[a + 1])
        ctx.lineTo(...grid[a + 1 + n])
        ctx.lineTo(...grid[a + n])
        ctx.closePath()
        ctx.fillStyle = ctx.strokeStyle = colour
        ctx.fill()
        ctx.stroke()
      }
    }
  }
  return { low, high, paint, onGround, path }
}

export function Surface({ data, run, leg }: { data: TerrainData; run: TerrainRun; leg: Movement }) {
  const plot = useMemo(() => groundPlot(data.crop), [data.crop])
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (ctx) plot.paint(ctx)
  }, [plot])
  const [x, y] = plot.onGround([run.x, run.y], run.landing_m)
  const route = plot.path(leg.path, leg.elevations_m)
  return (
    <figure className="space-y-2">
      <div className="relative rounded-md bg-muted/30">
        <canvas ref={canvas} width={2 * WIDTH} height={2 * HEIGHT} className="block w-full" aria-hidden="true" />
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label="Quesnel ground surface with the selected skidder leg highlighted"
          className="absolute inset-0 h-full w-full"
          fill="none"
        >
          <g fill="currentColor" fontSize="15" fontWeight="600">
            <path d="M 24 55 L 59 35" stroke="currentColor" strokeWidth="2" />
            <path d="M 59 35 L 45 36 L 51 46 Z" />
            <text x="64" y="36">
              Grid N
            </text>
          </g>
          {data.cells.map((cell) => (
            <g key={cell.id} stroke="#163631" strokeDasharray="4 3" opacity=".55">
              {cell.shape.flat().map((ring, i) => (
                <polygon key={i} points={plot.path(ring)} />
              ))}
            </g>
          ))}
          {run.traces
            .filter((t) => t.type === 'travel_empty')
            .map((t) => (
              <polyline key={t.start_s} points={plot.path(t.path, t.elevations_m)} stroke="#fff" strokeWidth="2" />
            ))}
          <polyline points={route} stroke="#1e282e" strokeWidth="7" strokeLinejoin="round" />
          <polyline points={route} stroke="#ff9b46" strokeWidth="4" strokeLinejoin="round" />
          {leg.path.map((p, i) => {
            const [cx, cy] = plot.onGround(p, leg.elevations_m[i])
            return <circle key={i} cx={cx} cy={cy} r="4" fill="#ff9b46" stroke="#1e282e" />
          })}
          <rect x={x - 7} y={y - 7} width="14" height="14" fill="#17292c" stroke="white" strokeWidth="2" />
        </svg>
      </div>
      <figcaption className="space-y-2 text-xs text-muted-foreground">
        <div className="flex items-center gap-2 tabular-nums">
          {plot.low.toFixed(1)} m
          <span className="h-2 flex-1 rounded-sm" style={{ background: ramp }} />
          {plot.high.toFixed(1)} m
        </div>
        <p>
          The square marks the landing. Orange highlights the selected leg and white shows the other routes. Dashed
          lines outline the seven inventory cells. Height is exaggerated.
        </p>
      </figcaption>
    </figure>
  )
}
