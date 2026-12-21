import { memo, useEffect, useRef, type KeyboardEvent } from 'react'
import { gestures, type InputProps } from './gestures'
import { anchored, atlasZoom, clamp, world, screen, type Point } from './model'

export default memo(function Input({ control, label }: InputProps) {
  const el = useRef<HTMLDivElement>(null)
  const latest = useRef(control)
  latest.current = control
  useEffect(() => {
    const target = el.current!
    const contacts = new Map<number, Point>()
    const g = gestures(() => latest.current)
    function local(e: PointerEvent | WheelEvent) {
      const box = target.getBoundingClientRect()
      return { x: e.clientX - box.left, y: e.clientY - box.top }
    }
    function down(e: PointerEvent) {
      if (e.button !== 0) return
      target.setPointerCapture(e.pointerId)
      if (e.pointerType === 'mouse') target.style.cursor = 'grabbing'
      contacts.set(e.pointerId, local(e))
      g.begin([...contacts.values()], e.pointerType !== 'mouse')
    }
    function move(e: PointerEvent) {
      if (contacts.has(e.pointerId)) {
        contacts.set(e.pointerId, local(e))
        g.update([...contacts.values()], e.pointerType !== 'mouse')
      } else if (!contacts.size && e.pointerType === 'mouse') g.update([local(e)], false)
    }
    function up(e: PointerEvent) {
      if (!contacts.delete(e.pointerId)) return
      if (!contacts.size) {
        target.style.cursor = 'crosshair'
        g.end(e.pointerType !== 'mouse', e.type !== 'pointerup')
      }
    }
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const c = latest.current,
        p = local(e),
        cam = c.camera()
      const d = clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -180, 180)
      const a = world(p, cam, c.frame)
      c.inspect(a, 'hover')
      c.move(anchored(a, p, cam.zoom * Math.exp(-d * (e.ctrlKey ? 0.012 : 0.0018)), c.frame))
    }
    target.addEventListener('pointerdown', down)
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', up)
    target.addEventListener('lostpointercapture', up)
    target.addEventListener('wheel', wheel, { passive: false })
    return () => {
      target.removeEventListener('pointerdown', down)
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', up)
      target.removeEventListener('lostpointercapture', up)
      target.removeEventListener('wheel', wheel)
    }
  }, [])
  function keyDown(e: KeyboardEvent) {
    const { point, camera, inspect, frame, move, release, reset } = control
    const cam = camera(),
      a = point(),
      p = screen(a, cam, frame)
    const step = e.shiftKey ? 20 : 4
    switch (e.key) {
      case 'ArrowLeft':
        p.x -= step
        break
      case 'ArrowRight':
        p.x += step
        break
      case 'ArrowUp':
        p.y -= step
        break
      case 'ArrowDown':
        p.y += step
        break
      case '+':
      case '=':
        move(anchored(a, p, cam.zoom * atlasZoom.step, frame))
        break
      case '-':
        move(anchored(a, p, cam.zoom / atlasZoom.step, frame))
        break
      case 'Enter':
      case ' ':
        inspect(a, 'pin')
        break
      case 'Escape':
        release()
        break
      case '0':
        reset()
        break
      default:
        return
    }
    e.preventDefault()
    if (e.key.startsWith('Arrow')) inspect(world(p, cam, frame), 'key')
  }
  return (
    <div
      ref={el}
      tabIndex={0}
      role="application"
      aria-label={label + ' map. Use arrow keys to inspect, Enter to pin, plus and minus to zoom.'}
      onKeyDown={keyDown}
      style={{
        position: 'absolute',
        inset: 0,
        touchAction: 'none',
        cursor: 'crosshair',
        userSelect: 'none',
        outlineOffset: -3,
      }}
    />
  )
})
