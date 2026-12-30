import { DEFAULT_CAMERA } from './projection'
import type { StormCameraHandle } from './types'

/** All gestures and shortcuts belong to this canvas. */
export function bindNavigation(
  canvas: HTMLCanvasElement,
  camera: StormCameraHandle,
  probe: (x: number, y: number) => void,
  clear: () => boolean,
  toggleFlight: () => void,
  moveEye: (forward: number, right: number, climb: number) => void,
) {
  const pointers = new Map<number, { x: number; y: number }>()
  let moved = false
  const zoom = (factor: number) => {
    const current = camera.getCamera()
    camera.setCamera({ ...current, zoom: current.zoom * factor })
  }
  const distance = () => {
    const [a, b] = pointers.values()
    return Math.hypot(b.x - a.x, b.y - a.y)
  }
  const point = (e: PointerEvent) => ({ x: e.clientX, y: e.clientY })
  function down(e: PointerEvent) {
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, point(e))
    moved = pointers.size > 1 || e.button !== 0
  }
  function move(e: PointerEvent) {
    const last = pointers.get(e.pointerId)
    if (!last) return
    const current = camera.getCamera()
    const pinch = pointers.size > 1
    const before = pinch ? distance() : 0
    const dx = e.clientX - last.x,
      dy = e.clientY - last.y
    if (!moved && Math.hypot(dx, dy) < 3) return
    moved = true
    pointers.set(e.pointerId, point(e))
    if (pinch || e.shiftKey || e.buttons & 2) {
      const k = pinch ? 0.5 : 1
      if (current.flight) {
        if (before > 0) zoom(distance() / before)
        moveEye(0, (dx * k) / canvas.clientWidth, (-dy * k) / canvas.clientHeight)
        return
      }
      camera.setCamera({
        ...current,
        panX: current.panX + (dx * k) / canvas.clientWidth,
        panY: current.panY + (dy * k) / canvas.clientHeight,
        zoom: before > 0 ? (current.zoom * distance()) / before : current.zoom,
      })
    } else {
      const direction = current.flight ? 1 : -1
      camera.setCamera({ ...current, yaw: current.yaw + direction * dx * 0.38, pitch: current.pitch + dy * 0.3 })
    }
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId) || moved || e.type !== 'pointerup') return
    const rect = canvas.getBoundingClientRect()
    probe(e.clientX - rect.left, e.clientY - rect.top)
  }
  function wheel(e: WheelEvent) {
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * (e.deltaMode === 0 ? 0.0015 : 0.045)))
  }
  function key(e: KeyboardEvent) {
    if (e.altKey || e.metaKey || e.ctrlKey) return
    const current = camera.getCamera()
    const step = e.shiftKey ? 15 : 5
    const tilt = current.flight ? -step : step
    const move = e.shiftKey ? 0.075 : 0.025
    switch (e.key.toLowerCase()) {
      case 'f':
        if (!e.repeat) toggleFlight()
        break
      case 'arrowleft':
        camera.setCamera({ ...current, yaw: current.yaw - step })
        break
      case 'arrowright':
        camera.setCamera({ ...current, yaw: current.yaw + step })
        break
      case 'arrowup':
        camera.setCamera({ ...current, pitch: current.pitch + tilt })
        break
      case 'arrowdown':
        camera.setCamera({ ...current, pitch: current.pitch - tilt })
        break
      case 'a':
        if (current.flight) moveEye(0, -move, 0)
        else camera.setCamera({ ...current, panX: current.panX + 0.05 })
        break
      case 'd':
        if (current.flight) moveEye(0, move, 0)
        else camera.setCamera({ ...current, panX: current.panX - 0.05 })
        break
      case 'w':
        if (current.flight) moveEye(move, 0, 0)
        else camera.setCamera({ ...current, panY: current.panY + 0.05 })
        break
      case 's':
        if (current.flight) moveEye(-move, 0, 0)
        else camera.setCamera({ ...current, panY: current.panY - 0.05 })
        break
      case 'e':
      case 'q':
        if (!current.flight) return
        moveEye(0, 0, e.key.toLowerCase() === 'e' ? move : -move)
        break
      case '=':
      case '+':
        zoom(1.2)
        break
      case '-':
        zoom(1 / 1.2)
        break
      case 'home':
        camera.setCamera(DEFAULT_CAMERA)
        clear()
        break
      case 'escape':
        if (!clear()) return
        break
      case 'enter':
        probe(canvas.clientWidth / 2, canvas.clientHeight / 2)
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  const controller = new AbortController()
  const { signal } = controller
  canvas.addEventListener('pointerdown', down, { signal })
  canvas.addEventListener('pointermove', move, { signal })
  canvas.addEventListener('pointerup', up, { signal })
  canvas.addEventListener('pointercancel', up, { signal })
  canvas.addEventListener('lostpointercapture', up, { signal })
  canvas.addEventListener('contextmenu', (event) => event.preventDefault(), { signal })
  canvas.addEventListener('wheel', wheel, { signal, passive: false })
  canvas.addEventListener('keydown', key, { signal })
  return () => controller.abort()
}
