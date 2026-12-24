import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { GradeModel } from '@/lib/drillholes/estimate'
import {
  across,
  fromMiddle,
  neighbours,
  pickHole,
  pointAt,
  type PlacedHole,
  type Slice,
} from '@/lib/drillholes/geometry'
import { uncovered, type Span } from '@/lib/drillholes/intervals'

/** A coloured stretch of a hole. */
export interface Bar extends Span {
  color: string
}

export interface HolesScene {
  /** Colours every hole; what has no bar is drawn as a thin grey path. */
  paint: (selected: string, barsOf: (hole: PlacedHole) => readonly Bar[]) => void
  /** Draws an estimate's cells; those `colorOf` gives no colour stay out. */
  estimate: (model: GradeModel | null, colorOf: (grade: number) => string | null) => void
  slice: (slice: Slice | null) => void
  mark: (at: { id: string; depth: number } | null) => void
  /** Points the camera at a hole and its neighbours, square to the slice if there is one. */
  frame: (id: string, slice: Slice | null) => void
  /** Turns the camera square to the slice, from where it is. */
  face: (slice: Slice) => void
  dispose: () => void
}

const PATH_COLOR = '#94a3b8'
const MARK_COLOR = '#0ea5e9'
/** A press that moves further than this many pixels turned the view, and chooses nothing. */
const CLICK_PX = 4
/** How far from a hole a press may land and still choose it. */
const PICK_PX = 10
/** Bar radii, in units of the view's own: the chosen hole is thicker. */
const RADIUS = { path: 0.4, bar: 1, chosenPath: 0.9, chosenBar: 2.1 }
const ESTIMATE_OPACITY = 0.16
const SLICED_OPACITY = 0.55
const OPENING_VIEW = new THREE.Vector3(0.75, 0.42, 1).normalize()
const UP = new THREE.Vector3(0, 1, 0)

/** Every hole of one report, drawn underground. Draws only when something changes. */
export function mountHolesScene(
  element: HTMLElement,
  holes: readonly PlacedHole[],
  onPick: (id: string, depth: number) => void,
): HolesScene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.localClippingEnabled = true
  element.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1e5)
  const orbit = new OrbitControls(camera, renderer.domElement)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(1, 2, 1)
  scene.add(sun)

  let size = 100
  let radius = 1
  let chosen = ''
  let lastBarsOf: Parameters<HolesScene['paint']>[1] = () => []
  let shown: Slice | null = null
  let marked: { id: string; depth: number } | null = null

  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 8)
  const solid = new THREE.MeshLambertMaterial({ color: 0xffffff })
  // A bar thinner than a pixel breaks into dots: a line down its middle keeps a distant hole whole.
  const line = new THREE.LineBasicMaterial({ vertexColors: true })
  const outside = new THREE.LineBasicMaterial({ color: PATH_COLOR, transparent: true, opacity: 0.3 })
  const block = new THREE.BoxGeometry(1, 1, 1)
  // Clear enough to see the holes that the estimate came from; a slice shows its cut face solid.
  const haze = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false })
  let model: GradeModel | null = null
  let tintOf: Parameters<HolesScene['estimate']>[1] = () => null
  let blocks: THREE.InstancedMesh | null = null
  let bars: THREE.InstancedMesh | null = null
  let cores: THREE.LineSegments | null = null

  const segments = (points: number[], material: THREE.LineBasicMaterial, colors?: number[]) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return new THREE.LineSegments(geometry, material)
  }
  const ghosts = segments(
    holes.flatMap((hole) => [...hole.top, ...pointAt(hole, hole.length)]),
    outside,
  )
  ghosts.visible = false
  scene.add(ghosts)

  const marker = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12),
    new THREE.MeshBasicMaterial({ color: MARK_COLOR, depthTest: false, transparent: true, opacity: 0.85 }),
  )
  marker.visible = false
  marker.renderOrder = 1
  scene.add(marker)
  let grid: THREE.GridHelper | null = null

  const render = () => {
    const { clientWidth: width, clientHeight: height } = element
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    const distance = camera.position.distanceTo(orbit.target)
    camera.near = Math.max(0.1, distance / 500)
    camera.far = distance + size * 40
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
  }
  /** One frame however many things changed: a turn of the slice moves the camera and the planes. */
  let waiting = 0
  const draw = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0
      render()
    })
  }

  const dropGrid = () => {
    if (!grid) return
    scene.remove(grid)
    grid.dispose()
    grid = null
  }
  const dropBars = () => {
    if (bars) {
      scene.remove(bars)
      bars.dispose()
    }
    if (cores) {
      scene.remove(cores)
      cores.geometry.dispose()
    }
  }

  /** Radii and the ground grid follow the size of the group in view. */
  const measure = (id: string) => {
    const box = new THREE.Box3()
    for (const hole of neighbours(holes, id))
      box.expandByPoint(new THREE.Vector3(...hole.top)).expandByPoint(new THREE.Vector3(...pointAt(hole, hole.length)))
    size = box.getSize(new THREE.Vector3()).length() || 100
    radius = Math.max(0.6, size / 220)
    return box
  }

  const paint: HolesScene['paint'] = (selected, barsOf) => {
    chosen = selected
    lastBarsOf = barsOf
    dropBars()
    const parts = holes.flatMap((hole) => {
      const spans = barsOf(hole)
      const [path, bar] = hole.site.id === selected ? [RADIUS.chosenPath, RADIUS.chosenBar] : [RADIUS.path, RADIUS.bar]
      return [
        ...uncovered(spans, hole.length, 0).map((span) => ({ hole, ...span, color: PATH_COLOR, width: path })),
        ...spans.map((span) => ({ hole, ...span, width: bar })),
      ]
    })
    bars = new THREE.InstancedMesh(cylinder, solid, parts.length)
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const colors = new Map<string, THREE.Color>()
    const points: number[] = []
    const tints: number[] = []
    parts.forEach(({ hole, from, to, color, width }, index) => {
      let tint = colors.get(color)
      if (!tint) colors.set(color, (tint = new THREE.Color(color)))
      turn.setFromUnitVectors(UP, new THREE.Vector3(...hole.direction))
      matrix.compose(
        new THREE.Vector3(...pointAt(hole, (from + to) / 2)),
        turn,
        new THREE.Vector3(width * radius, Math.max(0.05, to - from), width * radius),
      )
      bars!.setMatrixAt(index, matrix)
      bars!.setColorAt(index, tint)
      points.push(...pointAt(hole, from), ...pointAt(hole, to))
      tints.push(tint.r, tint.g, tint.b, tint.r, tint.g, tint.b)
    })
    // One report's holes are always partly in view; the instances' own sphere is not worth keeping up.
    bars.frustumCulled = false
    cores = segments(points, line, tints)
    cores.frustumCulled = false
    scene.add(bars, cores)
    placeMark()
    draw()
  }

  const placeMark = () => {
    const hole = marked && holes.find(({ site }) => site.id === marked!.id)
    marker.visible = !!hole
    if (!hole) return
    marker.position.set(...pointAt(hole, marked!.depth))
    marker.scale.setScalar(radius * 2.9)
  }

  const dropBlocks = () => {
    if (!blocks) return
    scene.remove(blocks)
    blocks.dispose()
    blocks = null
  }
  /** Whole cells in or out of the slice: cut ones would show their empty insides. */
  const placeBlocks = () => {
    dropBlocks()
    if (!model) return
    const { cell, cells } = model
    const kept: { at: THREE.Vector3; tint: THREE.Color }[] = []
    const colors = new Map<string, THREE.Color>()
    for (let index = 0; index < cells.length; index += 4) {
      const color = tintOf(cells[index + 3])
      if (!color) continue
      const point = [cells[index], cells[index + 1], cells[index + 2]] as const
      if (shown && Math.abs(fromMiddle(shown, point)) > Math.max(shown.width, cell) / 2) continue
      let tint = colors.get(color)
      if (!tint) colors.set(color, (tint = new THREE.Color(color)))
      kept.push({ at: new THREE.Vector3(...point), tint })
    }
    haze.opacity = shown ? SLICED_OPACITY : ESTIMATE_OPACITY
    blocks = new THREE.InstancedMesh(block, haze, kept.length)
    blocks.frustumCulled = false
    const matrix = new THREE.Matrix4().makeScale(cell, cell, cell)
    kept.forEach(({ at, tint }, index) => {
      blocks!.setMatrixAt(index, matrix.setPosition(at))
      blocks!.setColorAt(index, tint)
    })
    scene.add(blocks)
  }

  const slice: HolesScene['slice'] = (next) => {
    shown = next
    placeBlocks()
    ghosts.visible = !!next
    const planes = next
      ? [1, -1].map((side) => {
          const normal = new THREE.Vector3(...across(next))
          const middle = normal.dot(new THREE.Vector3(...next.through)) + next.offset
          return new THREE.Plane(normal.multiplyScalar(-side), side * middle + next.width / 2)
        })
      : []
    solid.clippingPlanes = planes
    line.clippingPlanes = planes
    draw()
  }

  const look = (target: THREE.Vector3, direction: THREE.Vector3, distance: number) => {
    orbit.target.copy(target)
    camera.position.copy(target).addScaledVector(direction, distance)
    orbit.update()
    draw()
  }

  orbit.addEventListener('change', draw)
  const watch = new ResizeObserver(render)
  watch.observe(element)

  let pressed = { x: 0, y: 0 }
  const press = (event: PointerEvent) => {
    pressed = { x: event.clientX, y: event.clientY }
  }
  const holeUnder = (event: PointerEvent) => {
    const box = element.getBoundingClientRect()
    const ray = new THREE.Vector3(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
      0.5,
    )
      .unproject(camera)
      .sub(camera.position)
      .normalize()
    const slack = ((PICK_PX / box.height) * camera.fov * Math.PI) / 180
    return pickHole(
      camera.position.toArray(),
      ray.toArray(),
      holes,
      shown,
      slack,
      ({ site }) => radius * (site.id === chosen ? RADIUS.chosenBar : RADIUS.bar),
    )
  }
  const release = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_PX) return
    const hit = holeUnder(event)
    if (hit) onPick(hit.hole.site.id, hit.depth)
  }
  // The cursor says what can be pressed, so the page need not.
  const hover = (event: PointerEvent) => {
    if (!event.buttons) renderer.domElement.style.cursor = holeUnder(event) ? 'pointer' : ''
  }
  renderer.domElement.addEventListener('pointermove', hover)
  renderer.domElement.addEventListener('pointerdown', press)
  renderer.domElement.addEventListener('pointerup', release)

  return {
    paint,
    estimate: (next, colorOf) => {
      model = next
      tintOf = colorOf
      placeBlocks()
      draw()
    },
    slice,
    mark: (at) => {
      marked = at
      placeMark()
      draw()
    },
    frame: (id, slice) => {
      const before = radius
      const box = measure(id)
      if (bars && radius !== before) paint(chosen, lastBarsOf)
      const centre = box.getCenter(new THREE.Vector3())
      dropGrid()
      grid = new THREE.GridHelper(size * 1.6, 16, 0x94a3b8, 0xcbd5e1)
      grid.position.set(centre.x, box.max.y, centre.z)
      grid.material.transparent = true
      grid.material.opacity = 0.55
      scene.add(grid)
      const height = box.max.y - box.min.y
      const distance = Math.max(size * 1.2, height * 1.6)
      // Holes deeper than their group is wide would put the camera below the ground.
      const above = OPENING_VIEW.clone()
        .setY(Math.max(OPENING_VIEW.y, height / 2 / distance + 0.15))
        .normalize()
      look(centre, slice ? new THREE.Vector3(...across(slice)) : above, distance)
    },
    face: (slice) =>
      look(orbit.target.clone(), new THREE.Vector3(...across(slice)), camera.position.distanceTo(orbit.target)),
    dispose: () => {
      cancelAnimationFrame(waiting)
      watch.disconnect()
      orbit.dispose()
      dropBars()
      dropBlocks()
      dropGrid()
      ghosts.geometry.dispose()
      marker.geometry.dispose()
      marker.material.dispose()
      cylinder.dispose()
      block.dispose()
      for (const material of [solid, line, outside, haze]) material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}
