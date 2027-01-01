import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { select, zoom, zoomIdentity, type D3ZoomEvent, type ZoomBehavior } from 'd3'
import { Maximize, Minus, Plus } from 'lucide-react'
import { resolveContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { formatLength } from '@pgmaps/geo-toolkit/format'
import { Button } from '@/components/ui/button'
import { TILE_SIZE_M } from '../tileMetrics'
import { SURVEYS, type CatalogPlot, type Survey, type Bounds, type MapCell, type XY } from './catalogData'

const canopy = resolveContinuousScale({
  domain: [0, 100],
  colors: ['#172d40', '#274867', '#21606a', '#298570', '#92be70'],
})
const heights = resolveContinuousScale({
  domain: [0, 20],
  colors: ['#172d40', '#2b6291', '#219189', '#6dc580', '#f6db6e'],
})
const apex = resolveContinuousScale({ domain: [5, 35], colors: ['#42a3bd', '#5ce0b7', '#ffe17a'] })

/** The point inventory records each SAT apex once. The Nazko thumbnail uses the independent tile grid. */
export const PlotThumbnail = memo(function PlotThumbnail({ plot, tiles }: { plot: CatalogPlot; tiles: MapCell[] }) {
  const isCore = plot.survey === 'pg'
  const size = SURVEYS[plot.survey].size
  const title = isCore ? 'SegmentAnyTree candidate tops' : tiles.length ? 'Vegetation P90 by tile' : '20 m tile layout'
  return (
    <svg className="size-12 rounded-md bg-[#0b1821]" role="img" aria-label={title} viewBox={'0 0 ' + size + ' ' + size}>
      <title>{title}</title>
      {isCore && !plot.apices.length && (
        <text x="25" y="28" textAnchor="middle" fontSize="9" fill="#bcd3e3">
          {plot.count === null ? '…' : '0 tops'}
        </text>
      )}
      {isCore
        ? plot.apices.map(([x, y, h], i) => (
            <circle key={i} cx={x} cy={size - y} r={1.1} fill={apex.colorForValue(h)} />
          ))
        : plot.origin &&
          Array.from({ length: 25 }, (_, i) => {
            const tile = tiles[i]
            const x = tile ? tile.x - plot.origin![0] : (i % 5) * TILE_SIZE_M
            const y = tile ? tile.y - plot.origin![1] : Math.floor(i / 5) * TILE_SIZE_M
            return (
              <rect
                key={i}
                x={x + 1}
                y={size - y - TILE_SIZE_M + 1}
                width={TILE_SIZE_M - 2}
                height={TILE_SIZE_M - 2}
                fill={tile ? heights.colorForValue(tile.value) : '#34576a'}
              />
            )
          })}
    </svg>
  )
})

interface Props {
  plots: CatalogPlot[]
  matches: CatalogPlot[]
  selected: CatalogPlot
  hover: string | null
  highlight: (id: string | null) => void
  choose: (plot: CatalogPlot) => void
  setBounds: (bounds: Bounds) => void
  cells: MapCell[]
  locate: XY | null
}

/** Keep the 924 background squares static during pan, zoom and hover. */
const ContextLayer = memo(function ContextLayer({
  survey,
  cells,
  west,
  north,
}: {
  survey: Survey
  cells: MapCell[]
  west: number
  north: number
}) {
  const size = survey === 'pg' ? 50 : TILE_SIZE_M
  const scale = survey === 'pg' ? canopy : heights
  return (
    <g aria-hidden="true" pointerEvents="none" shapeRendering="crispEdges">
      {cells.map((cell, i) => (
        <rect
          key={i}
          x={cell.x - west}
          y={north - cell.y - size}
          width={size}
          height={size}
          fill={scale.colorForValue(cell.value)}
          stroke="#0b1821"
          strokeOpacity=".24"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  )
})

export function SurveyMap({ plots, matches, selected, hover, highlight, choose, setBounds, cells, locate }: Props) {
  const survey = selected.survey
  const { size, crs } = SURVEYS[survey]
  const core = survey === 'pg'
  const svg = useRef<SVGSVGElement>(null)
  const navigation = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null)
  const [transform, setTransform] = useState(zoomIdentity)
  const [[width, height], setSize] = useState<XY>([640, 450])
  const [west, south, east, north] = useMemo(() => {
    const xy = plots.flatMap((p) => (p.survey === survey && p.origin ? [p.origin] : []))
    if (core) for (const cell of cells) xy.push([cell.x, cell.y])
    const xs = xy.map(([x]) => x),
      ys = xy.map(([, y]) => y)
    if (!xy.length) return [0, 0, size, size]
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs) + size, Math.max(...ys) + size]
  }, [plots, survey, size, core, cells])
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect
      if (w > 0 && h > 0) setSize([w, h])
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const el = svg.current
    if (!el) return
    const bounds: [XY, XY] = [
      [0, 0],
      [width, height],
    ]
    const behaviour = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, core ? 32 : 5])
      .extent(bounds)
      .translateExtent(bounds)
      .on('zoom', (e: D3ZoomEvent<SVGSVGElement, unknown>) => setTransform(e.transform))
    const root = select(el)
    root.call(behaviour).call(behaviour.transform, zoomIdentity)
    navigation.current = behaviour
    return () => {
      root.on('.zoom', null)
      navigation.current = null
    }
  }, [width, height, core])
  const base = Math.min(Math.max(1, width - 108) / (east - west), Math.max(1, height - 74) / (north - south))
  useEffect(() => {
    if (!locate || !svg.current || !navigation.current) return
    const controller = navigation.current
    const root = select(svg.current)
    const x = width / 2 + (locate[0] + size / 2 - (west + east) / 2) * base
    const y = height / 2 - (locate[1] + size / 2 - (north + south) / 2) * base
    root.call(controller.scaleTo, (Math.min(width, height) * 0.48) / (size * base)).call(controller.translateTo, x, y)
  }, [locate, base, width, height, west, south, east, north, size])
  const k = transform.k * base
  const left = transform.applyX(width / 2) - ((east - west) / 2) * k
  const top = transform.applyY(height / 2) - ((north - south) / 2) * k
  useEffect(() => {
    setBounds([west - left / k, north - (height - top) / k, west + (width - left) / k, north + top / k])
  }, [west, north, left, top, k, width, height, setBounds])

  function zoomBy(factor: number) {
    if (!svg.current || !navigation.current) return
    const root = select(svg.current)
    if (factor === 0) root.call(navigation.current.transform, zoomIdentity)
    else root.call(navigation.current.scaleBy, factor)
  }
  const side = size * k
  const markers = matches.flatMap((plot) => {
    if (plot.survey !== survey || !plot.origin) return []
    const x = left + (plot.origin[0] - west) * k,
      y = top + (north - plot.origin[1] - size) * k
    if (x + side < 0 || x > width || y + side < 0 || y > height) return []
    return [{ plot, x, y }]
  })
  // On a short screen, keep neighbouring labels apart without moving the real footprints.
  const callouts = new Map<string, XY>()
  if (core && side < 12) {
    const midX = (Math.min(...markers.map((m) => m.x)) + Math.max(...markers.map((m) => m.x))) / 2
    for (const right of [false, true]) {
      const group = markers.filter((m) => m.x > midX === right).sort((a, b) => a.y - b.y)
      const x = right
        ? Math.min(width - 78, Math.max(...group.map((m) => m.x)) + 52)
        : Math.max(24, Math.min(...group.map((m) => m.x)) - 44)
      let next = 4
      for (const [i, m] of group.entries()) {
        const y = Math.max(next, Math.min(m.y + side / 2 - 11, height - 18 - 26 * (group.length - i)))
        callouts.set(m.plot.id, [x, y])
        next = y + 26
      }
    }
  }
  const scaleLength = [1000, 500, 250, 100, 50, 25, 10, 5, 2, 1].find((n) => n * k <= Math.min(100, width * 0.28)) ?? 1
  const markerStyle =
    'size-8 rounded-md bg-[#102534] p-0 text-white hover:bg-[#214158] hover:text-white disabled:opacity-50'
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#0b1821] text-slate-200">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <svg
          ref={svg}
          role="group"
          tabIndex={0}
          aria-label={SURVEYS[survey].name + ' survey. Pan with arrow keys, zoom with plus or minus, Home to fit.'}
          className="absolute inset-0 h-full w-full touch-none cursor-grab select-none active:cursor-grabbing focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-teal-400"
          onKeyDown={(event) => {
            const keys: Record<string, XY> = {
              ArrowUp: [0, 1],
              ArrowLeft: [1, 0],
              ArrowDown: [0, -1],
              ArrowRight: [-1, 0],
            }
            const delta = keys[event.key]
            if (delta && navigation.current)
              select(event.currentTarget).call(
                navigation.current.translateBy,
                (delta[0] * 70) / transform.k,
                (delta[1] * 70) / transform.k,
              )
            else if (event.key === '+' || event.key === '=') zoomBy(2)
            else if (event.key === '-') zoomBy(0.5)
            else if (event.key === 'Home') zoomBy(0)
            else return
            event.preventDefault()
          }}
        >
          <g transform={`translate(${left} ${top}) scale(${k})`}>
            <ContextLayer survey={survey} cells={cells} west={west} north={north} />
            {!core && !cells.length && (
              <g stroke="#476f85" strokeWidth={1 / k}>
                {Array.from({ length: 6 }, (_, i) => (
                  <path key={i} d={`M${i * TILE_SIZE_M} 0v${size}M0 ${i * TILE_SIZE_M}h${size}`} />
                ))}
              </g>
            )}
          </g>
          {markers.map(({ plot, x, y }) => {
            const selectedPlot = plot.id === selected.id,
              hot = plot.id === hover
            const border = hot ? '#6af1cf' : selectedPlot ? '#ffde7e' : '#f3fbff'
            const label = core ? plot.id : plot.label
            const labelWidth = core ? 42 : 100
            const callout = callouts.get(plot.id)
            const mid = callout?.[0] ?? Math.min(width - labelWidth / 2, Math.max(labelWidth / 2, x + side / 2))
            const labelY = callout?.[1] ?? (y < 30 ? y + side + 4 : y - 25)
            return (
              <g
                key={plot.id}
                role="button"
                aria-label={'Show ' + plot.label + ' details'}
                tabIndex={0}
                aria-pressed={selectedPlot}
                data-map-plot={plot.id}
                className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
                onMouseEnter={() => highlight(plot.id)}
                onMouseLeave={() => highlight(null)}
                onFocus={() => highlight(plot.id)}
                onBlur={() => highlight(null)}
                onClick={() => choose(plot)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose(plot)
                  }
                }}
              >
                <title>{plot.label}</title>
                {callout && (
                  <line
                    x1={mid}
                    y1={labelY + 11}
                    x2={x + side / 2}
                    y2={y + side / 2}
                    stroke={border}
                    pointerEvents="none"
                  />
                )}
                <rect
                  x={x}
                  y={y}
                  width={side}
                  height={side}
                  stroke="#06161e"
                  strokeWidth={selectedPlot || hot ? 6 : 4}
                  fill="transparent"
                />
                <rect
                  x={x}
                  y={y}
                  width={side}
                  height={side}
                  stroke={border}
                  strokeWidth={selectedPlot || hot ? 3 : 1.8}
                  fill="transparent"
                />
                {core &&
                  side >= 70 &&
                  plot.apices.map(([u, v, h], i) => (
                    <circle
                      key={i}
                      cx={x + u * k}
                      cy={y + side - v * k}
                      r={2}
                      fill={apex.colorForValue(h)}
                      stroke="#071e21"
                      strokeWidth=".75"
                    />
                  ))}
                <rect
                  x={mid - labelWidth / 2}
                  y={labelY}
                  width={labelWidth}
                  height="22"
                  rx="5"
                  fill={hot || selectedPlot ? border : '#102534'}
                  stroke={border}
                />
                <text
                  x={mid}
                  y={labelY + 15}
                  fontSize="12"
                  fontWeight="650"
                  textAnchor="middle"
                  fill={hot || selectedPlot ? '#0b1821' : 'white'}
                >
                  {label}
                </text>
              </g>
            )
          })}
          <g
            aria-hidden="true"
            fill="#d1e6f1"
            fontSize="11"
            style={{ paintOrder: 'stroke', stroke: '#0b1821', strokeWidth: 3 }}
          >
            <path d={`M14 ${height - 20}v6h${scaleLength * k}v-6`} fill="none" stroke="#d1e6f1" strokeWidth="2" />
            <text x={17 + scaleLength * k} y={height - 13}>
              {formatLength(scaleLength)}
            </text>
            <text x={width - 12} y={height - 13} textAnchor="end">
              EPSG:{crs}
            </text>
            <text x="20" y="20" textAnchor="middle">
              N
            </text>
            <path d="M20 24l7 20-7-4-7 4z" />
          </g>
        </svg>
        {core && side >= 70 && markers.some((m) => m.plot.apices.length > 0) && (
          <div className="pointer-events-none absolute left-10 top-2 flex items-center gap-1 rounded bg-[#0b1821]/90 px-2 py-1 text-[11px] text-white">
            SAT tops · 5 <span className="h-1.5 w-12 rounded" style={{ background: apex.gradient }} /> 35+ m
          </div>
        )}
        <div className="absolute right-2 top-2 flex flex-col gap-1 rounded-lg border border-white/15 bg-[#102534]/95 p-1">
          <Button
            title="Zoom in"
            aria-label="Zoom in"
            className={markerStyle}
            disabled={transform.k >= (core ? 32 : 5)}
            onClick={() => zoomBy(2)}
          >
            <Plus />
          </Button>
          <Button
            title="Zoom out"
            aria-label="Zoom out"
            className={markerStyle}
            disabled={transform.k <= 1}
            onClick={() => zoomBy(0.5)}
          >
            <Minus />
          </Button>
          <Button title="Fit survey" aria-label="Fit survey" className={markerStyle} onClick={() => zoomBy(0)}>
            <Maximize />
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-2 px-2 py-2 text-[11px] text-slate-300">
        {cells.length ? (
          <>
            <span>{core ? 'Canopy above 5 m · 50 m grid' : 'Vegetation P90 · 20 m grid'}</span>
            <span>0</span>
            <span className="h-2 w-24 rounded" style={{ background: (core ? canopy : heights).gradient }} />
            <span>{core ? '100%' : '20 m'}</span>
          </>
        ) : (
          <span>{core ? '50 m inventory footprints' : '20 m tile layout · Open Points to load measurements'}</span>
        )}
      </div>
    </div>
  )
}
