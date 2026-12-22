import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useAtom } from '@effect/atom-react'
import { ArrowLeft, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useElementSize } from '@/hooks/useElementSize'
import { downloadText } from '@/lib/download'
import { useRead } from '@/lib/state/web/hooks'
import type { Floor } from './campus'
import { drawingAppearance, drawingColours as ink } from './presentation'
import { wallFloorAtom, wallLabelsAtom } from './state/review'
import { useDark } from './useDark'
import {
  holds,
  relabel,
  wallActions,
  type FlatFaces,
  type WallAction,
  type WallLabel,
  type WallShape,
} from './wallLabels'

const floors: Floor[] = ['B', '1', '2', '3', '4']
const mark: Record<WallAction, string> = {
  wall: ink.start,
  remove: ink.end,
  solid: ink.labelText,
  keep: ink.wallSide,
  gap: ink.opening,
}
type Place = { at: [number, number]; shape?: WallShape }

/** Say what each pier, column or box in a wall should be. wall_posts.py redraws the floor from the answers. */
export function WallLabelPage() {
  const [floor, setFloor] = useState<Floor>('1')
  const [source, setSource] = useState(false)
  const [place, setPlace] = useState<Place>()
  const { data, error, retry } = useRead(wallFloorAtom(floor))
  const [{ labels, saved }, save] = useAtom(wallLabelsAtom)
  const shapes = data?.shapes ?? []
  const position = place?.shape ? shapes.indexOf(place.shape) : -1
  const own = labels.filter((l) => l.floor === floor)
  const label =
    place &&
    own.find((l) =>
      place.shape ? holds(place.shape, l.at) : Math.hypot(l.at[0] - place.at[0], l.at[1] - place.at[1]) < 150,
    )
  const step = (by: number) => {
    const shape = shapes[(Math.max(position, by < 0 ? 0 : -1) + by + shapes.length) % shapes.length]
    if (shape) setPlace({ at: shape.at, shape })
  }
  return (
    <div className="flex h-full min-h-0 flex-col bg-background pt-[var(--pgmaps-toolbar-top)] md:pt-0">
      <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
        <Button size="sm" variant="outline" asChild>
          <Link to="?view=plan">
            <ArrowLeft /> Campus
          </Link>
        </Button>
        <h1 className="text-sm font-semibold sm:text-base">Wall labels</h1>
        <Button
          size="sm"
          variant="outline"
          disabled={!labels.length}
          onClick={() => downloadText(JSON.stringify(labels) + '\n', 'wall-labels.json', 'application/json')}
        >
          <Download /> Export ({labels.length})
        </Button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <aside className="flex max-h-[48%] shrink-0 flex-col gap-4 overflow-auto border-t p-4 md:max-h-none md:w-[21rem] md:border-t-0 md:border-r">
          <SelectField
            label="Floor"
            value={floor}
            onChange={(e) => {
              setFloor(e.target.value as Floor)
              setPlace(undefined)
            }}
          >
            {floors.map((f) => (
              <option key={f} value={f}>
                {f === 'B' ? 'Basement' : 'Floor ' + f}
              </option>
            ))}
          </SelectField>
          <SegmentedControl
            label="Compare drawings"
            size="sm"
            value={source ? 'source' : 'map'}
            onChange={(v) => setSource(v === 'source')}
            options={[
              { value: 'map', label: 'On the map' },
              { value: 'source', label: 'Before' },
            ]}
          />
          <div className="flex items-center justify-between gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-label="Previous shape"
              disabled={!shapes.length}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <span className="text-sm font-medium tabular-nums">
              {position < 0 ? shapes.length + ' changed shapes' : position + 1 + ' of ' + shapes.length}
            </span>
            <Button
              size="sm"
              variant="outline"
              aria-label="Next shape"
              disabled={!shapes.length}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
          </div>
          {place ? (
            <div className="space-y-2">
              <p className="text-sm">
                {place.shape ? 'Drawn now: ' + wallActions[place.shape.action] : 'Nothing is changed here yet.'}
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="What this should be">
                {(Object.keys(wallActions) as WallAction[]).map((action) => (
                  <Button
                    key={action}
                    size="sm"
                    variant={label?.action === action ? 'default' : 'outline'}
                    aria-pressed={label?.action === action}
                    onClick={() =>
                      save(relabel(labels, floor, place.at, place.shape, label?.action === action ? undefined : action))
                    }
                  >
                    {wallActions[action]}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Select an outlined shape, or any column or box in a wall.</p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {saved
              ? 'Labels stay in this browser until you export them.'
              : 'Storage unavailable. Export before leaving.'}{' '}
            Put the file in src/pages/dev-indoor-maps and run scripts/indoor-maps/wall_posts.py to redraw the walls.
          </p>
        </aside>
        {error ? (
          <InlineAlert title="Floor unavailable" tone="warning">
            {error}
            <Button variant="outline" size="sm" onClick={retry}>
              Retry
            </Button>
          </InlineAlert>
        ) : data ? (
          <Plan
            key={floor}
            faces={source ? data.original : data.map}
            shapes={shapes}
            labels={own}
            place={place}
            onPick={setPlace}
          />
        ) : (
          <p role="status" className="p-4">
            Opening the floor…
          </p>
        )}
      </div>
    </div>
  )
}

function Plan({
  faces,
  shapes,
  labels,
  place,
  onPick,
}: {
  faces: FlatFaces
  shapes: WallShape[]
  labels: WallLabel[]
  place?: Place
  onPick: (place: Place) => void
}) {
  const holder = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height } = useElementSize(holder, { initial: { width: 800, height: 600 } })
  const appearance = drawingAppearance(useDark())
  const whole = useMemo(() => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let i = 0; i < faces.corners.length; i += 2) {
      left = Math.min(left, faces.corners[i])
      right = Math.max(right, faces.corners[i])
      top = Math.min(top, faces.corners[i + 1])
      bottom = Math.max(bottom, faces.corners[i + 1])
    }
    return { left, top, right, bottom }
  }, [faces])
  /** Millimetres per pixel; undefined shows the whole floor. */
  const [view, setView] = useState<{ x: number; z: number; mm: number }>()
  const [aimed, setAimed] = useState<WallShape>()
  const fit = Math.max((whole.right - whole.left) / width, (whole.bottom - whole.top) / height) * 1.05
  // Stepping through the list brings each shape into view. A click leaves the plan where it is.
  if (place?.shape && place.shape !== aimed) {
    setAimed(place.shape)
    const [x, z] = place.shape.at
    if (!view || Math.abs(x - view.x) > (width * view.mm) / 2 || Math.abs(z - view.z) > (height * view.mm) / 2)
      setView({ x, z, mm: Math.min(view?.mm ?? 20, 20) })
  }
  const { x, z, mm } = view ?? { x: (whole.left + whole.right) / 2, z: (whole.top + whole.bottom) / 2, mm: fit }

  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const ratio = window.devicePixelRatio || 1
    canvas.current!.width = width * ratio
    canvas.current!.height = height * ratio
    const [left, top] = [x - (width * mm) / 2, z - (height * mm) / 2]
    const [right, bottom] = [left + width * mm, top + height * mm]
    const scale = ratio / mm
    context.setTransform(scale, 0, 0, scale, -left * scale, -top * scale)
    context.fillStyle = appearance.paper
    context.fillRect(left, top, right - left, bottom - top)
    const { corners: c, colours } = faces
    let colour = -1
    const flush = () => {
      if (colour < 0) return
      context.fillStyle = context.strokeStyle = '#' + colour.toString(16).padStart(6, '0')
      context.fill()
    }
    for (let i = 0; i < colours.length; i++) {
      const k = 6 * i
      if (
        (c[k] < left && c[k + 2] < left && c[k + 4] < left) ||
        (c[k] > right && c[k + 2] > right && c[k + 4] > right) ||
        (c[k + 1] < top && c[k + 3] < top && c[k + 5] < top) ||
        (c[k + 1] > bottom && c[k + 3] > bottom && c[k + 5] > bottom)
      )
        continue
      // A colour change ends the run, so later and higher faces still cover lower ones.
      if (colours[i] !== colour) {
        flush()
        colour = colours[i]
        context.beginPath()
      }
      context.moveTo(c[k], c[k + 1])
      context.lineTo(c[k + 2], c[k + 3])
      context.lineTo(c[k + 4], c[k + 5])
      context.closePath()
    }
    flush()
  }, [faces, width, height, x, z, mm, appearance.paper])

  const wheel = useEffectEvent((e: WheelEvent) => {
    e.preventDefault()
    const box = holder.current!.getBoundingClientRect()
    const next = Math.max(1.5, Math.min(fit, mm * Math.exp(Math.max(-60, Math.min(60, e.deltaY)) / 300)))
    const [px, pz] = [e.clientX - box.left - width / 2, e.clientY - box.top - height / 2]
    setView({ x: x + px * (mm - next), z: z + pz * (mm - next), mm: next })
  })
  useEffect(() => {
    const node = holder.current!
    const zoom = (e: WheelEvent) => wheel(e)
    node.addEventListener('wheel', zoom, { passive: false })
    return () => node.removeEventListener('wheel', zoom)
  }, [])

  const drag = useRef<{ x: number; z: number; px: number; py: number; moved: boolean } | undefined>(undefined)
  const path = (ring: number[]) => 'M' + ring.reduce((d, v, i) => d + (i % 2 ? ',' : i ? 'L' : '') + v, '') + 'Z'
  return (
    <div ref={holder} className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
      <canvas
        ref={canvas}
        className="absolute inset-0 size-full"
        style={{ filter: appearance.filter }}
        aria-hidden="true"
      />
      <svg
        className="absolute inset-0 size-full cursor-grab touch-none select-none active:cursor-grabbing"
        aria-label="Floor plan. Select a shape in a wall."
        viewBox={[x - (width * mm) / 2, z - (height * mm) / 2, width * mm, height * mm].join(' ')}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x, z, px: e.clientX, py: e.clientY, moved: false }
        }}
        onPointerMove={(e) => {
          const from = drag.current
          if (!from) return
          const [dx, dy] = [e.clientX - from.px, e.clientY - from.py]
          if (!from.moved && Math.hypot(dx, dy) < 4) return
          from.moved = true
          setView({ x: from.x - dx * mm, z: from.z - dy * mm, mm })
        }}
        onPointerUp={(e) => {
          const from = drag.current
          drag.current = undefined
          if (!from || from.moved) return
          const box = e.currentTarget.getBoundingClientRect()
          const at: [number, number] = [
            x + (e.clientX - box.left - width / 2) * mm,
            z + (e.clientY - box.top - height / 2) * mm,
          ]
          const shape = shapes.find((s) => holds(s, at))
          setAimed(shape)
          onPick({ at: shape?.at ?? at, shape })
        }}
        onPointerCancel={() => {
          drag.current = undefined
        }}
      >
        {shapes.map((shape) => (
          <path
            key={shape.at.join()}
            d={path(shape.ring)}
            fill={mark[shape.action]}
            fillOpacity={shape === place?.shape ? 0.35 : 0.06}
            stroke={mark[shape.action]}
            strokeWidth={shape === place?.shape ? 3 : 1.25}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {place && !place.shape && (
          <circle cx={place.at[0]} cy={place.at[1]} r={9 * mm} fill="none" stroke={ink.start} strokeWidth={3 * mm} />
        )}
        {labels.map((l) => (
          <circle
            key={l.at.join()}
            cx={l.at[0]}
            cy={l.at[1]}
            r={6 * mm}
            fill={mark[l.action]}
            stroke="white"
            strokeWidth={2 * mm}
          >
            <title>{wallActions[l.action]}</title>
          </circle>
        ))}
      </svg>
    </div>
  )
}
