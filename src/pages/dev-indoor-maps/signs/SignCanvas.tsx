import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ZoomPan } from '@/components/ui/zoom-pan'
import type { SignDesign, SignItem, Spot } from './signArt'
import { handlesOf, movedItem, pulledItem, withPoint } from './signEdit'
import { drawingOf, onSheet } from './signSvg'

export type Chosen = { item: number; point?: string } | { block: number } | undefined

/** A press may move this far and still be a click, in pixels. */
const SLOP = 3
/** Room round the sign, as a share of its size. */
const ROOM = 0.08
const still = (width: number) => `calc(${width}px / var(--zoom-pan-scale, 1))`

interface Drag {
  start: Spot
  from: { x: number; y: number }
  item: number
  was: SignItem
  handle?: string
  field: string
  moved: boolean
}
let drags = 0

/** The drawing to edit: press a shape to choose and drag it, pull at its handles, press twice on a side for a point more. */
export function SignCanvas({
  design,
  says,
  chosen,
  onChoose,
  onChange,
  onSettle,
  onKeyDown,
}: {
  design: SignDesign
  says?: readonly string[]
  chosen: Chosen
  onChoose: (chosen: Chosen) => void
  onChange: (index: number, item: SignItem, field?: string) => void
  onSettle: () => void
  onKeyDown: (event: KeyboardEvent) => void
}) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag>(undefined)
  const { box, parts } = useMemo(() => drawingOf(design, says), [design, says])
  // The sheet stays while something is dragged past its edge, or everything would move under the pointer.
  const [held, setHeld] = useState<typeof box>()
  const [x, y, w, h] = held ?? box
  const room = Math.max(w, h) * ROOM
  const sheet = [x - room, y - room, w + 2 * room, h + 2 * room]
  const item = chosen && 'item' in chosen ? design.items[chosen.item] : undefined
  const point = chosen && 'item' in chosen ? chosen.point : undefined

  function spotOf(event: { clientX: number; clientY: number }): Spot {
    const at = svg.current!.getBoundingClientRect()
    const scale = Math.min(at.width / sheet[2], at.height / sheet[3])
    const [left, top] = [at.left + (at.width - sheet[2] * scale) / 2, at.top + (at.height - sheet[3] * scale) / 2]
    return [(sheet[0] + (event.clientX - left) / scale) / 1000, -(sheet[1] + (event.clientY - top) / scale) / 1000]
  }
  function press(event: PointerEvent, index: number, handle?: string) {
    if (event.button !== 0) return
    event.stopPropagation()
    svg.current?.setPointerCapture(event.pointerId)
    svg.current?.focus({ preventScroll: true })
    onChoose({ item: index, point: handle })
    setHeld(box)
    drag.current = {
      start: spotOf(event),
      from: { x: event.clientX, y: event.clientY },
      item: index,
      was: design.items[index],
      handle,
      field: 'drag ' + ++drags,
      moved: false,
    }
  }
  function move(event: PointerEvent) {
    const now = drag.current
    if (!now) return
    if (!now.moved && Math.hypot(event.clientX - now.from.x, event.clientY - now.from.y) < SLOP) return
    now.moved = true
    const to = spotOf(event)
    let [right, up] = [to[0] - now.start[0], to[1] - now.start[1]]
    // Straight along or straight up.
    if (event.shiftKey && Math.abs(right) > Math.abs(up)) up = 0
    else if (event.shiftKey) right = 0
    const handle = now.handle && handlesOf(now.was).find(({ id }) => id === now.handle)
    const next = handle
      ? pulledItem(now.was, handle.id, [handle.at[0] + right, handle.at[1] + up])
      : movedItem(now.was, right, up)
    onChange(now.item, next, now.field)
  }
  function drop() {
    if (drag.current?.moved) onSettle()
    drag.current = undefined
    setHeld(undefined)
  }
  return (
    <ZoomPan
      label="sign"
      maxScale={24}
      resetKey={design.id}
      doubleClick={false}
      className="h-full min-h-0 w-full bg-slate-300 dark:bg-slate-600"
    >
      <svg
        ref={svg}
        viewBox={sheet.join(' ')}
        className="block h-full w-full touch-none outline-none"
        tabIndex={0}
        role="application"
        aria-label={`Drawing of ${design.name}. Choose a shape in the list, then move it with the arrow keys.`}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          if (event.button === 0) onChoose(undefined)
        }}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        {parts.map(({ d, fill, item: index, block }, i) => (
          <path
            key={i}
            d={d}
            fill={fill}
            data-zoom-pan-ignore={index === undefined && block === undefined ? undefined : ''}
            className={index === undefined && block === undefined ? undefined : 'cursor-move'}
            onPointerDown={(event) => {
              if (index !== undefined) press(event, index)
              else if (block !== undefined && event.button === 0) {
                event.stopPropagation()
                onChoose({ block })
              }
            }}
            onDoubleClick={(event) => {
              const own = index === undefined ? undefined : design.items[index]
              if (index === undefined || (own?.type !== 'shape' && own?.type !== 'line')) return
              onChange(index, withPoint(own, spotOf(event)))
            }}
          />
        ))}
        {parts
          .filter(({ item: index, block }) =>
            !chosen ? false : 'item' in chosen ? index === chosen.item : block === chosen.block,
          )
          .map(({ d }) => (
            <g key={d} pointerEvents="none" fill="none" vectorEffect="non-scaling-stroke">
              <path
                d={d}
                className="stroke-white"
                vectorEffect="non-scaling-stroke"
                style={{ strokeWidth: still(3) }}
              />
              <path
                d={d}
                className="stroke-sky-600"
                vectorEffect="non-scaling-stroke"
                style={{ strokeWidth: still(1.5) }}
              />
            </g>
          ))}
        {item &&
          chosen &&
          'item' in chosen &&
          handlesOf(item).map(({ id, at }) => {
            const [a, b] = onSheet(at)
            const dot = `M${a} ${b}h0.01`
            return (
              <g key={id} data-zoom-pan-ignore="" data-handle={id} className="cursor-crosshair" strokeLinecap="round">
                <path
                  d={dot}
                  stroke="transparent"
                  vectorEffect="non-scaling-stroke"
                  style={{ strokeWidth: still(18) }}
                  pointerEvents="stroke"
                  onPointerDown={(event) => press(event, chosen.item, id)}
                />
                <path
                  d={dot}
                  className="stroke-sky-600"
                  vectorEffect="non-scaling-stroke"
                  style={{ strokeWidth: still(11) }}
                  pointerEvents="none"
                />
                <path
                  d={dot}
                  className={id === point ? 'stroke-amber-300' : 'stroke-white'}
                  vectorEffect="non-scaling-stroke"
                  style={{ strokeWidth: still(7) }}
                  pointerEvents="none"
                />
              </g>
            )
          })}
      </svg>
    </ZoomPan>
  )
}
