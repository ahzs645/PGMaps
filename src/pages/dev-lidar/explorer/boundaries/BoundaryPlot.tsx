import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ArrowUp } from 'lucide-react'
import { resolveRamp } from '../attributes'
import type { Cloud } from '../cloud'
import { ScaleBar } from '../DisplayControls'
import { num } from '../viewState'
import { millimetres, type Operation, type Outline, type XY } from './geometry'

const SIDE = 640
const color = { include: '#63ffe1', exclude: '#ff8095' }
const arrows: Record<string, XY> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** Paint the highest retained return per pixel. Dim other observations without losing their context. */
function drawReturns(
  canvas: HTMLCanvasElement,
  cloud: Cloud,
  mask: Uint8Array | null,
  scale: ReturnType<typeof resolveRamp>,
) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const image = ctx.createImageData(SIDE, SIDE)
  const pixels = new Uint8Array(image.data.buffer)
  const tops = new Float32Array(SIDE * SIDE).fill(-Infinity)
  const cell = (v: number) => Math.max(0, Math.min(SIDE - 2, Math.round((v * (SIDE - 2)) / cloud.size)))
  for (let i = 0; i < cloud.ids.length; i++) {
    const x = cell(cloud.positions[3 * i]),
      y = cell(cloud.size - cloud.positions[3 * i + 1])
    const h = cloud.positions[3 * i + 2]
    const keep = !mask || mask[i] === 1
    for (let row = y; row <= y + 1; row++)
      for (let col = x; col <= x + 1; col++) {
        const k = row * SIDE + col
        if (keep && h > tops[k]) {
          tops[k] = h
          scale.writeRgb(pixels, 4 * k, h)
          pixels[4 * k + 3] = 255
        } else if (!keep && !pixels[4 * k + 3]) {
          pixels[4 * k] = 46
          pixels[4 * k + 1] = 67
          pixels[4 * k + 2] = 82
          pixels[4 * k + 3] = 255
        }
      }
  }
  ctx.putImageData(image, 0, 0)
}

interface Props {
  cloud: Cloud
  mask: Uint8Array | null
  outlines: Outline[]
  editing: number | null
  operation: Operation
  draft: XY[]
  current: number
  add: (point: XY) => void
  finish: () => void
  undo: () => void
  cancel: () => void
}
export function BoundaryPlot({
  cloud,
  mask,
  outlines,
  editing,
  operation,
  draft,
  current,
  add,
  finish,
  undo,
  cancel,
}: Props) {
  const { size } = cloud
  const ref = useRef<HTMLCanvasElement>(null)
  const scale = useMemo(() => resolveRamp(cloud.heightRange, 'Forest'), [cloud])
  const [cursor, setCursor] = useState<XY>([size / 2, size / 2])
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (ref.current) drawReturns(ref.current, cloud, mask, scale)
  }, [cloud, mask, scale])

  const clamp = (v: number) => millimetres(Math.max(0, Math.min(size, v)))
  const xy = (e: MouseEvent<HTMLButtonElement>): XY => {
    const rect = e.currentTarget.getBoundingClientRect()
    return [
      clamp((size * (e.clientX - rect.left)) / rect.width),
      clamp((size * (rect.bottom - e.clientY)) / rect.height),
    ]
  }
  const screen = ([x, y]: XY) => [(SIDE * x) / size, (SIDE * (size - y)) / size]
  const points = (vertices: XY[]) => vertices.map(screen).join(' ')
  const [cx, cy] = screen(cursor)
  const start = draft[0] && screen(draft[0])
  return (
    <section
      aria-label="Top-down boundary locator"
      className="flex h-[min(54dvh,calc(100cqw+44px))] min-h-[260px] min-w-0 shrink-0 flex-col gap-2 bg-[#0b1821] px-3 py-2 text-[11px] text-slate-200 [@container(min-width:620px)]:h-auto [@container(min-width:620px)]:flex-1 [@container(min-width:620px)]:gap-3 [@container(min-width:620px)]:p-4"
    >
      <div className="flex items-center justify-between gap-2 tabular-nums">
        <span>
          {size} × {size} m · EPSG:{cloud.crs}
        </span>
        <span aria-live={focused ? 'polite' : 'off'}>
          X {num(cursor[0], 2)} · Y {num(cursor[1], 2)} m
        </span>
        <span className="inline-flex items-center">
          <ArrowUp aria-hidden className="size-4" />
          Grid N
        </span>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center [container-type:size]">
        <button
          type="button"
          aria-label="Draw plot boundary"
          aria-description="Move one metre with arrow keys, or one tenth with Shift. Press Enter to add a corner, F to finish, Backspace to undo or Escape to cancel."
          className="relative aspect-square w-[min(100cqw,100cqh)] cursor-crosshair touch-manipulation select-none bg-[#061018] ring-1 ring-slate-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          onMouseMove={(e) => {
            setFocused(false)
            setCursor(xy(e))
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onClick={(e) => {
            const p = e.detail === 0 ? cursor : xy(e)
            setCursor(p)
            if (
              draft.length >= 3 &&
              Math.hypot(draft[0][0] - p[0], draft[0][1] - p[1]) <=
                (e.detail === 0 ? 0.0001 : (10 * size) / e.currentTarget.clientWidth)
            )
              finish()
            else add(p)
          }}
          onKeyDown={(e) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return
            const dir = arrows[e.key]
            if (dir) {
              const d = e.shiftKey ? 0.1 : 1
              setCursor(([x, y]) => [clamp(x + d * dir[0]), clamp(y + d * dir[1])])
              setFocused(true)
            } else if (e.key === 'Backspace') undo()
            else if (e.key === 'Escape') cancel()
            else if (e.key.toLowerCase() === 'f') finish()
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <canvas aria-hidden width={SIDE} height={SIDE} className="absolute inset-0 size-full" ref={ref} />
          <svg aria-hidden viewBox={`0 0 ${SIDE} ${SIDE}`} className="pointer-events-none absolute inset-0 size-full">
            <g stroke="white" strokeOpacity="0.27" strokeWidth={1.2} strokeDasharray="5 4">
              {[1, 2, 3, 4].map((i) => (
                <path key={i} d={`M0 ${(i * SIDE) / 5}h${SIDE}M${(i * SIDE) / 5} 0v${SIDE}`} />
              ))}
            </g>
            {outlines.map(({ vertices, operation: op }, i) => {
              if (i === editing) return null
              const [x, y] = screen(vertices[0])
              return (
                <g key={i} stroke={color[op]} fill={color[op]}>
                  <polygon
                    points={points(vertices)}
                    fillOpacity={op === 'include' ? 0.04 : 0.13}
                    strokeWidth="4"
                    strokeDasharray={op === 'exclude' ? '11 6' : undefined}
                    className="drop-shadow-[0_1px_2px_black]"
                  />
                  <g transform={`translate(${Math.min(623, Math.max(17, x))} ${Math.min(623, Math.max(17, y))})`}>
                    <circle r="15" fill="#0b1821" strokeWidth="2" />
                    <text y="6" textAnchor="middle" fontSize="19" fontWeight="700" stroke="none">
                      {i + 1}
                    </text>
                  </g>
                </g>
              )
            })}
            {!!draft.length && (
              <g stroke={color[operation]} fill="#0b1821" strokeWidth="4" className="drop-shadow-[0_1px_2px_black]">
                <polyline points={points(draft)} fill="none" />
                <polyline
                  points={points([draft[draft.length - 1], cursor, draft[0]])}
                  strokeDasharray="9 6"
                  fill="none"
                />
                {draft.map((p, i) => (
                  <circle
                    key={i}
                    r={i === 0 ? 10 : 6}
                    cx={screen(p)[0]}
                    cy={screen(p)[1]}
                    fill={i === current ? 'white' : '#0b1821'}
                  />
                ))}
                {start && draft.length >= 3 && <circle r="4" cx={start[0]} cy={start[1]} fill={color[operation]} />}
              </g>
            )}
            {(focused || draft.length > 0) && (
              <path
                d={`M${cx - 14} ${cy}h28 M${cx} ${cy - 14}v28`}
                strokeWidth="2.5"
                stroke="white"
                className="drop-shadow-[0_1px_2px_black]"
              />
            )}
          </svg>
        </button>
      </div>
      <div className="mx-auto w-full max-w-sm space-y-1">
        <div className="flex justify-between">
          <span>Height above ground</span>
          <span>{size / 5} m grid</span>
        </div>
        <ScaleBar gradient={scale.gradient} domain={cloud.heightRange} format={(v) => num(v, 2) + ' m'} />
      </div>
    </section>
  )
}
