import { memo, useRef, useState } from 'react'
import { Crosshair, Maximize, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useElementSize } from '@/hooks/useElementSize'
import { drawingAppearance, drawingColours as ink } from './presentation'
import type { ReviewItem, Sheet } from './floorReview'
import { useDark } from './useDark'

const colour = {
  shared: ink.walkway,
  room: ink.rooms.suite,
  wall: ink.wallTop,
  opening: ink.opening,
  stairs: ink.stairs,
  walkway: ink.walkway,
  staff: ink.staff,
}
const Layer = memo(function Layer({ sheet, original }: { sheet: Sheet; original: boolean }) {
  if (original)
    return (
      <path
        d={sheet.original}
        stroke={ink.labelText}
        strokeWidth={1.25}
        vectorEffect="non-scaling-stroke"
        fill="none"
      />
    )
  return (
    <>
      {Object.entries(sheet.fills).map(([kind, d]) => (
        <path key={kind} d={d} fill={colour[kind as keyof typeof colour]} />
      ))}
      <path d={sheet.lines} fill="none" stroke={ink.labelText} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <path d={sheet.treads} fill="none" stroke={ink.wallSide} strokeWidth={0.021} />
      <path d={sheet.doors} fill="none" stroke={ink.opening} strokeWidth={0.14} />
    </>
  )
})

export function ReviewDrawing({
  sheet,
  item,
  pins,
  go,
  original,
  setOriginal,
  preview,
}: {
  sheet: Sheet
  item: ReviewItem
  pins: ReviewItem[]
  go: (id: string) => void
  original: boolean
  setOriginal: (value: boolean) => void
  preview?: ReviewItem['finish']
}) {
  const holder = useRef<HTMLDivElement>(null)
  const { width, height } = useElementSize(holder, { initial: { width: 800, height: 600 } })
  const appearance = drawingAppearance(useDark())
  const [x, z] = item.at
  const focus = { cx: x, cz: z, span: item.span }
  const [{ cx, cz, span }, move] = useState(focus)
  const drag = useRef<{ cx: number; cz: number; x: number; y: number } | undefined>(undefined)
  const [left, top, right, bottom] = sheet.bounds
  const short = Math.min(width, height)
  const pixel = span / short
  const fit = Math.max((right - left + 12) / width, (bottom - top + 12) / height) * short
  const scale = 10 ** Math.floor(Math.log10(110 * pixel))
  const unit = [5, 2, 1].find((n) => n * scale <= 110 * pixel)! * scale
  const visible = (a: number, b: number) =>
    Math.abs(a - cx) < (width * pixel) / 2 && Math.abs(b - cz) < (height * pixel) / 2
  const source = original && !!sheet.original
  const radius = Math.max(
    19 * pixel,
    Math.min(110 * pixel, item.kind === 'door' ? 0.65 : item.kind === 'recess' ? 0.7 : 0.44),
  )
  const zoom = (factor: number) => move({ cx, cz, span: Math.max(1, Math.min(Math.max(fit, 40) * 1.5, span * factor)) })
  const placed: [number, number][] = []
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" aria-label="Review drawing">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-3 py-2">
        <span className="text-sm font-semibold">{sheet.title}</span>
        {sheet.original ? (
          <SegmentedControl
            label="Compare drawings"
            variant="solid"
            size="sm"
            fullWidth={false}
            value={source ? 'source' : 'map'}
            onChange={(v) => setOriginal(v === 'source')}
            options={[
              { value: 'source', label: sheet.source ?? 'Original DWG' },
              { value: 'map', label: 'Simplified' },
            ]}
          />
        ) : (
          <span className="text-xs text-muted-foreground">Original DWG</span>
        )}
      </div>
      <div ref={holder} className="relative min-h-0 flex-1 overflow-hidden" style={{ background: appearance.surface }}>
        <svg
          width="100%"
          height="100%"
          className="block touch-none select-none cursor-grab active:cursor-grabbing"
          aria-label={'Floor plan around ' + item.name}
          style={{ filter: appearance.filter, background: appearance.paper }}
          viewBox={[cx - (width * pixel) / 2, cz - (height * pixel) / 2, width * pixel, height * pixel].join(' ')}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { cx, cz, x: e.clientX, y: e.clientY }
          }}
          onPointerMove={(e) => {
            const p = drag.current
            if (p && e.currentTarget.hasPointerCapture(e.pointerId))
              move({ cx: p.cx - (e.clientX - p.x) * pixel, cz: p.cz - (e.clientY - p.y) * pixel, span })
          }}
          onLostPointerCapture={() => {
            drag.current = undefined
          }}
          onWheel={(e) => zoom(e.deltaY > 0 ? 1.16 : 1 / 1.16)}
        >
          <Layer sheet={sheet} original={source} />
          {preview && !source && (
            <path data-testid="surface-preview" d={item.outline} fill={colour[preview]} fillRule="evenodd" />
          )}
          {item.outline && item.kind !== 'door' && (
            <path
              d={item.outline}
              stroke={ink.start}
              fill={item.kind === 'vestibule' ? ink.start : 'none'}
              fillOpacity={0.18}
              fillRule="evenodd"
              strokeWidth={pixel * 2.5}
              strokeDasharray={item.kind === 'identity' ? undefined : [6 * pixel, 4 * pixel].join(' ')}
            />
          )}
          {pins
            .filter((p) => p.id !== item.id && visible(...p.at))
            .map((p) => (
              <g
                key={p.id}
                transform={'translate(' + p.at.join(' ') + ')'}
                role="button"
                tabIndex={0}
                aria-label={'Inspect ' + p.name}
                className="cursor-pointer"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => go(p.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') go(p.id)
                }}
              >
                <title>{p.name}</title>
                <circle r={12 * pixel} fill="transparent" />
                <circle r={6 * pixel} stroke={ink.label} strokeWidth={pixel * 2} fill={ink.selection} />
              </g>
            ))}
          <circle
            cx={x}
            cy={z}
            r={radius}
            fill="none"
            stroke={ink.label}
            strokeWidth={pixel * 5}
            pointerEvents="none"
          />
          <circle
            cx={x}
            cy={z}
            r={radius}
            fill="none"
            stroke={ink.end}
            strokeWidth={pixel * 2.6}
            pointerEvents="none"
          />
          {sheet.labels.map(([tag, a, b], index) => {
            if (
              !visible(a, b) ||
              pixel > 0.18 ||
              placed.some(([u, v]) => Math.abs(a - u) < 69 * pixel && Math.abs(b - v) < 20 * pixel)
            )
              return null
            placed.push([a, b])
            const dot = pins.some((p) => Math.hypot(a - p.at[0], b - p.at[1]) < pixel * 10)
            const byRing = Math.hypot(a - x, b - z) < pixel * 6
            return (
              <text
                key={index}
                x={a}
                y={b - (byRing ? radius + pixel * 12 : dot ? pixel * 17 : 0)}
                fontSize={pixel * 13}
                fontWeight="600"
                fill={ink.labelText}
                pointerEvents="none"
                textAnchor="middle"
                stroke={ink.label}
                strokeWidth={pixel * 4}
                strokeLinejoin="round"
                paintOrder="stroke"
              >
                {tag}
              </text>
            )
          })}
        </svg>
        <div className="absolute top-3 right-3 flex flex-col gap-1">
          {(
            [
              [Plus, 'Zoom in', () => zoom(1 / 1.55)],
              [Minus, 'Zoom out', () => zoom(1.55)],
              [Crosshair, 'Centre on pin', () => move(focus)],
              [Maximize, 'Show sheet', () => move({ cx: (left + right) / 2, cz: (top + bottom) / 2, span: fit })],
            ] as const
          ).map(([Icon, label, action]) => (
            <Button key={label} size="icon" variant="outline" aria-label={label} title={label} onClick={action}>
              <Icon />
            </Button>
          ))}
        </div>
        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-md border bg-background/95 px-2 py-1 text-xs">
          <span style={{ width: unit / pixel }} className="h-1.5 border-x border-b border-foreground" />
          {unit >= 1 ? unit + ' m' : Math.round(unit * 100) + ' cm'}
        </div>
      </div>
    </section>
  )
}
