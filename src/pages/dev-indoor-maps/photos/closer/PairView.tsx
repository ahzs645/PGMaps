/**
 * The open photo beside another picture, another photo or the model, with a line between each thing that is in both. A
 * point can be moved, taken away or added, and many are chosen at once by drawing a loop round them. The one under the
 * pointer is shown enlarged from both, to see whether it is the same thing.
 */
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, LassoSelect, MapPinPlus, RotateCcw, Trash2, Undo2 } from 'lucide-react'
import { SpotCrop } from '@/components/photo-matching/SpotCrop'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { fitBox } from '@/components/ui/zoomPanView'
import { useElementSize } from '@/hooks/useElementSize'
import { inLoop, type End, type PairedPoint, type Share } from './points'
import { dashOf, degrees, pointColours, stateOfPoint } from './pointColours'

const GAP = 12
/** How near the pointer must be to a point to show it, and to take hold of it, pixels. */
const NEAR = 28
const GRAB = 14
/** A hand may slip this far in a click, pixels. */
const STILL = 4
const GLASS = { width: 200, height: 132 }
const ZOOMS = { least: 0.03, start: 0.08, most: 0.3 }
const ENDS = ['a', 'b'] as const

export interface PairSide {
  name: string
  src?: string
  width: number
  height: number
}
type Tool = 'choose' | 'add'
type Drag =
  | { what: 'loop'; line: [number, number][]; more: boolean }
  | { what: 'move'; id: string; end: End; from: [number, number]; to?: Share }

export function PairView({
  sides,
  points,
  off,
  said,
  over,
  locked,
  onAdd,
  onMove,
  onRemove,
  onUndo,
  onRestart,
  actions,
  children,
}: {
  sides: readonly [PairSide, PairSide]
  /** The strongest first. */
  points: readonly PairedPoint[]
  /** Degrees that each is off, where that can be told. */
  off?: readonly number[]
  /** What there is to say of them all. */
  said: string
  /** Lies over the pictures, as while they are compared. */
  over?: ReactNode
  locked: boolean
  onAdd: (a: Share, b: Share) => void
  onMove: (id: string, end: End, to: Share) => void
  onRemove: (ids: ReadonlySet<string>) => void
  /** Takes back the last change. */
  onUndo?: () => void
  /** Takes them all back. */
  onRestart?: () => void
  /** What can be done with them. */
  actions?: ReactNode
  /** Below it all. */
  children?: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const space = useElementSize(box, { box: 'content' })
  const [tool, setTool] = useState<Tool>('choose')
  const [most, setMost] = useState(60)
  const [onlyOff, setOnlyOff] = useState(false)
  const [glass, setGlass] = useState(ZOOMS.start)
  /** The point that is enlarged: under the pointer, or the one that was clicked. */
  const [held, setHeld] = useState<{ id: string; pinned?: boolean }>()
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [drag, setDrag] = useState<Drag>()
  /** One end of a new point, before the other is said. */
  const [begun, setBegun] = useState<{ end: End; at: Share }>()

  const shapes = sides.map(({ width, height }) => width / height)
  // Beside each other or one over the other, whichever shows them larger.
  const across = shapes.map((shape) => fitBox({ width: (space.width - GAP) / 2, height: space.height }, shape))
  const down = shapes.map((shape) => fitBox({ width: space.width, height: (space.height - GAP) / 2 }, shape))
  const area = (boxes: typeof across) => Math.min(...boxes.map(({ width, height }) => width * height))
  const stacked = area(down) > area(across)
  const boxes = (stacked ? down : across).map((one, i) => ({
    ...one,
    left: stacked
      ? (space.width - one.width) / 2
      : i
        ? space.width / 2 + GAP / 2
        : space.width / 2 - GAP / 2 - one.width,
    top: stacked
      ? i
        ? space.height / 2 + GAP / 2
        : space.height / 2 - GAP / 2 - one.height
      : (space.height - one.height) / 2,
  }))
  const place = (end: End, { x, y }: Share): [number, number] => {
    const { left, top, width, height } = boxes[end === 'a' ? 0 : 1]
    return [left + x * width, top + y * height]
  }
  /** Where the pointer is, and in which picture. One that was left while something is dragged stays at its edge. */
  const share = (end: End, [x, y]: readonly [number, number]): Share => {
    const { left, top, width, height } = boxes[end === 'a' ? 0 : 1]
    const within = (value: number) => Math.min(1, Math.max(0, value))
    return { x: within((x - left) / width), y: within((y - top) / height) }
  }
  const under = ([x, y]: readonly [number, number]) =>
    ENDS.find((_, i) => {
      const { left, top, width, height } = boxes[i]
      return x >= left && y >= top && x <= left + width && y <= top + height
    })

  const offOf = useMemo(() => new Map(points.map(({ id }, i) => [id, off?.[i]])), [points, off])
  const wrong = useMemo(
    () => new Set(points.flatMap(({ id }) => (stateOfPoint(offOf.get(id)) === 'off' ? [id] : []))),
    [points, offOf],
  )
  const shown = useMemo(() => {
    const all = onlyOff && wrong.size ? points.filter(({ id }) => wrong.has(id)) : points
    // A person's own are never among those left out.
    return [...all.filter(({ own }) => own), ...all.filter(({ own }) => !own)].slice(0, most)
  }, [points, wrong, onlyOff, most])
  const at = shown.find(({ id }) => id === held?.id) ?? shown[0]
  const picked = useMemo(() => shown.filter(({ id }) => chosen.has(id)), [shown, chosen])
  const step = (by: number) => {
    if (!at) return
    setHeld({ id: shown[(shown.indexOf(at) + by + shown.length) % shown.length].id, pinned: true })
  }
  const remove = (ids: ReadonlySet<string>) => {
    if (locked || !ids.size) return
    onRemove(ids)
    setChosen(new Set())
    setHeld(undefined)
  }

  const where = (event: PointerEvent<HTMLDivElement>): [number, number] => {
    const rect = event.currentTarget.getBoundingClientRect()
    return [event.clientX - rect.left, event.clientY - rect.top]
  }
  const nearest = ([x, y]: readonly [number, number], within: number) => {
    let best: { id: string; end: End } | undefined
    let least = within
    for (const point of shown)
      for (const end of ENDS) {
        const spot = point[end]
        if (!spot) continue
        const [px, py] = place(end, spot)
        const away = Math.hypot(px - x, py - y)
        if (away < least) [best, least] = [{ id: point.id, end }, away]
      }
    return best
  }
  function press(event: PointerEvent<HTMLDivElement>) {
    if (event.button || over) return
    event.currentTarget.focus({ preventScroll: true })
    const pointer = where(event)
    const more = event.shiftKey || event.metaKey || event.ctrlKey
    const near = nearest(pointer, GRAB)
    if (tool === 'add' && !locked) {
      const end = under(pointer)
      if (!end) return
      const spot = share(end, pointer)
      if (!begun || begun.end === end) return setBegun({ end, at: spot })
      setBegun(undefined)
      return end === 'b' ? onAdd(begun.at, spot) : onAdd(spot, begun.at)
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    if (!near) return setDrag({ what: 'loop', line: [pointer], more })
    setHeld({ id: near.id, pinned: true })
    if (more) {
      const next = new Set(chosen)
      if (!next.delete(near.id)) next.add(near.id)
      return setChosen(next)
    }
    setChosen(new Set([near.id]))
    if (!locked) setDrag({ what: 'move', ...near, from: pointer })
  }
  function follow(event: PointerEvent<HTMLDivElement>) {
    const pointer = where(event)
    if (drag?.what === 'loop') return setDrag({ ...drag, line: [...drag.line, pointer] })
    if (drag?.what === 'move') {
      const moved = drag.to || Math.hypot(pointer[0] - drag.from[0], pointer[1] - drag.from[1]) > STILL
      return moved ? setDrag({ ...drag, to: share(drag.end, pointer) }) : undefined
    }
    if (held?.pinned) return
    const near = nearest(pointer, NEAR)
    if (near && near.id !== at?.id) setHeld({ id: near.id })
  }
  function release() {
    if (drag?.what === 'move' && drag.to) onMove(drag.id, drag.end, drag.to)
    if (drag?.what === 'loop') {
      const { line, more } = drag
      const [xs, ys] = [line.map(([x]) => x), line.map(([, y]) => y)]
      const drawn = Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) > 2 * STILL
      const inside = drawn ? inLoop(shown, line, place) : []
      setChosen(new Set([...(more ? chosen : []), ...inside]))
      if (!drawn) setHeld(undefined)
    }
    setDrag(undefined)
  }
  function key(event: KeyboardEvent) {
    const typed = event.target instanceof HTMLInputElement
    if (typed) return
    if (event.key === 'Delete' || event.key === 'Backspace') remove(chosen)
    else if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey) && !event.shiftKey) onUndo?.()
    else if (event.key === 'Escape' && (begun || chosen.size)) {
      setBegun(undefined)
      setChosen(new Set())
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  const ends = (point: PairedPoint) =>
    drag?.what === 'move' && drag.to && drag.id === point.id ? { ...point, [drag.end]: drag.to } : point
  const now = at && ends(at)
  const hint = locked
    ? undefined
    : begun
      ? `Now click the same thing in ${begun.end === 'a' ? 'the picture on the other side' : 'the open photo'}.`
      : tool === 'add'
        ? 'Click a thing in one picture, then the same thing in the other.'
        : 'Draw a loop round points to choose them, or drag a point to move it.'
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" onKeyDown={key}>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<Tool>
          label="What a press on the pictures does"
          size="sm"
          value={tool}
          onChange={(next) => {
            setTool(next)
            setBegun(undefined)
          }}
          options={[
            {
              value: 'choose',
              label: 'Choose',
              icon: LassoSelect,
            },
            {
              value: 'add',
              label: 'Add',
              icon: MapPinPlus,
            },
          ]}
        />
        <Button size="xs" variant="outline" disabled={locked || !picked.length} onClick={() => remove(chosen)}>
          <Trash2 /> Remove{picked.length ? ` ${picked.length}` : ''}
        </Button>
        <Button
          size="xs"
          variant="outline"
          disabled={locked || !picked.length || picked.length === points.length}
          onClick={() => remove(new Set(points.flatMap(({ id }) => (chosen.has(id) ? [] : [id]))))}
        >
          Keep only {picked.length || 'these'}
        </Button>
        <Button size="xs" variant="outline" disabled={locked || !wrong.size} onClick={() => remove(wrong)}>
          Remove off ({wrong.size})
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Undo"
          title="Undo the last change"
          disabled={locked || !onUndo}
          onClick={onUndo}
        >
          <Undo2 />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label="Automatic points again"
          title="The automatic points again, without your changes"
          disabled={locked || !onRestart}
          onClick={onRestart}
        >
          <RotateCcw />
        </Button>
        {actions}
      </div>
      <div
        ref={box}
        data-testid="pair-view"
        role="group"
        aria-label="The two pictures and the points in both"
        tabIndex={0}
        className="relative min-h-0 flex-1 cursor-crosshair touch-none overflow-hidden rounded-md bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        onPointerDown={press}
        onPointerMove={follow}
        onPointerUp={release}
        onPointerCancel={() => setDrag(undefined)}
      >
        {boxes.map(
          (style, i) =>
            sides[i].src && (
              <img
                key={i}
                src={sides[i].src}
                alt={sides[i].name}
                draggable={false}
                className="absolute select-none rounded-sm"
                style={style}
              />
            ),
        )}
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
          {[...shown.filter((point) => point !== at), ...(at ? [at] : [])].map((point) => {
            const { id, a, b, own } = ends(point)
            const from = place('a', a)
            const to = b && place('b', b)
            const state = stateOfPoint(offOf.get(id))
            const strong = point === at || chosen.has(id)
            return (
              <g key={id} stroke={pointColours[state]} fill="none" opacity={strong ? 1 : 0.6}>
                {to &&
                  [
                    ...(strong ? [{ stroke: 'white', strokeWidth: 5 }] : []),
                    { strokeWidth: strong ? 2.5 : 1, strokeDasharray: dashOf(state) },
                  ].map((look, i) => <line key={i} x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} {...look} />)}
                {[from, ...(to ? [to] : [])].map(([x, y], i) => (
                  <g key={i}>
                    {chosen.has(id) && <circle cx={x} cy={y} r={11} stroke="white" strokeWidth={5} />}
                    {chosen.has(id) && <circle cx={x} cy={y} r={11} strokeWidth={2} />}
                    <circle
                      cx={x}
                      cy={y}
                      r={own ? 5 : point === at ? 7 : 3}
                      strokeWidth={own || strong ? 2.5 : 1.5}
                      fill={own ? pointColours[state] : point === at ? 'none' : 'white'}
                    />
                    {own && <circle cx={x} cy={y} r={6.5} stroke="white" strokeWidth={1.5} />}
                  </g>
                ))}
              </g>
            )
          })}
          {begun && (
            <circle
              cx={place(begun.end, begun.at)[0]}
              cy={place(begun.end, begun.at)[1]}
              r={8}
              fill="none"
              stroke="#d946ef"
              strokeWidth={3}
            />
          )}
          {drag?.what === 'loop' && drag.line.length > 1 && (
            <polygon
              points={drag.line.map((spot) => spot.join(',')).join(' ')}
              fill="#d946ef"
              fillOpacity={0.12}
              stroke="#d946ef"
              strokeWidth={2}
              strokeDasharray="6 4"
            />
          )}
        </svg>
        {over}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {[said, hint].filter(Boolean).join(' ')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {sides.map(({ src, width, height }, i) => {
          const end = ENDS[i]
          const spot = (begun?.end === end ? begun.at : undefined) ?? (begun ? undefined : now?.[end])
          return (
            <SpotCrop
              key={end}
              box={GLASS}
              width={width}
              height={height}
              x={spot?.x ?? 0.5}
              y={spot?.y ?? 0.5}
              share={glass}
            >
              {spot && src && <img src={src} alt="" className="block size-full" />}
            </SpotCrop>
          )
        })}
        <div className="min-w-44 flex-1 space-y-2 text-xs">
          <div className="flex items-center gap-1">
            <Button
              size="icon-xs"
              variant="outline"
              aria-label="The point before"
              disabled={!at}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button size="icon-xs" variant="outline" aria-label="The next point" disabled={!at} onClick={() => step(1)}>
              <ChevronRight />
            </Button>
            <span className="ml-1 tabular-nums">
              {!at
                ? 'No point'
                : `Point ${shown.indexOf(at) + 1} of ${shown.length}${
                    offOf.get(at.id) === undefined ? '' : `, off by ${degrees(offOf.get(at.id)!)}`
                  }`}
            </span>
            {at && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Remove this point"
                disabled={locked}
                onClick={() => {
                  const next = shown[shown.indexOf(at) + 1]
                  remove(new Set([at.id]))
                  if (next) setHeld({ id: next.id, pinned: true })
                }}
              >
                <Trash2 />
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <NumericRangeField
              className="w-28"
              label="Enlarge"
              unit="×"
              min={Math.round(1 / ZOOMS.most)}
              max={Math.round(1 / ZOOMS.least)}
              step={1}
              value={Math.round(1 / glass)}
              onChange={(times) => setGlass(1 / times)}
            />
            <NumericRangeField
              className="w-28"
              label="Lines"
              min={10}
              max={300}
              step={10}
              value={most}
              onChange={setMost}
            />
            <Button
              size="xs"
              variant={onlyOff ? 'default' : 'outline'}
              aria-pressed={onlyOff}
              disabled={!wrong.size && !onlyOff}
              onClick={() => setOnlyOff(!onlyOff)}
            >
              Only those off
            </Button>
          </div>
        </div>
        <ul className="space-y-1 text-xs text-muted-foreground" aria-label="What the lines mean">
          {(off ? (['agrees', 'off'] as const) : (['unknown'] as const)).map((state) => (
            <li key={state} className="flex items-center gap-1.5">
              <svg aria-hidden width={22} height={6}>
                <line
                  x1={0}
                  y1={3}
                  x2={22}
                  y2={3}
                  stroke={pointColours[state]}
                  strokeWidth={2.5}
                  strokeDasharray={dashOf(state)}
                />
              </svg>
              {state === 'agrees' ? 'The cameras agree' : state === 'off' ? 'More than 1° off' : 'In both pictures'}
            </li>
          ))}
        </ul>
      </div>
      {children}
    </div>
  )
}
