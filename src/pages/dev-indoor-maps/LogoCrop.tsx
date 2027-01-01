import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { moveBox, resizeBox, squareBox, stretchBox, type Corner } from './logoCrop'
import type { Box } from './logoSizes'

const corners: { id: Corner; className: string }[] = [
  { id: 'nw', className: '-left-3 -top-3 cursor-nwse-resize' },
  { id: 'ne', className: '-right-3 -top-3 cursor-nesw-resize' },
  { id: 'sw', className: '-bottom-3 -left-3 cursor-nesw-resize' },
  { id: 'se', className: '-bottom-3 -right-3 cursor-nwse-resize' },
]
const arrows: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/**
 * The part of a logo that a small size shows. Drag it, or its corners. `onChange` is called when it is let go, and
 * `onDraw` all the while, for the previews.
 */
export function LogoCrop({
  url,
  whole,
  box,
  onDraw,
  onChange,
}: {
  url: string
  whole: Box
  box: Box
  onDraw: (box: Box) => void
  onChange: (box: Box, field?: string) => void
}) {
  const field = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<{ x: number; y: number; from: Box; corner?: Corner }>()
  const [square, setSquare] = useState(() => Math.abs(box[2] / box[3] - 1) < 0.02)
  // Room round the logo, for an area that starts a little outside it.
  const room = Math.max(whole[2], whole[3]) * 0.12
  const view: Box = [whole[0] - room, whole[1] - room, whole[2] + 2 * room, whole[3] + 2 * room]
  const place = ([x, y, width, height]: Box) => ({
    left: (100 * (x - view[0])) / view[2] + '%',
    top: (100 * (y - view[1])) / view[3] + '%',
    width: (100 * width) / view[2] + '%',
    height: (100 * height) / view[3] + '%',
  })
  const units = () => view[2] / field.current!.getBoundingClientRect().width
  const at = (e: PointerEvent) => {
    if (!held) return undefined
    const by: [number, number] = [(e.clientX - held.x) * units(), (e.clientY - held.y) * units()]
    return held.corner ? stretchBox(held.from, held.corner, by, square, view) : moveBox(held.from, by, view)
  }
  const hold = (corner?: Corner) => (e: PointerEvent<HTMLElement>) => {
    if (e.button) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    setHeld({ x: e.clientX, y: e.clientY, from: box, corner })
  }
  const drag = {
    onPointerMove: (e: PointerEvent) => {
      const next = at(e)
      if (next) onDraw(next)
    },
    onPointerUp: (e: PointerEvent) => {
      const next = at(e)
      if (!next) return
      setHeld(undefined)
      if (e.clientX !== held!.x || e.clientY !== held!.y) onChange(next)
    },
    onPointerCancel: () => {
      onDraw(held?.from ?? box)
      setHeld(undefined)
    },
  }
  const step = Math.max(whole[2], whole[3]) / 100
  const size = (by: number) => onChange(resizeBox(box, by, view), 'size')
  const onKeyDown = (e: KeyboardEvent) => {
    const way = arrows[e.key]
    if (way) {
      const far = e.shiftKey ? 5 : 1
      onChange(moveBox(box, [way[0] * step * far, way[1] * step * far], view), 'move')
    } else if (e.key === '+' || e.key === '=') size(1.05)
    else if (e.key === '-') size(1 / 1.05)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div className="space-y-2">
      <div className="grid place-items-center rounded-md border bg-white">
        <div
          ref={field}
          className="relative w-full overflow-hidden"
          style={{ aspectRatio: `${view[2]} / ${view[3]}`, maxWidth: `${(16 * view[2]) / view[3]}rem` }}
        >
          <img src={url} alt="" draggable={false} className="absolute" style={place(whole)} />
          <div
            role="group"
            tabIndex={0}
            aria-label="The part that is shown. Arrow keys move it, plus and minus change its size."
            className="absolute cursor-move touch-none border-2 border-sky-600 shadow-[0_0_0_200vmax_rgb(0_0_0/0.45)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={place(box)}
            onPointerDown={hold()}
            onKeyDown={onKeyDown}
            {...drag}
          >
            {corners.map(({ id, className }) => (
              <span
                key={id}
                className={'absolute grid size-6 touch-none place-items-center ' + className}
                onPointerDown={hold(id)}
                {...drag}
              >
                <span className="size-3 rounded-sm border-2 border-sky-600 bg-white" />
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          size="sm"
          label="Shape"
          value={square ? 'square' : 'any'}
          onChange={(shape: 'square' | 'any') => {
            setSquare(shape === 'square')
            if (shape === 'square') onChange(squareBox(box, view))
          }}
          options={[
            { value: 'square', label: 'Square' },
            { value: 'any', label: 'Any shape' },
          ]}
        />
        <span className="ml-auto flex gap-1">
          <Button size="icon-xs" variant="outline" aria-label="Show less of it" onClick={() => size(1 / 1.1)}>
            <Minus />
          </Button>
          <Button size="icon-xs" variant="outline" aria-label="Show more of it" onClick={() => size(1.1)}>
            <Plus />
          </Button>
        </span>
      </div>
    </div>
  )
}
