import { useEffect, useRef, type PointerEvent } from 'react'
import type { PointSceneHandle } from '@pgmaps/geo-toolkit/visualizations/react'
import type { ReadonlyRef } from '@/lib/readonlyRef'
import type { Coordinates } from '../cloud'
import type { SceneController } from '../useScene'
import { moveSide, type ClipBox } from './clip'
import { useFollowScene } from './placement'

const SIDES = [0, 1, 2].flatMap((axis) => (['low', 'high'] as const).map((side) => ({ axis, side })))
/** Nearly end on, a small movement of the hand would send a side across the plot. */
const LEAST_PIXELS = 0.15

/** A handle in the middle of each side of the box. The card's sliders do the same from the keyboard. */
export function ClipHandles({
  c,
  box,
  scene,
}: {
  c: SceneController
  box: ClipBox
  scene: ReadonlyRef<PointSceneHandle>
}) {
  const holder = useRef<HTMLDivElement>(null)
  /** Where a side's middle is and how far, in pixels, a metre outwards along its axis moves it. */
  const locate = ({ axis, side }: (typeof SIDES)[number]) => {
    const middle = box.low.map((v, i) => (v + box.high[i]) / 2) as Coordinates
    middle[axis] = box[side][axis]
    const beside = [...middle] as Coordinates
    beside[axis] += 1
    const a = scene.current?.project(middle, true),
      b = scene.current?.project(beside, true)
    return a && b ? { at: a, step: [b[0] - a[0], b[1] - a[1]] } : null
  }
  useFollowScene(holder, () => {
    holder.current?.querySelectorAll('span').forEach((handle, i) => {
      const place = locate(SIDES[i])
      const shown = place && Math.hypot(...place.step) > LEAST_PIXELS
      handle.style.visibility = shown ? 'visible' : 'hidden'
      if (!shown) return
      const [x, y] = place.at
      const turn = Math.atan2(place.step[1], place.step[0])
      handle.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${turn}rad)`
    })
  })
  const drag = useRef<{ x: number; y: number; step: number[]; value: number } | null>(null)
  // A large cloud takes longer to filter than the pointer takes to move. Once per frame is enough.
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])
  const move = (e: PointerEvent, { axis, side }: (typeof SIDES)[number]) => {
    const from = drag.current
    if (!from) return
    const [dx, dy] = from.step
    const metres = ((e.clientX - from.x) * dx + (e.clientY - from.y) * dy) / (dx * dx + dy * dy)
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() =>
      c.filter({ box: moveSide(c.cloud, box, axis, side, from.value + metres) }),
    )
  }
  return (
    <div ref={holder} aria-hidden className="pointer-events-none absolute inset-0 z-[1] overflow-hidden">
      {SIDES.map((place) => (
        <span
          key={place.axis + place.side}
          data-clip-handle={place.axis + place.side}
          className="pointer-events-auto absolute left-0 top-0 h-3 w-5 cursor-grab touch-none rounded-full border-2 border-white bg-teal-700 shadow-lg after:absolute after:-inset-3 active:cursor-grabbing"
          onPointerDown={(e) => {
            const found = locate(place)
            if (!found || e.button) return
            e.preventDefault()
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { x: e.clientX, y: e.clientY, step: found.step, value: box[place.side][place.axis] }
          }}
          onPointerMove={(e) => move(e, place)}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
        />
      ))}
    </div>
  )
}
