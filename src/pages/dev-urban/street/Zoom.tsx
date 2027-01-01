import { useRef, useState, type ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function ZoomControls({ zoom, onChange }: { zoom: number; onChange: (zoom: number) => void }) {
  return (
    <div
      role="group"
      aria-label="Street drawing zoom"
      className="flex items-center rounded-md border border-slate-300 bg-white/70"
    >
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-1.5"
        aria-label="Zoom out of street drawing"
        disabled={zoom === 1}
        onClick={() => onChange(zoom / 2)}
      >
        <Minus />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-1 text-xs tabular-nums"
        aria-label="Fit street drawing"
        title="Fit drawing"
        onClick={() => onChange(1)}
      >
        {zoom * 100}%
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 px-1.5"
        aria-label="Zoom in on street drawing"
        disabled={zoom === 4}
        onClick={() => onChange(zoom * 2)}
      >
        <Plus />
      </Button>
    </div>
  )
}

/** Keep the explored area inside the drawing. Percentages also preserve the crop in SVG exports. */
export function DrawingZoom({ zoom, children }: { zoom: number; children: ReactNode }) {
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const drag = useRef<{ pointer: number; x: number; y: number; startX: number; startY: number; moved: boolean } | null>(
    null,
  )
  const limit = (zoom - 1) * 50
  const clamp = (n: number) => Math.max(-limit, Math.min(limit, n))
  const x = clamp(pan.x),
    y = clamp(pan.y)
  const enlarged = zoom > 1
  return (
    <svg
      width="100%"
      height="100%"
      overflow="hidden"
      tabIndex={enlarged ? 0 : undefined}
      aria-label={enlarged ? 'Drag or use the arrow keys to pan' : undefined}
      style={enlarged ? { cursor: 'grab', touchAction: 'none' } : undefined}
      onPointerDown={(e) => {
        if (!enlarged || e.button !== 0) return
        drag.current = { pointer: e.pointerId, x, y, startX: e.clientX, startY: e.clientY, moved: false }
      }}
      onPointerMove={(e) => {
        const state = drag.current
        if (!state || state.pointer !== e.pointerId || !e.buttons) return
        const dx = e.clientX - state.startX,
          dy = e.clientY - state.startY
        if (!state.moved && Math.hypot(dx, dy) < 4) return
        state.moved = true
        e.currentTarget.setPointerCapture(e.pointerId)
        const bounds = e.currentTarget.getBoundingClientRect()
        setPan({ x: clamp(state.x + (dx * 100) / bounds.width), y: clamp(state.y + (dy * 100) / bounds.height) })
      }}
      onPointerCancel={() => {
        drag.current = null
      }}
      onClickCapture={(e) => {
        if (drag.current?.moved) e.stopPropagation()
        drag.current = null
      }}
      onKeyDown={(e) => {
        const dx = e.key === 'ArrowLeft' ? 10 : e.key === 'ArrowRight' ? -10 : 0
        const dy = e.key === 'ArrowUp' ? 10 : e.key === 'ArrowDown' ? -10 : 0
        if (!dx && !dy) return
        e.preventDefault()
        setPan({ x: clamp(x + dx), y: clamp(y + dy) })
      }}
    >
      <svg x={`${x - limit}%`} y={`${y - limit}%`} width={`${zoom * 100}%`} height={`${zoom * 100}%`}>
        {children}
      </svg>
    </svg>
  )
}
