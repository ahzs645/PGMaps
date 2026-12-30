/**
 * The open photo beside another one, with a line between each thing that the matcher found in both. The point under
 * the pointer is shown enlarged from both photos, to see whether it is the same thing.
 */
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { SpotCrop } from '@/components/photo-matching/SpotCrop'
import { Button } from '@/components/ui/button'
import { NumericRangeField } from '@/components/ui/numeric-range-field'
import { fitBox } from '@/components/ui/zoomPanView'
import { useElementSize } from '@/hooks/useElementSize'
import type { Around } from '../around'
import { useFullPhoto } from '../desk/useFullPhoto'
import type { LibraryPhoto } from '../library'
import { PhotosAround } from '../PhotosAround'
import { middle, pointsOff, type PairPoints } from './pairs'
import { dashOf, degrees, pointColours, stateOfPoint, type PointState } from './pointColours'

const GAP = 12
/** How near the pointer must be to a point to take it up, pixels. */
const NEAR = 28
const GLASS = { width: 200, height: 132 }
const ZOOMS = { least: 0.03, start: 0.08, most: 0.3 }

export function PairView({
  photo,
  other,
  points,
  share,
  trouble,
  urls,
  around,
  onOther,
}: {
  photo: LibraryPhoto
  other: LibraryPhoto
  /** What they share, the open photo first. None while it is worked out. */
  points?: PairPoints
  share?: number
  trouble: string
  urls: ReadonlyMap<string, string>
  /** Others to compare it with. */
  around: readonly Around[]
  onOther: (id: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const space = useElementSize(box, { box: 'content' })
  const [most, setMost] = useState(60)
  const [onlyOff, setOnlyOff] = useState(false)
  const [glass, setGlass] = useState(ZOOMS.start)
  /** The point that is enlarged: under the pointer, or the one that was clicked. */
  const [held, setHeld] = useState<{ of: PairPoints; at: number; pinned?: boolean }>()
  const srcs = [useFullPhoto(photo.id) ?? urls.get(photo.id), useFullPhoto(other.id) ?? urls.get(other.id)]
  const off = useMemo(
    () => (points && photo.camera && other.camera ? pointsOff(points, photo.camera, other.camera) : undefined),
    [points, photo.camera, other.camera],
  )
  const sizes = [photo, other].map(({ width = 3, height = 4 }, i) => points?.sizes[i] ?? { width, height })
  const shapes = sizes.map(({ width, height }) => width / height)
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
  const on = (which: 0 | 1, [x, y]: readonly [number, number]) => ({
    x: boxes[which].left + (x / sizes[which].width) * boxes[which].width,
    y: boxes[which].top + (y / sizes[which].height) * boxes[which].height,
  })
  const shown = useMemo(() => {
    const all = (points?.matches ?? []).map((_, i) => i)
    return (onlyOff && off ? all.filter((i) => stateOfPoint(off[i]) === 'off') : all).slice(0, most)
  }, [points, off, onlyOff, most])
  const at = held && held.of === points && shown.includes(held.at) ? held.at : shown[0]
  const chosen = at === undefined ? undefined : points?.matches[at]
  const step = (by: number) => {
    if (!points || at === undefined) return
    const next = shown[(shown.indexOf(at) + by + shown.length) % shown.length]
    setHeld({ of: points, at: next, pinned: true })
  }
  const nearest = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const [x, y] = [event.clientX - rect.left, event.clientY - rect.top]
    let best: number | undefined
    let least = NEAR
    for (const i of shown)
      for (const which of [0, 1] as const) {
        const end = on(which, points!.matches[i][which])
        const away = Math.hypot(end.x - x, end.y - y)
        if (away < least) [best, least] = [i, away]
      }
    return best
  }
  const states = new Map<PointState, number>()
  for (const one of off ?? []) states.set(stateOfPoint(one), (states.get(stateOfPoint(one)) ?? 0) + 1)
  const wrong = states.get('off') ?? 0
  const said = trouble
    ? trouble
    : !points
      ? `Comparing the two photos…${share ? ` ${Math.round(share * 100)}%` : ''}`
      : !points.matches.length
        ? 'The matcher found nothing that is in both. Choose another photo below.'
        : `${points.matches.length} points in both. ${
            off
              ? wrong
                ? `The two cameras agree with ${points.matches.length - wrong || 'none'} of them. They are off by ${degrees(middle(off)!)} in the middle.`
                : 'The two cameras agree with all of them.'
              : 'Whether the cameras agree shows once both photos have a place and a direction.'
          }`
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div
        ref={box}
        data-testid="pair-view"
        className="relative min-h-0 flex-1 cursor-crosshair overflow-hidden rounded-md bg-muted/60"
        onPointerMove={(event) => {
          if (!points || held?.pinned) return
          const one = nearest(event)
          if (one !== undefined && one !== at) setHeld({ of: points, at: one })
        }}
        onPointerDown={(event) => {
          if (!points) return
          const one = nearest(event)
          setHeld(one === undefined ? undefined : { of: points, at: one, pinned: true })
        }}
      >
        {boxes.map(
          ({ left, top, width, height }, i) =>
            srcs[i] && (
              <img
                key={i}
                src={srcs[i]}
                alt={(i ? other : photo).title ?? (i ? other : photo).name}
                draggable={false}
                className="absolute select-none rounded-sm"
                style={{ left, top, width, height }}
              />
            ),
        )}
        {points && (
          <svg aria-hidden className="pointer-events-none absolute inset-0 size-full">
            {[...shown.filter((i) => i !== at), ...(at === undefined ? [] : [at])].map((i) => {
              const [a, b] = [on(0, points.matches[i][0]), on(1, points.matches[i][1])]
              const state = stateOfPoint(off?.[i])
              const strong = i === at
              return (
                <g key={i} stroke={pointColours[state]} fill="none" opacity={strong ? 1 : 0.6}>
                  {strong && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="white" strokeWidth={5} />}
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    strokeWidth={strong ? 2.5 : 1}
                    strokeDasharray={dashOf(state)}
                  />
                  {[a, b].map((end, j) => (
                    <circle
                      key={j}
                      cx={end.x}
                      cy={end.y}
                      r={strong ? 7 : 3}
                      strokeWidth={strong ? 2.5 : 1.5}
                      fill={strong ? 'none' : 'white'}
                    />
                  ))}
                </g>
              )
            })}
          </svg>
        )}
      </div>
      <p role="status" className="text-xs text-muted-foreground">
        {said}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {[0, 1].map((which) => {
          const pixel = chosen?.[which]
          const { width, height } = sizes[which]
          return (
            <SpotCrop
              key={which}
              box={GLASS}
              width={width}
              height={height}
              x={pixel ? pixel[0] / width : 0.5}
              y={pixel ? pixel[1] / height : 0.5}
              share={glass}
            >
              {pixel && srcs[which] && <img src={srcs[which]} alt="" className="block size-full" />}
            </SpotCrop>
          )
        })}
        <div className="min-w-44 flex-1 space-y-2 text-xs">
          <div className="flex items-center gap-1">
            <Button
              size="icon-xs"
              variant="outline"
              aria-label="The point before"
              disabled={!chosen}
              onClick={() => step(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              size="icon-xs"
              variant="outline"
              aria-label="The next point"
              disabled={!chosen}
              onClick={() => step(1)}
            >
              <ChevronRight />
            </Button>
            <span className="ml-1 tabular-nums">
              {at === undefined
                ? 'No point'
                : `Point ${shown.indexOf(at) + 1} of ${shown.length}${off ? `, off by ${degrees(off[at])}` : ''}`}
            </span>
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
              disabled={!wrong}
              onClick={() => setOnlyOff(!onlyOff)}
            >
              Only those off ({wrong})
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
              {state === 'agrees' ? 'The cameras agree' : state === 'off' ? 'More than 1° off' : 'In both photos'}
            </li>
          ))}
        </ul>
      </div>
      {!!around.length && <PhotosAround around={around} urls={urls} marked={[other.id]} onOpen={onOther} />}
    </div>
  )
}
