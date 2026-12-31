import { at, type Grid, type Result } from './model'
import { palettes, makeSheets } from './sheets'
import { makeStack, type Frame, type Projection } from './stack'

/** The north-up map also works without WebGL. Keep its full-resolution
 * image while zooming so the coastline and every 1 km cell stay aligned. */
function makePlan(canvas: HTMLCanvasElement, grid: Grid, sheets: Uint8Array[]) {
  const image = document.createElement('canvas')
  image.width = grid.width
  image.height = grid.height
  const target = image.getContext('2d')!
  const ctx = canvas.getContext('2d')!
  const pixels = target.createImageData(grid.width, grid.height)
  const rgba = new Uint32Array(pixels.data.buffer)
  let shown = -1
  function draw({ width, height, zoom, panX, panY, tier, focus, light }: Frame): Projection {
    const ratio = Math.min(window.devicePixelRatio, 2)
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio)
      canvas.height = Math.round(height * ratio)
    }
    const key = tier + (light ? 0.5 : 0)
    if (shown !== key) {
      shown = key
      const cells = sheets[tier]
      const values = new Uint32Array(palettes[light ? 'light' : 'dark'].buffer)
      for (let j = 0; j < cells.length; j++) {
        if (cells[j]) rgba[j] = values[cells[j]] | 0xff000000
      }
      target.putImageData(pixels, 0, 0)
    }
    const scale = 0.96 * zoom * Math.min(width / grid.width, height / grid.height)
    const x = (width - grid.width * scale) / 2 + panX
    const y = (height - grid.height * scale) / 2 + panY
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = scale < 1
    ctx.drawImage(image, x, y, grid.width * scale, grid.height * scale)
    const focusY = y + (Math.floor(focus / grid.width) + 0.5) * scale
    return {
      scale,
      heading: 0,
      x: x + ((focus % grid.width) + 0.5) * scale,
      y: focusY,
      groundY: focusY,
      hit: (a, b) => at(grid, (a - x) / scale, (b - y) / scale),
    }
  }
  return {
    draw,
    invalidate() {
      shown = -1
    },
  }
}

export type RenderState = {
  width: number
  height: number
  tier: number
  plan: boolean
  focus: number
  motion: boolean
  light: boolean
  result: Result
}

type Elements = {
  canvas: HTMLCanvasElement
  map: HTMLCanvasElement
  pin: HTMLButtonElement
  north: SVGSVGElement
}

export type Display = ReturnType<typeof mountDisplay>

/** Pointer motion and camera animation stay local to the scene. Updating
 * a threshold replaces six byte sheets in place without changing the view. */
export function mountDisplay(dom: Elements, grid: Grid, scale: (metresPerPixel: number) => void, fallback: () => void) {
  const { canvas, map, pin, north } = dom
  const layers = makeSheets(grid)
  let stack: ReturnType<typeof makeStack> = null
  let plan: ReturnType<typeof makePlan> | null = null
  let flat = false,
    unavailable = false
  let state: RenderState | null = null
  let projection: Projection | null = null
  let drawn: Result | null = null
  let raf = 0
  let animate: { start: number; from: number } | null = null
  const frame: Frame = {
    width: 0,
    height: 0,
    tier: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    yaw: -0.29,
    pitch: 0.49,
    focus: 0,
    light: false,
  }

  function reset() {
    frame.zoom = 1
    canvas.style.touchAction = map.style.touchAction = 'pan-y pinch-zoom'
    frame.panX = 0
    frame.panY = 0
    frame.yaw = -0.29
    frame.pitch = 0.49
  }

  function paint(time: number) {
    raf = 0
    if (!state || !frame.width || !frame.height) return
    if (animate) {
      const t = Math.max(0, Math.min(1, (time - animate.start) / 380))
      const ease = t * t * (3 - 2 * t)
      frame.tier = animate.from + (state.tier - animate.from) * ease
      if (t >= 1) animate = null
      else schedule()
    }
    const scene = flat ? plan : stack
    if (!scene) return
    // Coalesce a fast range drag to one sheet refresh per painted frame.
    if (state.result !== drawn) {
      layers.update(state.result)
      stack?.invalidate()
      plan?.invalidate()
      drawn = state.result
    }
    const p = scene.draw(frame)
    projection = p
    pin.style.left = p.x + 'px'
    pin.style.top = p.y + 'px'
    pin.style.setProperty('--fall', Math.max(0, p.groundY - p.y) + 'px')
    north.style.transform = 'rotate(' + p.heading + 'deg)'
    scale(1000 / p.scale)
  }
  function schedule() {
    if (!raf) raf = requestAnimationFrame(paint)
  }

  function change(next: RenderState) {
    const prev = state
    state = next
    if (!next.plan && !unavailable && !stack) {
      try {
        stack = makeStack(canvas, grid, layers.sheets)
      } catch (error) {
        console.warn('Could not render the BC layer stack.', error)
        stack = null
      }
      if (!stack) {
        unavailable = true
        fallback()
      }
    }
    const showMap = next.plan || unavailable
    if (showMap && !plan) plan = makePlan(map, grid, layers.sheets)
    if (showMap !== flat) {
      reset()
      projection = null
    }
    flat = showMap
    canvas.hidden = flat
    map.hidden = !flat
    if (next.motion && !flat && prev && !prev.plan && prev.tier !== next.tier) {
      animate = { start: performance.now(), from: frame.tier }
    } else if (!next.motion || flat || !prev || prev.plan) {
      animate = null
      frame.tier = next.tier
    }
    frame.width = next.width
    frame.height = next.height
    frame.focus = next.focus
    frame.light = next.light
    schedule()
  }

  function lost() {
    unavailable = true
    fallback()
    if (state) change(state)
  }
  canvas.addEventListener('webglcontextlost', lost)
  const clip = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v))
  function pan(x: number, y: number) {
    // At every zoom part of the province stays in the picture.
    frame.panX = clip(frame.panX + x, frame.width * (frame.zoom / 2 - 0.15))
    frame.panY = clip(frame.panY + y, frame.height * (frame.zoom / 2 - 0.15))
  }
  return {
    change,
    pick(x: number, y: number) {
      return projection?.hit(x, y) ?? null
    },
    home() {
      reset()
      schedule()
    },
    zoom(factor: number) {
      const next = Math.max(1, Math.min(20, frame.zoom * factor))
      const ratio = next / frame.zoom
      frame.zoom = next
      canvas.style.touchAction = map.style.touchAction = next > 1 ? 'pinch-zoom' : 'pan-y pinch-zoom'
      const dx = (projection?.x ?? frame.width / 2) - frame.width / 2
      const dy = (projection?.y ?? frame.height / 2) - frame.height / 2
      pan((frame.panX - dx) * (ratio - 1), (frame.panY - dy) * (ratio - 1))
      schedule()
    },
    /** Slides the picture, or turns the layers. A finger turns them until they are zoomed in: at first it also has to
     * scroll the page. */
    drag(dx: number, dy: number, by: 'move' | 'turn' | 'finger') {
      if (flat || by === 'move' || (by === 'finger' && frame.zoom > 1)) pan(dx, dy)
      else {
        frame.yaw -= dx * 0.006
        frame.pitch = Math.max(0.19, Math.min(1.14, frame.pitch + dy * 0.004))
      }
      schedule()
    },
    dispose() {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('webglcontextlost', lost)
      stack?.dispose()
    },
  }
}
