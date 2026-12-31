import { Color, MathUtils, Scene, SRGBColorSpace, WebGLRenderer } from 'three'
import { disposeParts, frameLoop, pixelRatio, sizeRenderer } from '@/lib/three/stage'
import { cityCamera } from './camera'
import { cityVR } from './xr'
import { cityBuildings } from './buildings'
import { cityNetworks } from './networks'
import { surroundings } from './horizon'
import { roofShadows } from './shadows'
import { FADED, makeGround, PAPER, sceneUniforms, terrain } from './terrain'
import { annotation, drawSelection, lettering } from './annotations'
import { cityPicking } from './picking'
import { horizonEnd } from './ribbonPicking'
import { hidePastHorizon } from './tiles'
import { permitStems } from './stems'
import { departureTrace } from './tripLine'
import type { Connections } from './connections'
import type { PermitSite } from './state/permitSites'
import {
  clamp,
  isUnderground,
  type CityLayer,
  type CityStart,
  type Pose,
  type Relief,
  type Selection,
  type View,
} from './cityModel'
import { focusOf, itemDetail, itemTitle, sameItem } from './features'
import type { CityData, XY } from './sceneData'

export interface Drawing {
  current: CityData
  permits: PermitSite[]
  trip: XY[][] | null
  view: View
  selected: Selection | null
  light: { azimuth: number; altitude: number }
  /** The city on a light page. */
  paper: boolean
  /** The Layers row under the pointer. */
  focus: CityLayer | null
  connections: Connections
  measuring: boolean
  orbit: boolean
  section: XY[]
  cursor: XY | null
}

export interface Stage {
  canvas: HTMLCanvasElement
  labels: HTMLElement
  tip: HTMLElement
  heading: HTMLElement
  /** Told the metres of ground across a pixel at the centre of the view. */
  scale: (metresPerPixel: number) => void
}

/** Size both textures once at mount. Landscape phones can be wide but have a short canvas. */
export function cityTextureSizes(width: number, height: number, limit: number) {
  const compact = width < 760 || height <= 560
  return {
    terrain: Math.min(limit, compact ? 2048 : 3072),
    shadows: Math.min(limit, compact ? 1024 : 2048),
  }
}

/** Mouse hover and click use the same opening while a main is selected.
 * Touch has no hover, so a tap can still place an unpinned lens. */
export function followsPointer(view: View, selected: Selection | null, touch = false) {
  return view.mode === 'lens' && !view.locked && (touch || selected?.kind !== 'main')
}

/** Keep the camera, labels and picking out of React. Request a frame only when something changes. */
export function mountCity(
  { canvas, labels, tip, heading, scale }: Stage,
  data: CityData,
  grid: Relief,
  initial: CityStart,
  pick: (item: Selection | null, at: XY, pin: boolean) => void,
  failure: () => void,
) {
  let width = 0,
    height = 0
  const loop = frameLoop(frame)
  const paint = loop.request
  const scene = new Scene()
  const renderer = new WebGLRenderer({ canvas, alpha: false, antialias: true })
  const ground = makeGround(grid)
  const controls = cityCamera(canvas, ground, initial.camera, paint)
  const { camera } = controls
  const u = sceneUniforms()
  const { solids, lines, setLight: lightAges } = cityBuildings(data, ground, u)
  const sizes = cityTextureSizes(canvas.clientWidth, canvas.clientHeight, renderer.capabilities.maxTextureSize)
  const shadows = roofShadows(solids.geometry, u, grid.spacing * (grid.side - 1), sizes.shadows)
  const sheet = terrain(data, ground, u, sizes.terrain, shadows.uniforms)
  const networks = cityNetworks(data, ground, u)
  const markers = permitStems(data, ground)
  const transit = departureTrace(ground)
  const select = annotation(ground),
    section = annotation(ground)
  const names = lettering(labels, data, ground, camera, paint)
  const picking = cityPicking(
    data,
    ground,
    camera,
    solids,
    sheet.surfaceMesh,
    networks.pickRibbon,
    () => u.distanceM.value,
  )
  // Use a second batched mesh while comparing. Both editions use the same camera, relief and sun.
  const earlierUniforms = { ...u, selected: { value: -1 } }
  let earlier: ReturnType<typeof cityBuildings> | null = null
  const releaseEarlier = () => {
    if (!earlier) return
    for (const part of [earlier.solids, earlier.lines]) {
      scene.remove(part)
    }
    disposeParts([earlier.solids, earlier.lines])
    earlier = null
    picking.archive(null)
  }
  const objects = [
    ...surroundings(ground, u),
    sheet.surfaceMesh,
    solids,
    lines,
    ...networks.objects,
    markers.stems,
    markers.tips,
    transit.line,
    select.line,
    select.marks,
    section.line,
    section.marks,
  ]
  scene.add(...objects, networks.connections)
  let drawing: Drawing | undefined
  const paperSky = new Color().setRGB(...PAPER, SRGBColorSpace)
  /** Repaint what is there: a new scheme moves nothing. */
  function setPaper(paper: boolean) {
    u.paper.value = +paper
    renderer.setClearColor(paper ? paperSky : 0x050a0e)
    lightAges(paper)
    earlier?.setLight(paper)
    for (const part of [networks, transit, select, section]) part.setLight(paper)
  }
  let pointer: XY | null = initial.lens ?? null
  let pending: XY | null = null
  let pressed: { start: XY; id: number } | null = null
  let lastTip: Selection | null = null
  let inspectTimer = 0
  let direction = -1
  function resetTip() {
    window.clearTimeout(inspectTimer)
    lastTip = null
    tip.hidden = true
    canvas.style.cursor = drawing?.measuring ? 'crosshair' : 'grab'
  }
  const lens = () => drawing?.view.locked ?? pointer ?? controls.pose().at
  const vr = cityVR({ scene, renderer, ground, controls, networks, u, lens, drawing: () => drawing, paint })
  function clearPointer() {
    pending = null
    pointer = null
    resetTip()
    paint()
  }
  function inspect(pixel: XY) {
    if (!drawing || controls.busy() || drawing.measuring || drawing.orbit || pressed) return
    const at = picking.locate(pixel)
    const item = picking.hit(pixel, at, drawing.view, lens(), false, drawing.permits)
    if (!item) {
      resetTip()
      return
    }
    if (!sameItem(item, lastTip)) {
      const name = document.createElement('strong'),
        details = document.createElement('span')
      name.textContent = itemTitle(drawing.current, item)
      const site = item.kind === 'addresses' && drawing.permits.find((s) => s.index === item.index)
      if (site) {
        const n = site.files.length
        const label = site.kind === 'completed' ? 'completed through ' + site.through : 'issued in 90 days'
        details.textContent = n + (n === 1 ? ' permit ' : ' permits ') + label
      } else details.textContent = itemDetail(drawing.current, item)
      tip.replaceChildren(name, details)
      lastTip = item
    }
    tip.hidden = false
    const x = Math.max(6, Math.min(pixel[0] + 15, width - tip.offsetWidth - 6))
    const y = pixel[1] > tip.offsetHeight + 22 ? pixel[1] - tip.offsetHeight - 14 : pixel[1] + 18
    tip.style.transform = 'translate(' + x + 'px,' + y + 'px)'
    canvas.style.cursor = 'pointer'
  }
  function frame(now: number) {
    if (!drawing || width < 1 || height < 1 || vr.busy()) return
    controls.frame(now, drawing.orbit)
    const { view, selected } = drawing
    if (pending && !controls.busy()) {
      pointer = picking.locate(pending)
      pending = null
    }
    const pose = controls.pose()
    u.lens.value.set(...lens())
    u.distanceM.value = pose.distance
    u.splitPx.value = earlier && view.split !== null ? (view.split * canvas.width) / 100 : 0
    shadows.update(renderer, view)
    const tiled = [solids, lines, ...networks.tiled, ...(earlier ? [earlier.solids, earlier.lines] : [])]
    hidePastHorizon(tiled, camera, horizonEnd(pose.distance))
    renderer.render(scene, camera)
    // The headset draws the same scene from its own place.
    hidePastHorizon(tiled, camera, Infinity)
    names.draw(view, selected, width, height, drawing.current, drawing.measuring ? null : lens(), drawing.focus)
    const deg = Math.round(pose.bearing) % 360
    if (deg !== direction) {
      direction = deg
      heading.style.setProperty('--city-heading', -direction + 'deg')
      heading.title = 'Face north · ' + direction + '°'
    }
    scale((2 * pose.distance * Math.tan(MathUtils.degToRad(camera.fov / 2))) / height)
    canvas.dataset.ready = 'true'
  }
  const local = (e: PointerEvent): XY => {
    const rect = canvas.getBoundingClientRect()
    return [e.clientX - rect.left, e.clientY - rect.top]
  }
  const events = new AbortController()
  const opts = { signal: events.signal }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      pressed = e.isPrimary && e.button === 0 ? { start: local(e), id: e.pointerId } : null
      resetTip()
      canvas.style.cursor = 'grabbing'
    },
    opts,
  )
  canvas.addEventListener(
    'pointermove',
    (e) => {
      const pixel = local(e)
      if (pressed && Math.hypot(pixel[0] - pressed.start[0], pixel[1] - pressed.start[1]) > 5) pressed = null
      if (e.buttons || e.pointerType === 'touch' || !drawing || drawing.orbit || controls.busy()) return
      resetTip()
      if (drawing.measuring) return
      if (followsPointer(drawing.view, drawing.selected)) {
        pending = pixel
        paint()
      }
      // Delay the mesh raycast until the pointer settles.
      inspectTimer = window.setTimeout(() => inspect(pixel), 90)
    },
    opts,
  )
  canvas.addEventListener(
    'pointerup',
    (e) => {
      const tap = pressed?.id === e.pointerId
      pressed = null
      resetTip()
      if (!tap || !drawing) return
      const pixel = local(e)
      const at = picking.locate(pixel)
      const touch = e.pointerType !== 'mouse'
      const pin = !drawing.measuring && drawing.view.mode === 'lens' && e.shiftKey
      if (at && !drawing.measuring && followsPointer(drawing.view, drawing.selected, touch)) pointer = at
      const item =
        drawing.measuring || pin ? null : picking.hit(pixel, at, drawing.view, lens(), touch, drawing.permits)
      const anchor = at ?? (item ? focusOf(drawing.current, item) : null)
      if (!anchor) return
      pending = null
      pick(item, anchor, pin)
      paint()
    },
    opts,
  )
  canvas.addEventListener(
    'pointerleave',
    () => {
      resetTip()
      pending = null
    },
    opts,
  )
  canvas.addEventListener(
    'pointercancel',
    () => {
      pressed = null
      resetTip()
    },
    opts,
  )
  canvas.addEventListener('wheel', clearPointer, opts)
  canvas.addEventListener('webglcontextlost', failure, opts)
  return {
    pose: controls.pose,
    vr,
    lens,
    travel(pose: Pose) {
      clearPointer()
      controls.travel(pose)
    },
    resize(w: number, h: number, lift = 0) {
      if (w <= 0 || h <= 0) return
      controls.resize(w, h, lift)
      paint()
      if (w === width && h === height) return
      width = w
      height = h
      const dpr = pixelRatio(w, h, 1.75, 3100000)
      if (vr.busy()) vr.resize(w, h, dpr)
      else sizeRenderer(renderer, w, h, 1.75, 3100000)
      networks.resize(w, h, dpr)
      picking.resize(w, h)
      paint()
    },
    draw(next: Drawing) {
      if (next.orbit && !drawing?.orbit) clearPointer()
      const repaint = next.paper !== drawing?.paper
      if (repaint) setPaper(next.paper)
      if (repaint || next.permits !== drawing?.permits) markers.update(next.permits, next.paper)
      if (next.connections !== drawing?.connections) networks.connect(next.connections)
      if (next.trip !== drawing?.trip) transit.update(next.trip)
      const { view, light, selected } = next
      if (next.current.archive !== drawing?.current.archive) {
        releaseEarlier()
        if (next.current.archive) {
          earlier = cityBuildings(next.current, ground, earlierUniforms, true)
          earlier.setLight(next.paper)
          picking.archive(earlier.solids)
          scene.add(earlier.solids, earlier.lines)
        }
      }
      if (!drawing || !sameItem(drawing.selected, selected)) drawSelection(data, selected, select)
      if (!drawing || next.section !== drawing.section || next.cursor !== drawing.cursor) {
        const path = next.section
        const dots = path.length > 1 ? [path[0], path[path.length - 1]] : [...path]
        if (next.cursor) dots.push(next.cursor)
        section.update(path, dots, 3)
      }
      if (repaint || !drawing || drawing.view !== view || drawing.measuring !== next.measuring) {
        if (drawing?.view.locked && !view.locked) pointer = drawing.view.locked
        if (drawing && drawing.view.mode !== view.mode) pointer = null
        sheet.update(view, next.paper)
      }
      drawing = next
      resetTip()
      u.radius.value = view.radius
      u.age.value = view.colourYears ? 1 : 0
      u.cut.value = view.mode === 'lens' ? 1 : view.mode === 'overview' ? 2 : 0
      u.cutoff.value = view.through ?? 3000
      u.selected.value = selected?.kind === 'buildings' ? selected.index : -1
      earlierUniforms.selected.value = selected?.kind === 'archive' ? selected.index : -1
      const az = MathUtils.degToRad(light.azimuth),
        el = MathUtils.degToRad(light.altitude)
      u.sun.value.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
      u.light.value = clamp((light.altitude + 8) / 19, 0, 1)
      solids.visible = lines.visible = view.shown.buildings && (!earlier || view.split !== 100)
      if (earlier) earlier.lines.visible = earlier.solids.visible = view.shown.buildings && !!view.split
      // Only what is on the map can be picked out: a hidden row, or a shadow after sunset, leaves the scene alone.
      const focus =
        next.focus && view.shown[next.focus] && (next.focus !== 'shadows' || light.altitude > 0) ? next.focus : null
      const surface = isUnderground(focus) ? null : focus
      const rest = (layer: CityLayer) => (surface && surface !== layer ? FADED : 1)
      u.dimBuildings.value = rest('buildings')
      markers.fade(Math.max(rest('permits'), rest('completions')))
      sheet.focus(surface, next.paper)
      networks.show(view, selected, focus)
      paint()
    },
    dispose() {
      loop.stop()
      vr.dispose()
      events.abort()
      window.clearTimeout(inspectTimer)
      controls.dispose()
      releaseEarlier()
      names.dispose()
      shadows.dispose()
      sheet.dispose()
      disposeParts(objects)
      networks.disposeConnections()
      renderer.dispose()
      delete canvas.dataset.ready
    },
  }
}
export type CityScene = ReturnType<typeof mountCity>
