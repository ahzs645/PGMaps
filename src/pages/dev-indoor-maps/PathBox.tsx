import { useEffect, useEffectEvent, useState } from 'react'
import { createPortal } from 'react-dom'
import { useMap } from '@/components/ui/map'
import type { XY } from './walking'

/** Shift and drag draws a box on the map, in place of the map's own zoom to a box. */
export function PathBox({ onBox }: { onBox: (corners: XY[]) => void }) {
  const { map, isLoaded } = useMap()
  const [box, setBox] = useState<{ from: [number, number]; to: [number, number] }>()
  const done = useEffectEvent(onBox)
  useEffect(() => {
    if (!map || !isLoaded) return
    let from: [number, number] | undefined
    const frame = map.getContainer()
    const at = (e: MouseEvent): [number, number] => {
      const { left, top } = frame.getBoundingClientRect()
      return [e.clientX - left, e.clientY - top]
    }
    const stop = () => {
      from = undefined
      setBox(undefined)
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', end)
      window.removeEventListener('keydown', cancel, true)
    }
    const move = (e: MouseEvent) => from && setBox({ from, to: at(e) })
    const end = (e: MouseEvent) => {
      const [start, to] = [from, at(e)]
      stop()
      // A tap with Shift is for the path under it.
      if (!start || Math.hypot(to[0] - start[0], to[1] - start[1]) < 6) return
      done(
        [start, [to[0], start[1]], to, [start[0], to[1]]].map(([x, y]) => {
          const { lng, lat } = map.unproject([x, y])
          return [lng, lat]
        }),
      )
    }
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    const press = (e: { originalEvent: MouseEvent; preventDefault: () => void }) => {
      if (!e.originalEvent.shiftKey || e.originalEvent.button !== 0) return
      // Neither the map's box nor its panning starts.
      e.preventDefault()
      from = at(e.originalEvent)
      window.addEventListener('mousemove', move)
      window.addEventListener('mouseup', end)
      window.addEventListener('keydown', cancel, true)
    }
    map.on('mousedown', press)
    return () => {
      map.off('mousedown', press)
      stop()
    }
  }, [map, isLoaded])
  if (!map || !box) return null
  const { from, to } = box
  return createPortal(
    <div
      aria-hidden="true"
      data-testid="path-box"
      className="pointer-events-none absolute z-10 rounded-sm border-2 border-orange-600 bg-orange-600/15"
      style={{
        left: Math.min(from[0], to[0]),
        top: Math.min(from[1], to[1]),
        width: Math.abs(to[0] - from[0]),
        height: Math.abs(to[1] - from[1]),
      }}
    />,
    map.getContainer(),
  )
}
