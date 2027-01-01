import { useId, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowUp, Link2 } from 'lucide-react'
import type { ContinuousScale } from '@pgmaps/geo-toolkit/scales'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/form-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { ACTION, ScaleBar, SELECT } from '../../DisplayControls'
import { cellCentre } from '../../rasters/products'
import { NO_DATA_RGB } from '../../rasters/stack'
import { num } from '../../viewState'
import type { SurveyPair } from './dateData'
import { useDateChoice } from './dateSession'
import { cropGrid, pickGrid, stepGrid, type RasterPair, type Zoom } from './dateRasters'
import { SurveyHeading } from './SurveyHeading'

const SIDES = ['pre', 'post', 'delta'] as const
const yearLabel = { pre: '2024', post: '2025', delta: '2025 − 2024' }
const references = {
  chm: 'The source canopy height model gives height above ground.',
  dsm: 'The source surface model uses ground-normalized heights. Absolute elevation is unavailable.',
  dtm: 'The source terrain model measures residuals around normalized ground level. Absolute elevation is unavailable.',
}
function metres(n: number | null, signed = false) {
  if (n === null || !Number.isFinite(n)) return 'NoData'
  const value = Math.abs(n) < 0.00005 ? 0 : n
  return (signed && value > 0 ? '+' : '') + num(value, 4) + ' m'
}

interface PixelMapProps {
  layer: RasterPair
  side: (typeof SIDES)[number]
  zoom: Zoom
  cell: number | null
  pick: (cell: number | null) => void
  scale: ContinuousScale | null
}

/** Draw a single texel per native cell. Cropping and pixel scaling only affect the display. */
function PixelMap({ layer, side, cell, zoom, pick, scale }: PixelMapProps) {
  const { grid } = layer
  const { width, height } = grid
  const { values } = layer[side]
  const ref = useRef<HTMLCanvasElement>(null)
  const help = useId()
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const data = ctx.createImageData(width, height)
    const pixels = new Uint8Array(data.data.buffer)
    for (let i = 0; i < values.length; i++) {
      if (scale && Number.isFinite(values[i])) scale.writeRgb(pixels, 4 * i, values[i])
      else pixels.set(NO_DATA_RGB, 4 * i)
      pixels[4 * i + 3] = 255
    }
    ctx.putImageData(data, 0, 0)
  }, [width, height, values, scale])
  const crop = cropGrid(grid, zoom, cell)
  const left = cell === null ? 0 : (100 * ((cell % width) + 0.5 - crop.x)) / crop.w
  const top = cell === null ? 0 : (100 * (Math.floor(cell / width) + 0.5 - crop.y)) / crop.h
  const title = yearLabel[side] + ' ' + layer.key.toUpperCase() + ' grid'
  return (
    <div className="grid min-h-0 flex-1 place-items-center [container-type:size]">
      <button
        type="button"
        className="relative aspect-square w-[min(95cqw,95cqh)] cursor-crosshair overflow-hidden ring-1 ring-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        aria-label={title}
        aria-describedby={help}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect()
          pick(
            pickGrid(
              grid,
              crop,
              event.detail ? (event.clientX - rect.left) / rect.width : 0.5,
              event.detail ? (event.clientY - rect.top) / rect.height : 0.5,
            ),
          )
        }}
        onKeyDown={(event) => {
          const next = stepGrid(grid, cell, event.key)
          if (next === undefined) return
          event.preventDefault()
          pick(next)
        }}
      >
        <canvas
          aria-hidden
          ref={ref}
          width={width}
          height={height}
          className="pointer-events-none absolute max-w-none"
          style={{
            imageRendering: 'pixelated',
            width: (100 * width) / crop.w + '%',
            height: (100 * height) / crop.h + '%',
            left: (-100 * crop.x) / crop.w + '%',
            top: (-100 * crop.y) / crop.h + '%',
          }}
        />
        {cell !== null && (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 h-px bg-white/80 shadow-[0_1px_1px_#0008]"
              style={{ top: top + '%' }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-white/80 shadow-[1px_0_1px_#0008]"
              style={{ left: left + '%' }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black ring-2 ring-white"
              style={{ top: top + '%', left: left + '%' }}
            />
          </>
        )}
      </button>
      <span id={help} className="sr-only">
        Select a pixel or press Enter for the centre. Move with the arrow keys. Home selects the first cell, End the
        last and Escape clears selection.
      </span>
    </div>
  )
}

export function RasterComparison({
  pair,
  layers,
  children,
}: {
  pair: SurveyPair
  layers: RasterPair[]
  children: ReactNode
}) {
  const [active, select] = useDateChoice('raster', layers[0].key)
  const layer = layers.find((l) => l.key === active) ?? layers[0]
  const { grid, delta } = layer
  const [zoom, setZoom] = useDateChoice('zoom', 1)
  const [pixel, pick] = useDateChoice('pixel', null)
  const cell = layer.key === active && pixel !== null && pixel < delta.values.length ? pixel : null
  const centre = cell === null ? null : cellCentre(layer.frame, cell, grid)
  const missing = delta.values.length - delta.valid
  return (
    <>
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b px-3 py-2 text-xs sm:px-4">
        {children}
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Link2 aria-hidden className="size-3.5" />
          Linked pixels
        </span>
        <div className="flex max-w-full flex-wrap items-center gap-2 md:ml-auto">
          <StyledSelect
            aria-label="Raster for both dates"
            value={layer.key}
            className={SELECT + ' max-w-full touch:min-h-10'}
            onChange={(e) => {
              select(e.target.value as RasterPair['key'])
              pick(null)
              setZoom(1)
            }}
          >
            {layers.map((row) => (
              <option key={row.key} value={row.key}>
                {row.pre.label}
              </option>
            ))}
          </StyledSelect>
          <SegmentedControl
            label="Zoom around selected pixel"
            size="sm"
            fullWidth={false}
            value={String(zoom)}
            onChange={(v) => setZoom(Number(v) as Zoom)}
            options={[1, 2, 4].map((v) => ({ value: String(v), label: v + '×' }))}
          />
        </div>
      </header>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 bg-[#102534] px-3 py-2 text-[11px] text-slate-200 sm:px-4">
        <strong>
          {grid.width} × {grid.height} cells · {grid.resolution} m
        </strong>
        <span className="inline-flex items-center gap-1">
          <ArrowUp className="size-3.5" aria-hidden />
          Grid north
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: 'rgb(' + NO_DATA_RGB.join(',') + ')' }} />
          NoData
        </span>
        <span className="md:ml-auto">Choose a pixel to inspect all three grids. Zoom follows the selection.</span>
      </div>
      <div className="grid min-h-[550px] min-w-0 flex-1 grid-cols-2 grid-rows-2 gap-px bg-slate-600 text-xs text-white md:min-h-[320px] md:grid-cols-3 md:grid-rows-1">
        {SIDES.map((side) => {
          const comparison = side === 'delta'
          const index = side === 'pre' ? 0 : 1
          const scale = comparison ? layer.contrast : layer.common
          const { valid, values } = layer[side]
          return (
            <section
              key={side}
              aria-label={yearLabel[side] + ' source pixels'}
              className={'flex min-h-0 min-w-0 flex-col bg-[#0b1821] ' + (comparison ? 'col-span-2 md:col-span-1' : '')}
            >
              <div className="shrink-0 space-y-1 bg-[#102534] px-2 py-2 sm:px-3 md:px-4">
                {comparison ? (
                  <h3 className="font-semibold">Difference · 2025 − 2024</h3>
                ) : (
                  <SurveyHeading record={pair.samples[index].record} side={index} />
                )}
                <p className="text-[11px] tabular-nums text-slate-300">
                  {cell === null ? (
                    <>
                      {num(valid)} {comparison ? 'paired' : 'valid'} · {num(values.length - valid)} NoData
                    </>
                  ) : (
                    <>
                      Selected pixel · <strong className="text-white">{metres(values[cell], comparison)}</strong>
                    </>
                  )}
                </p>
              </div>
              <PixelMap layer={layer} side={side} zoom={zoom} cell={cell} pick={pick} scale={scale} />
              <div className="shrink-0 px-3 py-2 text-[11px] text-slate-300 sm:px-4">
                {scale ? (
                  <ScaleBar
                    domain={[...scale.domain]}
                    gradient={scale.gradient}
                    format={(n) => metres(n, comparison)}
                  />
                ) : (
                  'No valid cells'
                )}
              </div>
            </section>
          )
        })}
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 bg-[#102534] px-3 py-2 text-xs tabular-nums text-slate-100 sm:px-4">
        <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {centre && cell !== null ? (
            <>
              <strong>
                Row {Math.floor(cell / grid.width) + 1} · Column {(cell % grid.width) + 1}
              </strong>
              <span className="text-slate-300">
                {num(centre[0], 2)} E · {num(centre[1], 2)} N
              </span>
              {SIDES.map((k) => (
                <span className="whitespace-nowrap" key={k}>
                  {yearLabel[k]} <strong>{metres(layer[k].values[cell], k === 'delta')}</strong>
                </span>
              ))}
            </>
          ) : (
            <span>Arrow keys move the selection. Home and End jump to the first and last cells.</span>
          )}
        </div>
        <div className="flex items-center gap-1 md:ml-auto">
          {missing > 0 && (
            <Button
              variant="ghost"
              size="field"
              touchSize="default"
              className={ACTION + ' hover:bg-white/10 hover:text-white'}
              onClick={() => {
                const next = delta.values.findIndex((v, i) => i > (cell ?? -1) && !Number.isFinite(v))
                pick(next < 0 ? delta.values.findIndex((v) => !Number.isFinite(v)) : next)
              }}
            >
              {cell !== null && !Number.isFinite(delta.values[cell]) ? 'Next NoData' : 'Inspect NoData'}
            </Button>
          )}
          <Button
            variant="ghost"
            size="field"
            touchSize="default"
            className={ACTION + ' hover:bg-white/10 hover:text-white'}
            disabled={cell === null}
            onClick={() => pick(null)}
          >
            Clear pixel
          </Button>
        </div>
      </div>
      <div className="shrink-0 space-y-2 border-b px-3 py-3 text-xs sm:px-5">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums">
          <h3 className="font-semibold">2025 − 2024 · {layer.key.toUpperCase()}</h3>
          <span>
            Mean <strong>{metres(delta.mean, true)}</strong>
          </span>
          <span>
            Median <strong>{metres(delta.median, true)}</strong>
          </span>
          <span>
            {num(delta.valid)} of {num(delta.values.length)} paired cells
          </span>
          <span className="text-[11px] text-muted-foreground">Orange below zero · Blue above zero</span>
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {references[layer.key]} Statistics use matching source cells with a value in both surveys. NoData stays empty.
          The grid coordinates match, but flight alignment is unverified. Pixel differences cannot establish tree loss
          or a thinning effect.
        </p>
      </div>
    </>
  )
}
