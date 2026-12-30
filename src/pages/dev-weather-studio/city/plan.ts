import { CITY_S_CENTER_TIME, CITY_S_PULSE_DURATION, CITY_S_WAVE_SPEED, citySway } from './quake'
import { colorFor, WIND_SCALE, type CityFrame, type CityRenderer } from './scenario'
import { drawStreamlines } from './streamlines'
import { cityBase, fieldSurface, footprintCentre, HALF, path2D, surfaceKey } from './surface'
import { CITY_SPAN, type CityGrid, type CityPoint, type CitySite } from './types'

type Context = CanvasRenderingContext2D
type Roof = { path: Path2D; centre: CityPoint; height: number }
const tau = 2 * Math.PI
const clamp = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value))

function drawRoofs(ctx: Context, roofs: Roof[], { simulation, scenario, time, night }: CityFrame) {
  const { bearing, strength } = scenario
  const angle = (bearing * Math.PI) / 180
  const east = Math.cos(angle)
  const north = -Math.sin(angle)
  const colours = night ? ['#4b5e77', '#5a6c87', '#768da9', '#9cafc4'] : ['#aabfc9', '#c0d0d9', '#d2dee7', '#e9f1f6']
  ctx.lineJoin = 'round'
  ctx.lineWidth = 0.9
  ctx.strokeStyle = night ? '#192842' : '#364c63'
  for (const { path, centre, height } of roofs) {
    const shift =
      simulation.mode === 'quake' && scenario.mode === 'quake'
        ? citySway(...centre, height, bearing, strength, time)
        : 0
    const shade = Math.min(5, 0.6 + height * 0.05)
    ctx.save()
    ctx.translate(shift * east, shift * north)
    ctx.translate(shade, shade)
    ctx.fillStyle = 'rgba(8, 20, 35, 0.36)'
    ctx.fill(path, 'evenodd')
    ctx.translate(-shade, -shade)
    ctx.fillStyle = colours[height < 12 ? 0 : height < 30 ? 1 : height < 70 ? 2 : 3]
    ctx.fill(path, 'evenodd')
    ctx.stroke(path)
    ctx.restore()
  }
}

// Group path segments by opacity and local speed to bound 2D stroke calls.
function trails(ctx: Context, frame: CityFrame, scale: number) {
  if (frame.simulation.mode !== 'wind') return
  const batches = new Map<string, Path2D[]>()
  const speed = frame.scenario.speed
  drawStreamlines(frame.simulation.paths, speed, frame.time, (x, y, u, v, factor, alpha) => {
    if (alpha < 0.04) return
    const colour = alpha > 0.65 ? '#ffffff' : (colorFor(factor * speed, WIND_SCALE) ?? '#abe3ff')
    let pens = batches.get(colour)
    if (!pens) {
      pens = []
      batches.set(colour, pens)
    }
    const band = Math.min(5, Math.floor(alpha * 6))
    const path = (pens[band] ??= new Path2D())
    path.moveTo(x, y)
    path.lineTo(u, v)
  })
  ctx.save()
  ctx.lineCap = 'round'
  for (const [colour, pens] of batches) {
    ctx.strokeStyle = colour
    pens.forEach((path, i) => {
      ctx.globalAlpha = Math.min(1, 0.14 + 0.25 * i)
      ctx.lineWidth = (0.95 + 0.2 * i) / scale
      ctx.stroke(path)
    })
  }
  ctx.restore()
}

// Match the arrival and subsequent one-second wave fronts of the 3D view.
function waveFronts(ctx: Context, { scenario, time }: CityFrame, scale: number) {
  if (!(scenario.strength > 0)) return
  const angle = (scenario.bearing * Math.PI) / 180
  const east = Math.sin(angle)
  const north = Math.cos(angle)
  const reach = HALF * Math.SQRT2
  ctx.save()
  for (let i = 0; i <= CITY_S_PULSE_DURATION; i++) {
    const range = (time - CITY_S_CENTER_TIME - i) * CITY_S_WAVE_SPEED
    if (Math.abs(range) > reach) continue
    const x = east * range
    const y = north * range
    ctx.beginPath()
    ctx.moveTo(x - north * reach, y + east * reach)
    ctx.lineTo(x + north * reach, y - east * reach)
    ctx.strokeStyle = '#ffde76'
    ctx.globalAlpha = i === 0 ? 0.52 : 0.24
    ctx.lineWidth = 6 / scale
    ctx.stroke()
    ctx.strokeStyle = '#fff4c8'
    ctx.globalAlpha = i === 0 ? 1 : 0.72
    ctx.lineWidth = 1.6 / scale
    ctx.stroke()
  }
  ctx.restore()
}

// Small impact rings suggest falling rain without implying a horizontal wind.
// The same elapsed minute always has the same drawing, including after a seek.
function drops(ctx: Context, frame: CityFrame, scale: number) {
  const count = Math.min(140, Math.ceil(frame.scenario.rain * 1.3))
  ctx.strokeStyle = '#d3f6ff'
  ctx.lineWidth = 1 / scale
  for (let i = 0; i < count; i++) {
    const t = frame.time / 3 + i * 0.618
    const phase = t - Math.floor(t)
    const id = i + Math.floor(t) * 149
    const x = ((id * 73.311) % CITY_SPAN) - HALF
    const y = ((id * 317.179) % CITY_SPAN) - HALF
    ctx.globalAlpha = 0.68 * (1 - phase)
    ctx.beginPath()
    ctx.arc(x, y, (0.6 + phase * 4.5) / scale, 0, tau)
    ctx.stroke()
  }
}

function pin(ctx: Context, x: number, y: number) {
  ctx.beginPath()
  ctx.arc(x, y, 8, 0, tau)
  ctx.fillStyle = '#102238'
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x, y, 4, 0, tau)
  ctx.fillStyle = '#ffce65'
  ctx.fill()
}

/** North-up fallback. Scene time and canvas CSS coordinates have the same
 * meaning as in the perspective renderer. No independent animation clock. */
export function createPlan(canvas: HTMLCanvasElement, site: CitySite, grid: CityGrid): CityRenderer {
  const ctx = canvas.getContext('2d', { alpha: false })!
  if (!ctx) throw new Error('City view needs a canvas with 2D drawing support.')
  const roofs = site.features.buildings
    .map(({ rings, height }) => ({
      path: path2D(rings),
      centre: footprintCentre(rings[0]),
      height,
    }))
    .sort((a, b) => a.height - b.height)

  let width = 0,
    height = 0
  let east = 0,
    north = 0,
    zoom = 1
  let frame: CityFrame | undefined
  let base: HTMLCanvasElement | undefined
  let roofLayer: HTMLCanvasElement | undefined
  let field: HTMLCanvasElement | undefined
  let night: boolean | undefined
  let key = ''
  let simulation: CityFrame['simulation'] | undefined
  let disposed = false
  const scale = () => (Math.min(width, height) * 0.96 * zoom) / CITY_SPAN

  function layer(image: HTMLCanvasElement, smooth = true) {
    // The raster is already north-up. Undo the metre-space y reflection for the blit.
    ctx.save()
    ctx.scale(1, -1)
    ctx.imageSmoothingEnabled = smooth
    ctx.drawImage(image, -HALF, -HALF, CITY_SPAN, CITY_SPAN)
    ctx.restore()
  }

  function paint() {
    if (!frame || !width || !height || disposed) return
    if (!base || frame.night !== night) {
      base = cityBase(site, frame.night)
      roofLayer = undefined
      night = frame.night
    }
    const active = frame.simulation.mode === frame.scenario.mode ? frame.simulation : undefined
    const next = active ? surfaceKey(frame) : 'pending'
    if (next !== key || active !== simulation) {
      field = active && frame.showField ? fieldSurface(grid, frame) : undefined
      key = next
      simulation = active
    }
    const pixels = scale()
    const x = width / 2 - east * pixels
    const y = height / 2 + north * pixels
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
    ctx.fillStyle = night ? '#07111e' : frame.light ? '#dce7ef' : '#102236'
    ctx.fillRect(0, 0, width, height)
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(pixels, -pixels)
    ctx.lineWidth = 1 / pixels
    ctx.strokeStyle = frame.light && !night ? '#3f657f26' : '#86aaca19'
    ctx.beginPath()
    for (let i = -HALF; i <= HALF; i += 100) {
      ctx.moveTo(-width / pixels, i)
      ctx.lineTo(width / pixels, i)
      ctx.moveTo(i, -height / pixels)
      ctx.lineTo(i, height / pixels)
    }
    ctx.stroke()
    ctx.beginPath()
    ctx.rect(-HALF, -HALF, CITY_SPAN, CITY_SPAN)
    ctx.strokeStyle = '#85abc67a'
    ctx.stroke()
    ctx.clip()
    layer(base)
    if (field) layer(field, false)
    if (simulation?.mode === 'wind') trails(ctx, frame, pixels)
    if (simulation?.mode === 'quake') waveFronts(ctx, frame, pixels)
    if (simulation?.mode === 'quake' || pixels * CITY_SPAN > base.width) {
      drawRoofs(ctx, roofs, frame)
    } else {
      if (!roofLayer) {
        roofLayer = document.createElement('canvas')
        roofLayer.width = roofLayer.height = base.width
        const top = roofLayer.getContext('2d')!
        top.translate(base.width / 2, base.width / 2)
        top.scale(base.width / CITY_SPAN, -base.width / CITY_SPAN)
        drawRoofs(top, roofs, frame)
      }
      layer(roofLayer)
    }
    if (simulation?.mode === 'rain') drops(ctx, frame, pixels)
    ctx.restore()
    if (frame.probe && Math.max(Math.abs(frame.probe[0]), Math.abs(frame.probe[1])) <= HALF) {
      pin(ctx, x + frame.probe[0] * pixels, y - frame.probe[1] * pixels)
    }
  }

  function position(x: number, y: number): CityPoint {
    return [east + (x - width / 2) / scale(), north - (y - height / 2) / scale()]
  }
  function focus(x: number, y: number) {
    const limit = HALF * (1 - 1 / zoom)
    east = clamp(x, limit)
    north = clamp(y, limit)
    paint()
  }
  function navigate(x: number, y: number, factor: number, dx = 0, dy = 0) {
    if (!width || !height) return
    const [a, b] = position(x, y)
    zoom = Math.max(1, Math.min(10, zoom * factor))
    const [c, d] = position(x + dx, y + dy)
    focus(east + a - c, north + b - d)
  }

  const pointers = new Map<number, [number, number]>()
  const { touchAction, cursor } = canvas.style
  canvas.style.touchAction = 'none'
  canvas.style.cursor = 'grab'
  function gesture() {
    const [a, b] = pointers.values()
    if (!b) return { x: a[0], y: a[1], span: 0 }
    return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, span: Math.hypot(b[0] - a[0], b[1] - a[1]) }
  }
  function down(event: PointerEvent) {
    if (event.button !== 0 || pointers.size >= 2) return
    pointers.set(event.pointerId, [event.offsetX, event.offsetY])
    canvas.setPointerCapture(event.pointerId)
    canvas.style.cursor = 'grabbing'
  }
  function drag(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return
    const before = gesture()
    pointers.set(event.pointerId, [event.offsetX, event.offsetY])
    const after = gesture()
    navigate(
      before.x,
      before.y,
      before.span && after.span ? after.span / before.span : 1,
      after.x - before.x,
      after.y - before.y,
    )
  }
  function release(event: PointerEvent) {
    pointers.delete(event.pointerId)
    if (!pointers.size) canvas.style.cursor = 'grab'
  }
  function wheel(event: WheelEvent) {
    event.preventDefault()
    const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1
    navigate(event.offsetX, event.offsetY, Math.exp(clamp(-event.deltaY * step * 0.002, 0.65)))
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointermove', drag)
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('lostpointercapture', release)
  canvas.addEventListener('wheel', wheel, { passive: false })

  return {
    render(next) {
      frame = next
      paint()
    },
    resize(w, h) {
      if (disposed || !(w > 0 && h > 0) || !Number.isFinite(w + h)) return
      const ratio = Math.min(2, globalThis.devicePixelRatio || 1, Math.sqrt(3_000_000 / (w * h)), 4096 / Math.max(w, h))
      width = w
      height = h
      canvas.width = Math.max(1, Math.round(w * ratio))
      canvas.height = Math.max(1, Math.round(h * ratio))
      paint()
    },
    move(command, pan) {
      const step = (CITY_SPAN * (pan ? 0.04 : 0.18)) / zoom
      switch (command) {
        case 'in':
          return navigate(width / 2, height / 2, 1.4)
        case 'out':
          return navigate(width / 2, height / 2, 1 / 1.4)
        case 'left':
          return focus(east - step, north)
        case 'right':
          return focus(east + step, north)
        case 'up':
          return focus(east, north + step)
        case 'down':
          return focus(east, north - step)
        default:
          zoom = 1
          focus(0, 0)
      }
    },
    pick(x, y) {
      if (disposed || !width || !height || !(x >= 0 && y >= 0 && x <= width && y <= height)) return null
      const [a, b] = position(x, y)
      if (Math.max(Math.abs(a), Math.abs(b)) > HALF + 1e-8) return null
      return [clamp(a, HALF), clamp(b, HALF)]
    },
    dispose() {
      disposed = true
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointermove', drag)
      canvas.removeEventListener('pointerup', release)
      canvas.removeEventListener('pointercancel', release)
      canvas.removeEventListener('lostpointercapture', release)
      canvas.removeEventListener('wheel', wheel)
      for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
      pointers.clear()
      canvas.style.touchAction = touchAction
      canvas.style.cursor = cursor
      frame = simulation = base = field = roofLayer = undefined
    },
  }
}
