import * as THREE from 'three'
import { clamp, type View, type Command, type Options } from '@/lib/cloudburst/model'
import { readLandscape, pan } from './landscape'
import { relief, type Relief } from './relief'
import { weather, type Point } from './weather'

export type Reading = {
  view: View
  min: number
  max: number
  volume: number
  remaining: number
  angle: number
  detail: boolean
}
export type Report = { reading?: Reading; loading: boolean; error?: string }
const throttle = 280
export const tilt = 0.53
const angle0 = -0.25
const fullTurn = 2 * Math.PI
type Pointer = { x: number; y: number }
const midpoint = (a: Pointer, b: Pointer) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 })
const distance = (a: Pointer, b: Pointer) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))

export function mount(
  canvas: HTMLCanvasElement,
  overlay: HTMLCanvasElement,
  initial: View,
  settings: Options,
  notify: (report: Report) => void,
) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: window.devicePixelRatio < 2 })
  const gl = canvas.getContext('webgl2')!
  const ctx = overlay.getContext('2d')!
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 30)
  const ray = new THREE.Raycaster()
  const vector = new THREE.Vector3()
  const clouds = weather()
  let options = settings
  let view = initial
  let land: Relief | undefined
  let unpainted = false
  let firstFrame = true
  let fence: WebGLSync | null = null
  let frame = 0,
    width = 0,
    height = 0,
    scale = 1,
    last = 0,
    lastReport = 0
  let angle = angle0,
    loading = false,
    error: string | undefined
  let pending: AbortController | undefined
  let queued = 0,
    started = -Infinity
  let moved = { x: 0, y: 0 }
  const events = new AbortController()
  const { signal } = events
  function report() {
    lastReport = performance.now()
    const reading = land && {
      view: land.data.view,
      min: land.data.min,
      max: land.data.max,
      volume: land.flow.volume,
      remaining: land.flow.remaining,
      angle,
      detail: !!land.data.tiles,
    }
    notify({ loading, error, reading })
  }
  // On a dry map only the river shader changes. Reuse the overlay and avoid
  // waking React, running the solver or uploading textures between gestures.
  let ambient = 0
  let lastSurface = 0
  function current(now: number) {
    if (signal.aborted || !land || !options.motion || !land.hasWater) return
    if (now - lastSurface >= 1000 / 30) {
      land.surface.material.uniforms.clock.value = now / 1000
      renderer.render(scene, camera)
      lastSurface = now
    }
    ambient = requestAnimationFrame(current)
  }
  function renderSoon() {
    cancelAnimationFrame(ambient)
    if (!frame && !signal.aborted) frame = requestAnimationFrame(draw)
  }
  function clearRain() {
    clouds.clear()
    land?.flow.drain()
    land?.updateWater()
    report()
    renderSoon()
  }
  function travel(next: View) {
    view = next
    unpainted = false
    clouds.stop(true)
    loading = true
    error = undefined
    report()
    renderSoon()
    if (queued) return
    queued = window.setTimeout(
      async () => {
        queued = 0
        started = performance.now()
        pending?.abort()
        const request = (pending = new AbortController())
        const target = view
        const timeout = window.setTimeout(() => request.abort(), 16000)
        try {
          const data = await readLandscape(target, request.signal)
          if (signal.aborted || pending !== request || view !== target) return
          const fresh = relief(data, options)
          if (land) {
            scene.remove(land.group)
            land.dispose()
          }
          clouds.clear()
          land = fresh
          unpainted = true
          scene.add(fresh.group)
          moved = { x: 0, y: 0 }
        } catch {
          if (pending !== request || signal.aborted || view !== target) return
          error = 'Could not load terrain. Check your connection and retry.'
          moved = { x: 0, y: 0 }
        } finally {
          window.clearTimeout(timeout)
          if (!signal.aborted && pending === request && view === target) {
            if (error) {
              loading = false
              report()
            }
            renderSoon()
          }
        }
      },
      Math.max(0, throttle - (performance.now() - started)),
    )
  }
  function project(u: number, v: number) {
    vector.set(u - 0.5, land!.heightAt(u, v), v - 0.5)
    vector.applyMatrix4(land!.group.matrixWorld).project(camera)
    return { x: ((vector.x + 1) * width) / 2, y: ((1 - vector.y) * height) / 2 }
  }
  function hit(x: number, y: number): Point | undefined {
    if (!land) return
    ray.setFromCamera(new THREE.Vector2((2 * x) / width - 1, 1 - (2 * y) / height), camera)
    const uv = ray.intersectObject(land.surface, false)[0]?.uv
    if (uv) return { u: uv.x, v: 1 - uv.y }
  }
  function labels() {
    const placed: { x: number; y: number; w: number; name: string }[] = []
    ctx.textAlign = 'center'
    ctx.lineWidth = 2.4
    ctx.lineJoin = 'round'
    for (const { u, v, kind, name: text, town } of land!.labels) {
      if (!options[kind]) continue
      const street = kind === 'streets'
      const suburb = kind === 'places' && !town && land!.data.view.zoom < 14
      const name = town ? '• ' + text : suburb ? text.toUpperCase() : text
      ctx.font = street ? '500 11px system-ui' : kind === 'water' ? 'italic 600 13px system-ui' : '600 13px system-ui'
      const { x, y } = project(u, v)
      const w = ctx.measureText(name).width / 2
      if (w > scale * 0.19 || x < w + 12 || x > width - w - 12 || y < 15 || y > height - 8) continue
      if (placed.some((p) => p.name === name || (Math.abs(x - p.x) < p.w + w + 24 && Math.abs(y - p.y) < 32))) continue
      placed.push({ x, y, w, name })
      ctx.strokeStyle = '#fff4d7df'
      ctx.fillStyle = kind === 'water' ? '#216388' : street ? '#795733' : suburb ? '#176968' : '#333d45'
      ctx.strokeText(name, x, y)
      ctx.fillText(name, x, y)
      if (placed.length >= clamp(Math.round(scale / 110), 4, 10)) break
    }
  }
  function draw(now: number) {
    frame = 0
    if (!land || !width || !height) return
    if (fence) {
      if (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) return renderSoon()
      gl.deleteSync(fence)
      fence = null
    }
    const side = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))
    const zoom = loading ? clamp(2 ** (view.zoom - land.data.view.zoom), 0.82, 1.16) : 1
    // Centre the raised relief and leave room below the lip for falling water.
    const clearance = 0.12
    const reliefHeight = Math.max(0.09, land.height)
    scale =
      Math.min((width * 0.97) / side, height / (side * tilt + (reliefHeight + clearance) * Math.sqrt(1 - tilt ** 2))) *
      zoom
    camera.left = -width / scale / 2
    camera.right = -camera.left
    camera.top = height / scale / 2
    camera.bottom = -camera.top
    camera.position.set(0, 5 * tilt, 5 * Math.sqrt(1 - tilt ** 2))
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    land.group.rotation.y = angle
    land.group.position.set(moved.x / scale, (0.07 - reliefHeight) / 2, moved.y / (scale * tilt))
    land.group.updateMatrixWorld()
    ctx.clearRect(0, 0, width, height)
    if (!unpainted) labels()
    // Preserve fractional time at high refresh rates. Drop the backlog after
    // a background tab or a long frame instead of simulating minutes at once.
    const elapsed = Math.max(0, now - last)
    const steps = Math.min(5, Math.floor(elapsed / 12))
    last = now - (elapsed % 12)
    const previous = land.flow.volume
    const wet = !!previous || clouds.active
    clouds.draw(ctx, land, project, scale, now, steps)
    if (wet) land.updateWater()
    if (options.motion) land.surface.material.uniforms.clock.value = now / 1000
    lastSurface = now
    renderer.render(scene, camera)
    // Compilation can delay the first WebGL frame while the label canvas
    // is already visible. Poll once per frame without blocking the UI thread.
    if (firstFrame) {
      firstFrame = false
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      gl.flush()
      return renderSoon()
    }
    if (unpainted) {
      unpainted = false
      loading = false
      labels()
      report()
    }
    if (wet) {
      if (previous !== land.flow.volume && (now - lastReport > 130 || !previous || !land.flow.volume)) report()
      if (land.flow.volume || clouds.active) renderSoon()
    }
    if (!frame && options.motion && land.hasWater) ambient = requestAnimationFrame(current)
  }
  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    renderer.setPixelRatio(dpr)
    renderer.setSize(width, height, false)
    overlay.width = Math.round(width * dpr)
    overlay.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    renderSoon()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  function turn(radians: number) {
    angle = radians % fullTurn
    report()
    renderSoon()
  }
  function zoom(delta: number) {
    travel({ ...view, zoom: clamp(view.zoom + delta, 4, 18) })
  }
  function command(action: Command) {
    if (typeof action === 'object') travel(action)
    else if (action === 'drain') clearRain()
    else if (action === 'north') turn(0)
    else if (action === 'retry') travel(view)
    else zoom(action === 'in' ? 0.5 : -0.5)
  }
  const pointers = new Map<number, Pointer>()
  let mode: 'turn' | 'pan' | 'rain' | 'multi' | 'idle' = 'idle'
  let start: Pointer = { x: 0, y: 0 },
    delta = 0,
    heading = 0,
    base = view
  const local = (e: PointerEvent) => {
    const box = canvas.getBoundingClientRect()
    return { x: e.clientX - box.left, y: e.clientY - box.top }
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      e.preventDefault()
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, local(e))
      const [a, b] = pointers.values()
      heading = angle
      base = view
      if (b) {
        clouds.stop(true)
        mode = 'multi'
        start = midpoint(a, b)
        delta = distance(a, b)
        heading += Math.atan2(b.y - a.y, b.x - a.x)
      } else {
        start = a
        const point = hit(a.x, a.y)
        mode = e.button === 2 || e.ctrlKey ? 'turn' : e.shiftKey || e.button === 1 || !point ? 'pan' : 'rain'
        if (mode === 'rain' && point) clouds.start(point, options.tool, performance.now())
      }
      renderSoon()
    },
    { signal },
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!pointers.has(e.pointerId) || mode === 'idle') return
      pointers.set(e.pointerId, local(e))
      const [a, b] = pointers.values()
      const p = b ? midpoint(a, b) : a,
        dx = p.x - start.x,
        dy = p.y - start.y
      if (mode === 'turn') turn(heading - dx / 145)
      else if (mode === 'rain') clouds.move(hit(p.x, p.y), dy)
      else {
        if (b) turn(heading - Math.atan2(b.y - a.y, b.x - a.x))
        const c = Math.cos(angle),
          s = Math.sin(angle)
        const next = pan(base, (-c * dx + (s * dy) / tilt) / scale, (-s * dx - (c * dy) / tilt) / scale)
        if (b) next.zoom = clamp(base.zoom + Math.log2(distance(a, b) / delta), 4, 18)
        moved = { x: clamp(dx, -width * 0.15, width * 0.15), y: clamp(dy, -height * 0.15, height * 0.15) }
        travel(next)
      }
      renderSoon()
    },
    { signal },
  )
  function finish(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    clouds.stop(e.type !== 'pointerup')
    mode = 'idle'
    renderSoon()
  }
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const)
    canvas.addEventListener(event, finish, { signal })
  canvas.addEventListener('contextmenu', (e) => e.preventDefault(), { signal })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoom(clamp(-e.deltaY * 0.002, -0.65, 0.65))
    },
    { signal, passive: false },
  )
  canvas.addEventListener(
    'keydown',
    (e) => {
      const direction: Record<string, [number, number]> = {
        ArrowLeft: [-0.2, 0],
        ArrowRight: [0.2, 0],
        ArrowUp: [0, -0.2],
        ArrowDown: [0, 0.2],
      }
      if (e.key in direction) travel(pan(view, ...direction[e.key]))
      else if (e.key === '+' || e.key === '=') command('in')
      else if (e.key === '-') command('out')
      else if (e.key.toLowerCase() === 'n') command('north')
      else if (e.code === 'Space') {
        if (!e.repeat) clouds.start({ u: 0.5, v: 0.5 }, options.tool, performance.now())
        renderSoon()
      } else return
      e.preventDefault()
    },
    { signal },
  )
  canvas.addEventListener(
    'keyup',
    (e) => {
      if (e.code === 'Space') clouds.stop()
    },
    { signal },
  )
  function cancel() {
    pointers.clear()
    mode = 'idle'
    clouds.stop(true)
    renderSoon()
  }
  canvas.addEventListener('blur', cancel, { signal })
  window.addEventListener('blur', cancel, { signal })
  travel(view)
  return {
    command,
    turn,
    configure(next: Options) {
      if (next.land !== options.land || next.streets !== options.streets) land?.paint(next)
      if (next.tool !== options.tool) clouds.stop(true)
      options = next
      renderSoon()
    },
    dispose() {
      events.abort()
      pending?.abort()
      observer.disconnect()
      window.clearTimeout(queued)
      cancelAnimationFrame(frame)
      cancelAnimationFrame(ambient)
      if (fence) gl.deleteSync(fence)
      land?.dispose()
      renderer.dispose()
    },
  }
}
