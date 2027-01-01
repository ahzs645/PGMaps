import { memo, useId, useRef, useState } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useElementSize } from '@/hooks/useElementSize'
import { TILE_SIZE_M } from '../../tileMetrics'
import { centre, coordinateText, lonLat, type Site, type Surface, type Point } from './site'

export const SurfaceCells = memo(function SurfaceCells({ surface }: { surface: NonNullable<Surface> }) {
  return (
    <g shapeRendering="crispEdges" aria-hidden="true">
      {Array.from(surface.paths, ([color, path]) => (
        <path key={color} d={path} fill={color} />
      ))}
    </g>
  )
})

function scaleStep(target: number) {
  const base = 10 ** Math.floor(Math.log10(target))
  return (target >= base * 5 ? 5 : target >= base * 2 ? 2 : 1) * base
}

const INSET_SIZE = { width: 320, height: 200 }

export function SiteMap({ site, surface, wide = false }: { site: Site; surface: Surface; wide?: boolean }) {
  const clip = useId()
  const svg = useRef<SVGSVGElement>(null)
  const measured = useElementSize(wide ? svg : null, {
    initial: INSET_SIZE,
    accept: ({ width, height }) => width > 0 && height > 0,
  })
  const { width, height } = wide ? measured : INSET_SIZE
  const [w, s, e, n] = site.bounds
  const [xmin, ymin, xmax, ymax] = site.pointBounds ?? site.bounds
  const [cx, cy] = centre(site.bounds)
  const localFrame = !site.crs
  const detail = site.tiles?.find((t) => t.id === site.detail)
  const span = Math.max(e - w, n - s, 1)
  const [zoom, setZoom] = useState(1)
  const [[x, y], setCentre] = useState<Point>([cx, cy])
  const start = useRef<{ screen: Point; projected: Point } | null>(null)
  const k = (Math.max(24, Math.min(width - 104, height - 48)) / span) * zoom
  const u = (east: number) => width / 2 + (east - x) * k
  const v = (north: number) => height / 2 - 2 - (north - y) * k
  const coordinates = localFrame ? null : lonLat([x, y], site.crs)
  const step = scaleStep(65 / k)
  const interval = site.tiles?.length ? TILE_SIZE_M : scaleStep(60 / k)
  function move(a: number, b: number) {
    setCentre([Math.max(w, Math.min(e, a)), Math.max(s, Math.min(n, b))])
  }
  const fit = () => {
    setCentre([cx, cy])
    setZoom(1)
  }
  const change = (by: number) => setZoom((z) => Math.max(0.5, Math.min(8, z * by)))
  const controls = 'rounded bg-[#102534] text-white hover:bg-[#214158] disabled:opacity-50'
  const grid: string[] = []
  const firstX = Math.floor((x - width / (2 * k) - w) / interval)
  const firstY = Math.floor((y - (height / 2 + 2) / k - s) / interval)
  for (let i = 0; i <= Math.ceil(width / (k * interval)); i++)
    grid.push('M' + u(w + (firstX + i) * interval) + ' 0v' + height)
  for (let i = 0; i <= Math.ceil(height / (k * interval)); i++)
    grid.push('M0 ' + v(s + (firstY + i) * interval) + 'h' + width)
  const lines = grid.join('')
  return (
    <div className={wide ? 'flex min-h-0 flex-1 flex-col gap-1.5' : 'space-y-1.5'} data-location-grid="">
      <div
        className={'relative overflow-hidden bg-[#0b1821] text-slate-100 ' + (wide ? 'min-h-0 flex-1' : 'rounded-md')}
      >
        <svg
          ref={svg}
          className={
            'block w-full touch-pan-y select-none cursor-grab active:cursor-grabbing focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-teal-300 ' +
            (wide ? 'absolute h-full' : '')
          }
          viewBox={`0 0 ${width} ${height}`}
          tabIndex={0}
          role="group"
          aria-label={site.title + '. Pan with arrows. Zoom with plus and minus. Home fits the plot.'}
          onPointerDown={(ev) => {
            if (ev.button !== 0) return
            ev.currentTarget.setPointerCapture(ev.pointerId)
            start.current = { screen: [ev.clientX, ev.clientY], projected: [x, y] }
          }}
          onPointerMove={(ev) => {
            if (!start.current || !ev.currentTarget.hasPointerCapture(ev.pointerId)) return
            const { screen, projected } = start.current
            const rect = ev.currentTarget.getBoundingClientRect()
            const ratio = Math.max(width / rect.width, height / rect.height) / k
            move(projected[0] - (ev.clientX - screen[0]) * ratio, projected[1] + (ev.clientY - screen[1]) * ratio)
          }}
          onLostPointerCapture={() => {
            start.current = null
          }}
          onKeyDown={(ev) => {
            if (ev.key === 'Home') fit()
            else if (ev.key === '+' || ev.key === '=') change(2)
            else if (ev.key === '-') change(0.5)
            else if (ev.key === 'ArrowUp') move(x, y + 25 / k)
            else if (ev.key === 'ArrowDown') move(x, y - 25 / k)
            else if (ev.key === 'ArrowRight') move(x + 25 / k, y)
            else if (ev.key === 'ArrowLeft') move(x - 25 / k, y)
            else return
            ev.preventDefault()
          }}
        >
          <defs>
            <clipPath id={clip}>
              <rect
                x={u(xmin)}
                y={v(ymax)}
                width={Math.max(1, (xmax - xmin) * k)}
                height={Math.max(1, (ymax - ymin) * k)}
              />
            </clipPath>
          </defs>
          {surface && (
            <g clipPath={`url(#${clip})`}>
              <g
                transform={`translate(${u(surface.origin[0])} ${v(surface.origin[1])}) scale(${surface.step * k} ${-surface.step * k})`}
              >
                <SurfaceCells surface={surface} />
              </g>
            </g>
          )}
          <path d={lines} fill="none" stroke="#b2d6e4" strokeWidth=".7" opacity=".26" />
          {site.tiles && surface && (
            <g clipPath={`url(#${clip})`} fill="none" aria-hidden="true">
              <path d={lines} stroke="#06121b" strokeWidth="2.5" opacity=".52" />
              <path d={lines} stroke="#ebfffd" strokeWidth=".85" opacity=".78" />
            </g>
          )}
          <rect
            x={u(w)}
            y={v(n)}
            width={Math.max(1, (e - w) * k)}
            height={Math.max(1, (n - s) * k)}
            fill="none"
            stroke="#7ff7dc"
            strokeWidth="1.5"
          />
          {detail && (
            <g data-detail-tile={detail.id}>
              <rect
                x={u(detail.bounds[0])}
                y={v(detail.bounds[3])}
                width={(detail.bounds[2] - detail.bounds[0]) * k}
                height={(detail.bounds[3] - detail.bounds[1]) * k}
                fill="none"
                stroke="#ffdc78"
                strokeWidth="3"
              />
              <text
                x={u(centre(detail.bounds)[0])}
                y={v(centre(detail.bounds)[1]) + 4}
                fontSize="12"
                fontWeight="600"
                textAnchor="middle"
                fill="#ffdc78"
                style={{ paintOrder: 'stroke', stroke: '#0b1821', strokeWidth: 3 }}
              >
                {detail.id}
              </text>
            </g>
          )}
          {!surface && (
            <g>
              <circle cx={u(cx)} cy={v(cy)} r="7" fill="#ffdc78" stroke="#0b1821" />
              <text x={u(cx)} y={v(cy) - 15} fontSize="12" fill="white" textAnchor="middle">
                Point extent
              </text>
            </g>
          )}
          <path d={`M${u(x) - 8} ${v(y)}h5m6 0h5m-8-8v5m0 6v5`} fill="none" stroke="white" strokeWidth="1.5" />
          <g
            aria-hidden="true"
            fill="#d6e7eb"
            fontSize="12"
            style={{ paintOrder: 'stroke', stroke: '#0b1821', strokeWidth: 3 }}
          >
            <text x="11" y="18">
              {localFrame ? '+Y' : 'Grid N'}
            </text>
            <path d="M27 23l7 21-7-4-7 4z" />
            <path d={`M12 ${height - 19}v6h${step * k}v-6`} fill="none" stroke="#d6e7eb" strokeWidth="2" />
            <text x={18 + step * k} y={height - 10}>
              {step >= 1000 ? step / 1000 + ' km' : Number(step.toPrecision(2)) + ' m'}
            </text>
            <text x={width - 11} y={height - 10} textAnchor="end">
              {localFrame ? 'Local XY' : 'EPSG:' + site.crs}
            </text>
          </g>
        </svg>
        <div className="absolute right-2 top-2 grid gap-0.5 rounded-md border border-white/20 bg-[#102534] p-0.5">
          <Button
            type="button"
            size="icon-xs"
            className={controls}
            title="Zoom in"
            aria-label="Zoom site in"
            onClick={() => change(2)}
            disabled={zoom >= 8}
          >
            <Plus />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            className={controls}
            title="Zoom out"
            aria-label="Zoom site out"
            onClick={() => change(0.5)}
            disabled={zoom <= 0.5}
          >
            <Minus />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            className={controls}
            title="Fit plot"
            aria-label="Fit site"
            onClick={fit}
          >
            <Maximize />
          </Button>
        </div>
      </div>
      <div className={'space-y-0.5 text-2xs tabular-nums text-muted-foreground ' + (wide ? 'px-3 pb-2' : '')}>
        <p className="flex flex-wrap justify-between gap-x-2">
          <span>{site.title}</span>
          {coordinates && <span>{coordinateText(coordinates)}</span>}
        </p>
        <p>
          Map centre · {x.toFixed(1)} {localFrame ? 'X' : 'E'} · {y.toFixed(1)} {localFrame ? 'Y' : 'N'} (m)
        </p>
        {surface && (
          <div className="flex flex-wrap items-center gap-x-1.5">
            <span>{surface.label}</span>
            <span>{surface.scale.domain[0].toFixed(1)}</span>
            <span className="h-1.5 min-w-8 flex-1 rounded" style={{ background: surface.scale.gradient }} />
            <span>{surface.scale.domain[1].toFixed(1)} m</span>
          </div>
        )}
        {detail && (
          <button
            type="button"
            className="text-teal-700 underline underline-offset-2 dark:text-teal-300"
            onClick={() => {
              setCentre(centre(detail.bounds))
              setZoom(4)
            }}
          >
            Zoom to tile {detail.id}
          </button>
        )}
      </div>
    </div>
  )
}
