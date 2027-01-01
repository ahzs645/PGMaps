import { useRef, type PointerEvent } from 'react'
import { ArrowUp, GripHorizontal, GripVertical } from 'lucide-react'
import { adjustBand, bandLimits, bandPosition, type Band, type Grip } from './projection'

interface Drag {
  id: number
  origin: Band
  grip: Grip
  x: number
  y: number
  offset: number
  inside: boolean
  moved: boolean
}

/** Pointer coordinates stay relative to the full plot throughout a captured drag. */
export function PlanBand({
  band,
  size,
  localAxes,
  onChange,
  onPick,
}: {
  band: Band
  size: number
  localAxes: boolean
  onChange: (band: Band) => void
  onPick: (x: number, y: number) => void
}) {
  const drag = useRef<Drag | null>(null)
  const vertical = band.axis === 'x'
  const [lo, hi] = bandLimits(band, size)
  const position = (v: number) => (vertical ? v / size : 1 - v / size) * 100 + '%'
  const local = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - rect.left,
      y = event.clientY - rect.top
    return { x, y, value: bandPosition(band.axis, x / rect.width, y / rect.height, size) }
  }
  const line = vertical ? 'absolute inset-y-0 border-l' : 'absolute inset-x-0 border-t'
  const handle = vertical ? 'cursor-ew-resize' : 'cursor-ns-resize'
  const Icon = vertical ? GripVertical : GripHorizontal
  return (
    <div
      aria-hidden
      className="absolute inset-0 touch-none select-none overflow-hidden cursor-crosshair"
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return
        const { x, y, value } = local(e)
        const inside = value >= lo && value <= hi
        const grip = (e.target as Element).closest<HTMLElement>('[data-grip]')?.dataset.grip as Grip | undefined
        drag.current = {
          id: e.pointerId,
          origin: band,
          x,
          y,
          grip: grip ?? 'move',
          offset: grip ? value - (grip === 'low' ? lo : hi) : inside ? value - band.center : 0,
          inside,
          moved: false,
        }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        const { x, y, value } = local(e)
        if (!d.moved && Math.hypot(x - d.x, y - d.y) < 3) return
        d.moved = true
        const next = adjustBand(d.origin, d.grip, value - d.offset, size)
        if (next.center !== band.center || next.width !== band.width) onChange(next)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        drag.current = null
        if (d.moved || d.grip !== 'move') return
        const { x, y, value } = local(e)
        if (d.inside) onPick(x, y)
        else onChange(adjustBand(band, 'move', value, size))
      }}
      onLostPointerCapture={(e) => {
        if (drag.current?.id === e.pointerId) drag.current = null
      }}
    >
      <span
        className="absolute cursor-grab active:cursor-grabbing"
        style={
          vertical
            ? { left: position(lo), right: position(size - hi), top: 0, bottom: 0 }
            : { top: position(hi), bottom: position(size - lo), left: 0, right: 0 }
        }
      />
      <span
        className={line + ' pointer-events-none border-dashed border-white/70'}
        style={vertical ? { left: position(band.center) } : { top: position(band.center) }}
      />
      {(['low', 'high'] as const).map((edge, i) => {
        const value = position(i ? hi : lo)
        const along = i ? '68%' : '32%'
        const inset = value === '0%' ? 9 : value === '100%' ? -9 : 0
        return (
          <span
            key={edge}
            data-grip={edge}
            className={line + ' border-white shadow-[0_0_3px_#000] ' + handle}
            style={vertical ? { left: value } : { top: value }}
          >
            <span
              className="absolute flex size-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
              style={vertical ? { top: along, left: inset } : { left: along, top: inset }}
            >
              <Icon className="size-4 rounded bg-white text-slate-900 shadow ring-1 ring-black/30" />
            </span>
          </span>
        )
      })}
      <span className="pointer-events-none absolute right-2 top-2 flex items-center rounded bg-slate-950/75 px-1 py-0.5 text-[10px] font-semibold text-white">
        <ArrowUp className="size-3" />
        {localAxes ? 'Y' : 'N'}
      </span>
    </div>
  )
}
