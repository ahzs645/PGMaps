import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LIKELY, type GradeModel } from '@/lib/drillholes/estimate'
import { surfaceReader, type Surface } from '@/lib/drillholes/ground'
import { directionOf } from '@/lib/drillholes/checks'
import {
  across,
  depthsInSlice,
  fromMiddle,
  neighbours,
  pickHole,
  pointAt,
  stretched,
  type DrawnHole,
  type PlacedHole,
  type Point,
  type Slice,
} from '@/lib/drillholes/geometry'
import { uncovered, type Span } from '@/lib/drillholes/intervals'
import { faultSheets, sheetCut, slopeWords, type Fault, type FaultSheet } from '@/lib/drillholes/faults'
import { cutOf, type Layer, type LayerModel, type Solid } from '@/lib/drillholes/layers'
import { gradeField, sectionOf, type GradeField, type Shell } from '@/lib/drillholes/shells'
import type { Photo } from './usePhoto'

/** A coloured stretch of a hole. */
export interface Bar extends Span {
  color: string
  /** Times as thick as usual. */
  width?: number
  reading?: string
}

interface Place {
  id: string
  /** Metres down the hole. */
  depth: number
}

interface Estimate {
  model: GradeModel
  /** Which of the model's cut-offs. */
  cutoff: number
  color: string
  shells: readonly Shell[]
  /** Whether its check bears it out: if not, all of it is drawn as only possible. */
  solid: boolean
}

interface Layered {
  model: LayerModel
  /** The bodies and looks of its layers, in their order. */
  solids: readonly Solid[]
  looks: readonly { color: string; sure: boolean }[]
  faults: readonly Fault[]
  /** Lines traced on cross sections, drawn where they were drawn. */
  drawn: readonly (readonly Point[])[]
  /** Solid ground with no holes in it, not clear bodies round them. */
  block: boolean
}

export interface HolesScene {
  /** Colours every hole; what has no bar is drawn as a thin grey path. */
  paint: (selected: string, barsOf: (hole: PlacedHole) => readonly Bar[]) => void
  /** Draws the chance of one grade: surfaces from the least chance up, once worked out, or a slice's cut. */
  estimate: (estimate: Estimate | null) => void
  /** Draws layers between holes: whole bodies, or a slice's cut through them. */
  layers: (layers: Layered | null) => void
  /** Looks at the layers whole, however far below the holes they reach. */
  frameLayers: () => void
  /** Fills the layers in again, the deepest first. */
  fillIn: () => void
  /** The aerial photo on the ground and on a block's top. */
  photo: (photo: Photo | null) => void
  slice: (slice: Slice | null) => void
  mark: (at: Place | null) => void
  /** The spot under the pointer in the log or here: a dot of constant size. */
  point: (at: Place | null) => void
  /** Draws every height this many times as great. */
  stretch: (times: number) => void
  /** How solid the ground is, 0 to 1. */
  opacity: (share: number) => void
  /** The ground the holes start from, which no estimate rises above. Not `drawn`, the grid is flat, as with none. */
  ground: (surface: Surface | null, drawn: boolean) => void
  /** Points the camera at a hole and its neighbours, or at every hole; square to the slice if there is one. */
  frame: (id: string, slice: Slice | null, whole?: boolean, plan?: boolean) => void
  /** Nearer (under 1) or further, within the limits the wheel has. */
  zoom: (factor: number) => void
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
const CHOSEN_COLOR = '#e11d48'
const GROUND_COLOR = '#8d9b80'
const GROUND_GLOW = 0.35
/** Clear enough to see the holes through from above. */
export const GROUND_OPACITY = 0.35
/** From here the ground hides its own far side, which would show through it as stains. */
const SOLID = 0.9
/** Bar radii, in units of the view's own: the chosen hole is thicker. */
const RADIUS = { path: 0.4, bar: 1, chosenPath: 0.9, chosenBar: 2.1 }
/** Bars keep about the same width on screen: the camera's distance over this, redone when it is out by `RESIZE`. */
const DISTANCE_PER_RADIUS = 300
/** Bars are this much of their usual width while an estimate is drawn, or many holes would hide it. */
const SLIM = 0.5
const RESIZE = 1.3
/** No bar is thicker than this share of its hole's length: a short hole would be a disc. */
const THICKEST = 0.08
/** A hole whose direction is partly a guess is drawn broken: each piece this many radii long, this much of it full width. */
const DASH = { radii: 14, share: 0.68, most: 80 }
const COLLAR_PX = 6
const CHOSEN_COLLAR_PX = 10
const POINTED_PX = 14
/** How near and far the camera goes: metres, and times the width of all the holes. */
const NEAREST_M = 8
const FURTHEST = 3
/** Room left round what the camera is fitted to. */
const ROOM = 1.12
const CENTRING = 4
/** Every hole is shown from the start where that is at most this many times as far away as the near ones. */
const LITTLE_FURTHER = 2.2
/** Else the near ones are seen from this many times further than they need, or those in front would fill the view. */
const STEP_BACK = 1.4
const GRID_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000]
const GRID_LINES = 9
/** From possible to very likely: the likely part is the body, and what is only possible a haze round it. */
const SHELL_OPACITY = [0.1, 0.38, 0.6]
const RIM_OPACITY = [0.3, 0.85, 0.9]
const RIM_SHADE = 0.6
const FACE_OPACITY = 0.75
/** A cut shows chances from here, faintly, and all of `LIKELY` and up plainly. */
const LEAST_SHOWN = 0.2
/** How solid a layer is, and one its check does not bear out. A slice's cut hides nothing, so it is plainer. */
const LAYER_OPACITY = { body: 0.5, bodyFaint: 0.12, cut: 0.8, cutFaint: 0.25 }
const FAULT_COLOR = '#1f2937'
/** Seen from both sides through the layers. */
const FAULT_OPACITY = 0.28
const SECTION_COLOR = '#0f172a'
/** Labels that fit without covering the picture. */
const MOST_FAULT_LABELS = 6
/** How long one layer takes to fill in, and what a block's layer is mixed with where its check does not bear it out. */
const FILL_MS = 900
const FAINT_MIX = 0.62
const OPENING_VIEW = new THREE.Vector3(0.75, 0.42, 1).normalize()
const UP = new THREE.Vector3(0, 1, 0)

/** Every hole of one report, drawn underground. Draws only when something changes. */
export function mountHolesScene(
  element: HTMLElement,
  placed: readonly PlacedHole[],
  onPick: (id: string, depth: number) => void,
  onPoint: (at: Place | null) => void,
  /** Said beside the grid's size: anything about where the holes are that is not as recorded. */
  moved: string,
): HolesScene {
  let tall = 1
  let holes: readonly DrawnHole[] = placed.map((hole) => stretched(hole, tall))
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.localClippingEnabled = true
  element.append(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(38, 1, 1, 1e5)
  // OrbitControls keeps the same pan and zoom gestures. In plan and section, use its scale
  // at the target for every depth, so distant holes do not shrink or shift towards the centre.
  const parallel = new THREE.OrthographicCamera()
  let flat = false
  const orbit = new OrbitControls(camera, renderer.domElement)
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.6))
  const sun = new THREE.DirectionalLight(0xffffff, 1.4)
  sun.position.set(1, 2, 1)
  scene.add(sun)

  let size = 100
  let radius = 1
  let surface: Surface | null = null
  let level = 0
  let chosen = ''
  const intervals = new Map<string, readonly Bar[]>()
  const intervalAt = (hole: DrawnHole, depth: number) =>
    intervals.get(hole.site.id)?.find(({ from, to }) => from <= depth && depth < to)
  let shown: Slice | null = null
  let marked: Place | null = null
  let pointed: Place | null = null
  let framed: readonly DrawnHole[] = []

  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 8)
  const solid = new THREE.MeshLambertMaterial({ color: 0xffffff })
  // A bar thinner than a pixel breaks into dots: a line down its middle keeps a distant hole whole.
  const line = new THREE.LineBasicMaterial({ vertexColors: true })
  const outside = new THREE.LineBasicMaterial({ color: PATH_COLOR, transparent: true, opacity: 0.3 })
  let estimated: Estimate | null = null
  /** Read from the model when a slice first asks for it. */
  let field: GradeField | null = null
  /** The ground, drawn or not. */
  let earth: Surface | null = null
  const shells = new THREE.Group()
  scene.add(shells)
  let layered: Layered | null = null
  let photo: Photo | null = null
  let picture: THREE.CanvasTexture | null = null
  /** What fills in: each layer's meshes, the deepest first, then what shows only once all have. */
  let filling: { layers: THREE.Mesh[][]; after: THREE.Object3D[] } = { layers: [], after: [] }
  let fillFrame = 0
  const strata = new THREE.Group()
  scene.add(strata)
  let face: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null
  let bars: THREE.InstancedMesh | null = null
  let cores: THREE.LineSegments | null = null

  const segments = (points: number[], material: THREE.LineBasicMaterial, colors?: number[]) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    if (colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    return new THREE.LineSegments(geometry, material)
  }
  const boxOf = (group: readonly DrawnHole[]) => {
    const box = new THREE.Box3()
    for (const hole of group)
      box.expandByPoint(new THREE.Vector3(...hole.top)).expandByPoint(new THREE.Vector3(...pointAt(hole, hole.length)))
    return box
  }
  const limit = () => {
    const everything = boxOf(holes)
    const spread = everything.getSize(new THREE.Vector3()).length() || 100
    orbit.minDistance = NEAREST_M
    orbit.maxDistance = Math.max(spread, 60) * FURTHEST
    everything.getCenter(orbit.cursor)
    orbit.maxTargetRadius = Math.max(spread, 60)
  }
  limit()

  // The holes' starts keep their size on screen, so a short hole can be found from far away.
  const round = roundTexture()
  const collarPoints = new THREE.PointsMaterial({
    size: COLLAR_PX,
    sizeAttenuation: false,
    map: round,
    alphaTest: 0.5,
    color: PATH_COLOR,
  })
  const chosenPoint = collarPoints.clone()
  chosenPoint.size = CHOSEN_COLLAR_PX
  chosenPoint.color.set(CHOSEN_COLOR)
  chosenPoint.depthTest = false
  chosenPoint.transparent = true
  const pointedPoint = chosenPoint.clone()
  pointedPoint.size = POINTED_PX
  pointedPoint.color.set(MARK_COLOR)
  const pointsAt = (tops: number[], material: THREE.PointsMaterial) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(tops, 3))
    const points = new THREE.Points(geometry, material)
    points.frustumCulled = false
    scene.add(points)
    return points
  }
  const collars = pointsAt(
    holes.flatMap(({ top }) => top),
    collarPoints,
  )
  const chosenCollar = pointsAt([0, 0, 0], chosenPoint)
  chosenCollar.renderOrder = 1
  const spot = pointsAt([0, 0, 0], pointedPoint)
  spot.renderOrder = 2
  spot.visible = false

  const land = new THREE.MeshLambertMaterial({
    color: GROUND_COLOR,
    // Its underside faces away from the light.
    emissive: GROUND_COLOR,
    emissiveIntensity: GROUND_GLOW,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: GROUND_OPACITY,
    depthWrite: false,
    // Else a solid ground and the grid lying on it take turns to show.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
  const rule = new THREE.LineBasicMaterial({ color: PATH_COLOR, transparent: true, opacity: 0.55 })
  let landMesh: THREE.Mesh | null = null
  const scale = document.createElement('span')
  scale.className = 'pointer-events-none absolute left-1 top-1 rounded-sm bg-card/80 px-1 text-2xs'
  const tag = document.createElement('span')
  tag.className =
    'pointer-events-none absolute max-w-[65%] truncate rounded-md border bg-card/95 px-1.5 py-0.5 text-2xs font-medium tabular-nums text-foreground shadow-sm'
  tag.hidden = true
  element.append(scale, tag)
  const faultTags: { element: HTMLSpanElement; at: THREE.Vector3 }[] = []
  const metres = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 1 })

  // Clip the labels and marks just like the rock, including when the slice misses the collar.
  const visible = (point: Point) => !shown || Math.abs(fromMiddle(shown, point)) <= shown.width / 2 + 1e-6
  const label = (view: THREE.Camera, width: number, height: number) => {
    const selected = holes.find(({ site }) => site.id === chosen)
    const entry = selected && shown ? depthsInSlice(shown, selected)?.[0] : 0
    const focus = find(pointed) ?? find(marked)
    const hole = focus?.hole ?? selected
    const depth = focus?.depth ?? (hole && entry !== undefined ? entry / hole.perMetre : undefined)
    if (!hole || depth === undefined || isBlock()) {
      tag.hidden = true
      return
    }
    const screen = new THREE.Vector3(...pointAt(hole, depth * hole.perMetre)).project(view)
    tag.hidden = Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) > 1
    if (tag.hidden) return
    const text = [
      hole.site.name,
      (focus || depth > 0) && metres.format(depth) + ' m',
      focus && intervalAt(hole, depth)?.reading,
    ]
      .filter(Boolean)
      .join(' · ')
    if (tag.textContent !== text) tag.textContent = text
    const x = ((screen.x + 1) * width) / 2
    const y = ((1 - screen.y) * height) / 2
    tag.style.left = Math.max(0, x + 10 + tag.offsetWidth < width - 44 ? x + 10 : x - tag.offsetWidth - 10) + 'px'
    tag.style.top = Math.max(0, Math.min(height - tag.offsetHeight, y - tag.offsetHeight / 2)) + 'px'
  }

  const labelFaults = (view: THREE.Camera, width: number, height: number) => {
    for (const { element: name, at } of faultTags) {
      const screen = at
        .clone()
        .setY(at.y * tall)
        .project(view)
      name.hidden =
        !!fillFrame || Math.max(Math.abs(screen.x), Math.abs(screen.y), Math.abs(screen.z)) > 1 || !name.textContent
      if (name.hidden) continue
      name.style.left = Math.min(width - name.offsetWidth, ((screen.x + 1) * width) / 2) + 'px'
      name.style.top = Math.max(0, ((1 - screen.y) * height) / 2 - name.offsetHeight) + 'px'
    }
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
  let grid: THREE.LineSegments | null = null

  const render = () => {
    const { clientWidth: width, clientHeight: height } = element
    if (!width || !height) return
    renderer.setSize(width, height)
    camera.aspect = width / height
    const distance = camera.position.distanceTo(orbit.target)
    const wanted = distance / DISTANCE_PER_RADIUS
    if (bars && Math.max(wanted / radius, radius / wanted) > RESIZE) {
      radius = wanted
      build()
    }
    camera.near = Math.max(0.1, distance / 500)
    camera.far = distance + size * 40
    camera.updateProjectionMatrix()
    if (flat) {
      const half = distance * Math.tan((camera.fov * Math.PI) / 360)
      parallel.top = half
      parallel.bottom = -half
      parallel.right = half * camera.aspect
      parallel.left = -parallel.right
      parallel.near = 0.1
      parallel.far = orbit.maxDistance * 4
      parallel.quaternion.copy(camera.quaternion)
      parallel.position.copy(orbit.target)
      parallel.translateZ(orbit.maxDistance * 2)
      parallel.updateProjectionMatrix()
    }
    const view = flat ? parallel : camera
    renderer.render(scene, view)
    label(view, width, height)
    labelFaults(view, width, height)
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
    grid.geometry.dispose()
    grid = null
  }
  /** A section needs its own vertical grid. The surface grid would be a single line seen edge-on. */
  const sectionGrid = (slice: Slice, half: number, step: number) => {
    const normal = new THREE.Vector3(...across(slice))
    const along = new THREE.Vector3(normal.z, 0, -normal.x)
    const centre = orbit.target.clone()
    centre.addScaledVector(normal, -fromMiddle(slice, centre.toArray()))
    const points: number[] = []
    const run = (x: number, y: number) => points.push(centre.x + x * along.x, centre.y + y, centre.z + x * along.z)
    for (let away = -half; away <= half; away += step) {
      run(away, -half)
      run(away, half)
      if (Math.abs(away * tall) <= half) {
        run(-half, away * tall)
        run(half, away * tall)
      }
    }
    return points
  }
  /** Lines a round number of metres apart, on the ground where it is known. */
  const placeGrid = () => {
    dropGrid()
    const step = GRID_STEPS.find((each) => (size * 1.6) / each <= GRID_LINES) ?? GRID_STEPS.at(-1)!
    const half = Math.ceil((size * 0.8) / step) * step
    const middle = orbit.target
    const [east, south] = [middle.x, middle.z].map((at) => Math.round(at / step) * step)
    const read = surface && surfaceReader(surface)
    const heightAt = read ? (x: number, z: number) => read(x, z) * tall : () => level
    const pieces = surface ? 48 : 1
    const points: number[] = []
    const run = (from: [number, number], to: [number, number]) => {
      const at = (share: number) => {
        const x = from[0] + (to[0] - from[0]) * share
        const z = from[1] + (to[1] - from[1]) * share
        return [x, heightAt(x, z), z]
      }
      for (let piece = 0; piece < pieces; piece++) {
        const line = [...at(piece / pieces), ...at((piece + 1) / pieces)]
        if (!line.some(Number.isNaN)) points.push(...line)
      }
    }
    if (!shown)
      for (let away = -half; away <= half; away += step) {
        run([east + away, south - half], [east + away, south + half])
        run([east - half, south + away], [east + half, south + away])
      }
    grid = segments(shown ? sectionGrid(shown, half, step) : points, rule)
    grid.frustumCulled = false
    scene.add(grid)
    scale.textContent = [`Grid ${step} m`, flat && 'parallel view', tall !== 1 && `heights ×${tall}`, moved]
      .filter(Boolean)
      .join(' · ')
  }
  const dropLand = () => {
    if (!landMesh) return
    scene.remove(landMesh)
    landMesh.geometry.dispose()
    landMesh = null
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

  const endsOf = (group: readonly DrawnHole[]) =>
    group.flatMap((hole) => [hole.top, pointAt(hole, hole.length)].map((end) => new THREE.Vector3(...end)))
  /** Where to look and from how far, facing `direction`, to show every place in the middle of the pane. */
  const fit = (ends: readonly THREE.Vector3[], direction: THREE.Vector3) => {
    const upright = Math.tan(((camera.fov / 2) * Math.PI) / 180)
    const sideways = upright * (element.clientHeight ? element.clientWidth / element.clientHeight : 1)
    const right = new THREE.Vector3().crossVectors(UP, direction).normalize()
    const over = new THREE.Vector3().crossVectors(direction, right)
    const centre = new THREE.Box3().setFromPoints([...ends]).getCenter(new THREE.Vector3())
    let distance: number = orbit.minDistance
    // Near holes look larger than far ones, so the middle of the picture is not the middle of the ground.
    for (let pass = 0; pass < CENTRING; pass++) {
      const seen = ends.map((end) => {
        const from = end.clone().sub(centre)
        return { across: from.dot(right), up: from.dot(over), near: flat ? 0 : from.dot(direction) }
      })
      distance = seen.reduce(
        (most, { across, up, near }) =>
          Math.max(most, Math.max(Math.abs(across) / sideways, Math.abs(up) / upright) * ROOM + near),
        orbit.minDistance,
      )
      if (pass === CENTRING - 1) break
      const middle = (places: number[]) => ((Math.min(...places) + Math.max(...places)) / 2) * distance
      const shift = [
        middle(seen.map(({ across, near }) => across / (distance - near))),
        middle(seen.map(({ up, near }) => up / (distance - near))),
      ]
      centre.addScaledVector(right, shift[0]).addScaledVector(over, shift[1])
    }
    return { centre, distance: Math.min(orbit.maxDistance, distance) }
  }
  const thickest = (hole: PlacedHole) => (hole.length * THICKEST) / radius

  const paint: HolesScene['paint'] = (selected, barsOf) => {
    chosen = selected
    intervals.clear()
    for (const hole of placed) intervals.set(hole.site.id, barsOf(hole))
    build()
    draw()
  }
  /** The bars at the present radius. */
  const build = () => {
    dropBars()
    const parts = holes.flatMap((hole) => {
      const spans = (intervals.get(hole.site.id) ?? []).map((span) => ({
        ...span,
        from: span.from * hole.perMetre,
        to: span.to * hole.perMetre,
      }))
      const [path, bar] = (
        hole.site.id === chosen ? [RADIUS.chosenPath, RADIUS.chosenBar] : [RADIUS.path, RADIUS.bar]
      ).map((each) => each * (estimated ? SLIM : 1))
      const most = thickest(hole)
      const whole = [
        ...uncovered(spans, hole.length, 0).map((span) => ({ hole, ...span, color: PATH_COLOR, width: path })),
        ...spans.map((span) => ({ hole, ...span, width: bar * (span.width ?? 1) })),
      ].map((part) => ({ ...part, width: Math.min(most, part.width) }))
      if (directionOf(hole.site).sure) return whole
      const step = Math.max(radius * DASH.radii, hole.length / DASH.most)
      return whole.flatMap((part) => broken(part, step))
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
    const home = holes.find(({ site }) => site.id === chosen)
    if (home) chosenCollar.position.set(...home.top)
    showHoles()
  }

  /** Where a depth is drawn, and in which hole. */
  const find = (place: Place | null) => {
    const hole = place && holes.find(({ site }) => site.id === place.id)
    if (!hole) return null
    const at = pointAt(hole, place.depth * hole.perMetre)
    return visible(at) ? { hole, at, depth: place.depth } : null
  }
  const placeMark = () => {
    const mark = find(marked)
    marker.visible = !!mark && !isBlock()
    if (mark) {
      marker.position.set(...mark.at)
      marker.scale.setScalar(Math.min(thickest(mark.hole) * 1.6, 2.9) * radius)
    }
    const under = find(pointed)
    spot.visible = !!under && !isBlock()
    if (under) spot.position.set(...under.at)
  }

  const dropShells = () => {
    for (const { geometry, material } of shells.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      geometry.dispose()
      material.dispose()
    }
    shells.clear()
  }
  /** The likeliest first, so each shows through the one round it. */
  const placeShells = () => {
    dropShells()
    if (!estimated) return
    const { color, shells: levels, solid } = estimated
    levels.forEach(({ positions, normals, indices }, index) => {
      if (!indices.length) return
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
      geometry.setIndex(new THREE.BufferAttribute(indices, 1))
      // Its depth first, then its colour once: where a surface folds over itself it would else show darker.
      const depth = new THREE.MeshBasicMaterial({ colorWrite: false })
      const skin = new THREE.MeshLambertMaterial({
        color,
        transparent: true,
        opacity: SHELL_OPACITY[solid ? index : 0],
        depthWrite: false,
      })
      skin.onBeforeCompile = rimmed(RIM_OPACITY[solid ? index : 0])
      skin.customProgramCacheKey = () => `rim ${solid ? index : 0}`
      depth.transparent = true
      for (const [step, material] of [depth, skin].entries()) {
        const mesh = new THREE.Mesh(geometry, material)
        mesh.frustumCulled = false
        // All before the marks.
        mesh.renderOrder = (levels.length - index + step / 2) / (levels.length + 2)
        shells.add(mesh)
      }
    })
  }

  /** Holes are hidden in a block: it is solid ground. */
  const isBlock = () => !!layered?.block && !shown
  const showHoles = () => {
    const seen = !isBlock()
    for (const each of [bars, cores, collars]) if (each) each.visible = seen
    const home = holes.find(({ site }) => site.id === chosen)
    chosenCollar.visible = seen && !!home && visible(home.top)
    if (landMesh) landMesh.visible = seen
    placeMark()
  }

  const dropStrata = () => {
    cancelAnimationFrame(fillFrame)
    fillFrame = 0
    filling = { layers: [], after: [] }
    for (const { element: name } of faultTags.splice(0)) name.remove()
    for (const { geometry, material } of strata.children as THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]) {
      geometry.dispose()
      material.dispose()
    }
    strata.clear()
  }
  const placeStrata = () => {
    dropStrata()
    showHoles()
    if (!layered) return
    const { model, solids, looks, faults, drawn, block } = layered
    const count = model.layers.length
    const solidBlock = block && !shown
    model.layers.forEach((layer, index) => {
      const { positions, indices } = shown ? cutOf(model, layer, shown) : solids[index]
      if (!indices.length) return
      const { color, sure } = looks[index]
      const geometry = new THREE.BufferGeometry()
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.setIndex(new THREE.BufferAttribute(indices, 1))
      geometry.computeVertexNormals()
      geometry.morphAttributes.position = [new THREE.BufferAttribute(flattened(positions), 3)]
      const material = solidBlock
        ? new THREE.MeshLambertMaterial({
            color: sure ? color : new THREE.Color(color).lerp(new THREE.Color('#ffffff'), FAINT_MIX),
            side: THREE.DoubleSide,
          })
        : layerSkin(color, sure, !!shown)
      const depth = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true })
      // The deepest first, each by its nearest face only, so one shows through another but not through itself.
      const skins = shown || solidBlock ? [material] : [depth, material]
      const meshes = skins.map((each, step) => {
        const mesh = new THREE.Mesh(geometry, each)
        mesh.frustumCulled = false
        mesh.renderOrder = (count - index + step / 2) / (count + 2)
        return mesh
      })
      filling.layers.unshift(meshes)
      strata.add(...meshes)
    })
    const over: THREE.Object3D[] = []
    if (solidBlock && photo && picture) {
      const lid = lidGeometry(model, photo)
      if (lid)
        over.push(
          new THREE.Mesh(
            lid,
            new THREE.MeshBasicMaterial({
              map: picture,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            }),
          ),
        )
    }
    const sheets = faultSheets(model, faults)
    over.push(...faultMeshes(sheets, shown, solidBlock))
    nameFaults(sheets)
    const traced = drawn.flatMap((points) =>
      points
        .slice(1)
        .flatMap((point, index) =>
          shown && [points[index], point].some((end) => !visible(end)) ? [] : [...points[index], ...point],
        ),
    )
    if (traced.length && !solidBlock)
      over.push(segments(traced, new THREE.LineBasicMaterial({ color: SECTION_COLOR, transparent: true })))
    for (const each of over) each.frustumCulled = false
    filling.after = over
    if (over.length) strata.add(...over)
  }
  const faultMeshes = (sheets: readonly FaultSheet[], slice: Slice | null, block: boolean): THREE.Object3D[] => {
    const lines = sheets.flatMap((sheet) =>
      slice
        ? sheetCut(sheet, slice)
        : // Along the top of each piece.
          Array.from({ length: sheet.corners.length / 12 }, (_, piece) => [
            ...sheet.corners.subarray(piece * 12, piece * 12 + 6),
          ]).flat(),
    )
    if (!lines.length) return []
    const traces = segments(lines, new THREE.LineBasicMaterial({ color: FAULT_COLOR, transparent: true }))
    traces.renderOrder = 1
    if (slice || block) return [traces]
    const geometry = new THREE.BufferGeometry()
    const corners = sheets.flatMap((sheet) => [...sheet.corners])
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3))
    geometry.setIndex(
      Array.from({ length: corners.length / 12 }, (_, piece) => [0, 1, 2, 2, 1, 3].map((at) => piece * 4 + at)).flat(),
    )
    const sheet = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: FAULT_COLOR,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: FAULT_OPACITY,
        depthWrite: false,
      }),
    )
    sheet.renderOrder = 0.99
    return [sheet, traces]
  }
  /** The longest first; those with neither a name, a kind nor a slope have nothing to say. */
  const nameFaults = (sheets: readonly FaultSheet[]) => {
    const said = new Set<string>()
    for (const { fault, corners } of [...sheets].sort((a, b) => b.corners.length - a.corners.length)) {
      const text = [fault.name || fault.kind, fault.slope && slopeWords(fault.slope)].filter(Boolean).join(' · ')
      if (!text || said.has(text)) continue
      const middle = Math.floor(corners.length / 24) * 12
      const at = new THREE.Vector3(...corners.subarray(middle, middle + 3))
      if (!visible(at.toArray())) continue
      said.add(text)
      const name = document.createElement('span')
      name.className =
        'pointer-events-none absolute max-w-[45%] truncate rounded-sm bg-card/80 px-1 text-2xs text-foreground'
      name.textContent = text
      element.append(name)
      faultTags.push({ element: name, at })
      if (said.size === MOST_FAULT_LABELS) break
    }
  }
  /** Each layer grows from its underside to its top. Without motion they appear one by one. */
  const fillIn = () => {
    cancelAnimationFrame(fillFrame)
    const { layers, after } = filling
    if (!layers.length) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    const step = (now: number) => {
      const at = (now - start) / FILL_MS
      const done = at >= layers.length
      layers.forEach((meshes, index) => {
        const share = still ? Number(at >= index) : Math.min(1, Math.max(0, at - index))
        for (const mesh of meshes) {
          mesh.visible = share > 0 || done
          if (mesh.morphTargetInfluences) mesh.morphTargetInfluences[0] = done ? 0 : (1 - share) ** 2
        }
      })
      for (const each of after) each.visible = done
      fillFrame = done ? 0 : requestAnimationFrame(step)
      render()
    }
    fillFrame = requestAnimationFrame(step)
  }

  const dropFace = () => {
    if (!face) return
    scene.remove(face)
    face.geometry.dispose()
    face.material.map?.dispose()
    face.material.dispose()
    face = null
  }
  /** The slice's middle, coloured by the estimate. */
  const placeFace = () => {
    dropFace()
    if (!shown || !estimated) return
    const { model, cutoff, solid } = estimated
    field ??= gradeField(model, cutoff, earth ? surfaceReader(earth) : undefined)
    const cut = sectionOf(field, shown, LEAST_SHOWN)
    if (!cut) return
    const { columns, rows, chances, cover, origin, along, width, height } = cut
    const pixels = new Uint8Array(columns * rows * 4)
    const { r, g, b } = new THREE.Color(estimated.color).convertLinearToSRGB()
    chances.forEach((chance, at) => {
      const share =
        chance >= LIKELY && solid
          ? 0.7 + 0.6 * (chance - LIKELY)
          : (Math.min(LIKELY, Math.max(LEAST_SHOWN, chance)) - LEAST_SHOWN) * 1.1
      // Clear pixels keep the colour, or the edge would be blended with black.
      pixels.set([r * 255, g * 255, b * 255, (share || 0) * cover[at] * 255], at * 4)
    })
    const map = new THREE.DataTexture(pixels, columns, rows)
    map.colorSpace = THREE.SRGBColorSpace
    map.magFilter = map.minFilter = THREE.LinearFilter
    map.needsUpdate = true
    const corner = (right: number, over: number) => [
      origin[0] + along[0] * width * right,
      origin[1] + height * over,
      origin[2] + along[2] * width * right,
    ]
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute([...corner(0, 0), ...corner(1, 0), ...corner(1, 1), ...corner(0, 1)], 3),
    )
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    face = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        opacity: FACE_OPACITY,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    )
    face.frustumCulled = false
    face.scale.y = tall
    scene.add(face)
  }

  const slice: HolesScene['slice'] = (next) => {
    shown = next
    // A slice shows the cut itself: surfaces in front of it would hide it.
    shells.visible = !next
    placeFace()
    placeStrata()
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
    collarPoints.clippingPlanes = planes
    showHoles()
    land.clippingPlanes = planes
    rule.clippingPlanes = planes
    placeGrid()
    draw()
  }

  const look = (target: THREE.Vector3, direction: THREE.Vector3, distance: number) => {
    orbit.target.copy(target)
    camera.position.copy(target).addScaledVector(direction, Math.min(orbit.maxDistance, distance))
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
    if (isBlock()) return null
    const box = element.getBoundingClientRect()
    const pointer = new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      1 - ((event.clientY - box.top) / box.height) * 2,
    )
    const caster = new THREE.Raycaster()
    caster.setFromCamera(pointer, flat ? parallel : camera)
    const slack = (PICK_PX / box.height) * 2 * Math.tan((camera.fov * Math.PI) / 360)
    const hit = pickHole(
      caster.ray.origin.toArray(),
      caster.ray.direction.toArray(),
      holes,
      shown,
      slack,
      (hole, depth) => {
        const width = intervalAt(hole, depth / hole.perMetre)?.width ?? 1
        const bar = hole.site.id === chosen ? RADIUS.chosenBar : RADIUS.bar
        return radius * Math.min(thickest(hole), bar * width * (estimated ? SLIM : 1))
      },
      flat ? camera.position.distanceTo(orbit.target) : undefined,
    )
    return hit && { id: hit.hole.site.id, depth: hit.depth / hit.hole.perMetre }
  }
  const release = (event: PointerEvent) => {
    if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_PX) return
    const hit = holeUnder(event)
    if (hit) onPick(hit.id, hit.depth)
  }
  // The cursor says what can be pressed, so the page need not.
  const hover = (event: PointerEvent) => {
    if (event.buttons) return
    const hit = holeUnder(event)
    renderer.domElement.style.cursor = hit ? 'pointer' : ''
    onPoint(hit)
  }
  const leave = () => onPoint(null)
  renderer.domElement.addEventListener('pointerleave', leave)
  renderer.domElement.addEventListener('pointermove', hover)
  renderer.domElement.addEventListener('pointerdown', press)
  renderer.domElement.addEventListener('pointerup', release)

  return {
    paint,
    estimate: (next) => {
      if (next?.model !== estimated?.model || next?.cutoff !== estimated?.cutoff) field = null
      const slimmed = !next !== !estimated
      estimated = next
      if (slimmed) build()
      placeShells()
      placeFace()
      draw()
    },
    layers: (next) => {
      layered = next
      placeStrata()
      draw()
    },
    fillIn,
    photo: (next) => {
      if (next === photo) return
      photo = next
      picture?.dispose()
      picture = null
      if (next) {
        picture = new THREE.CanvasTexture(next.image)
        picture.colorSpace = THREE.SRGBColorSpace
        picture.anisotropy = 4
      }
      land.map = picture
      land.color.set(next ? '#ffffff' : GROUND_COLOR)
      land.emissiveIntensity = next ? 0 : GROUND_GLOW
      land.needsUpdate = true
      if (landMesh && surface) {
        landMesh.geometry.dispose()
        landMesh.geometry = landGeometry(surface, photo)
      }
      placeStrata()
      draw()
    },
    slice,
    mark: (at) => {
      marked = at
      placeMark()
      draw()
    },
    point: (at) => {
      pointed = at
      placeMark()
      draw()
    },
    stretch: (times) => {
      if (times === tall) return
      const away = camera.position.clone().sub(orbit.target)
      const direction = away.clone().normalize()
      const before = fit(endsOf(framed), direction)
      const ids = new Set(framed.map(({ site }) => site.id))
      const aside = orbit.target.clone().sub(before.centre)
      aside.y *= times / tall
      tall = times
      holes = placed.map((hole) => stretched(hole, tall))
      collars.scale.y = tall
      ghosts.scale.y = tall
      if (landMesh) landMesh.scale.y = tall
      shells.scale.y = tall
      strata.scale.y = tall
      if (face) face.scale.y = tall
      limit()
      if (ids.size) {
        framed = holes.filter(({ site }) => ids.has(site.id))
        const box = boxOf(framed)
        size = box.getSize(new THREE.Vector3()).length() || 100
        level = box.max.y
        // As near and as far to one side as it was, for what it now has to show.
        const now = fit(endsOf(framed), direction)
        look(now.centre.add(aside), direction, (away.length() * now.distance) / before.distance)
      }
      build()
      placeGrid()
      draw()
    },
    opacity: (share) => {
      land.opacity = share
      land.depthWrite = share >= SOLID
      draw()
    },
    ground: (known, drawn) => {
      const next = drawn ? known : null
      surface = next
      if (known !== earth) {
        earth = known
        field = null
        placeFace()
      }
      dropLand()
      if (next) {
        landMesh = new THREE.Mesh(landGeometry(next, photo), land)
        landMesh.renderOrder = -1
        landMesh.scale.y = tall
        landMesh.visible = !isBlock()
        scene.add(landMesh)
      }
      placeGrid()
      draw()
    },
    frame: (id, slice, whole = false, plan = false) => {
      flat = !!slice || plan
      // By the true distances: stretched, a group would lose the holes above and below it.
      const near = new Set((whole ? placed : neighbours(placed, id)).map(({ site }) => site.id))
      framed = holes.filter(({ site }) => near.has(site.id))
      if (
        !flat &&
        fit(endsOf(holes), OPENING_VIEW).distance <= fit(endsOf(framed), OPENING_VIEW).distance * LITTLE_FURTHER
      )
        framed = holes
      if (slice && !whole) {
        const crossing = framed.filter((hole) => depthsInSlice(slice, hole))
        if (crossing.length) framed = crossing
      }
      const box = boxOf(framed)
      size = box.getSize(new THREE.Vector3()).length() || 100
      level = box.max.y
      const height = box.max.y - box.min.y
      const first = fit(endsOf(framed), OPENING_VIEW).distance
      // Holes deeper than their group is wide would put the camera below the ground.
      const above = OPENING_VIEW.clone()
        .setY(Math.max(OPENING_VIEW.y, height / 2 / first + 0.15))
        .normalize()
      // A tiny south component fixes north at the top at the orbit pole.
      const from = slice
        ? new THREE.Vector3(...across(slice))
        : plan
          ? new THREE.Vector3(0, 1, 1e-6).normalize()
          : above
      const { centre, distance } = fit(endsOf(framed), from)
      // The slab can be far from the collars. Keep its grid centred while the camera is square to it.
      if (slice) centre.addScaledVector(from, -fromMiddle(slice, centre.toArray()))
      look(centre, from, !flat && framed.length < holes.length ? distance * STEP_BACK : distance)
      placeGrid()
    },
    frameLayers: () => {
      if (!layered || shown) return
      const box = new THREE.Box3()
      for (const { positions } of layered.solids)
        if (positions.length) box.union(new THREE.Box3().setFromArray(positions))
      if (box.isEmpty()) return
      box.min.y *= tall
      box.max.y *= tall
      const spread = box.getSize(new THREE.Vector3()).length()
      orbit.maxDistance = Math.max(orbit.maxDistance, spread * FURTHEST)
      orbit.maxTargetRadius = Math.max(orbit.maxTargetRadius, spread)
      const corners = [box.min.x, box.max.x].flatMap((x) =>
        [box.min.y, box.max.y].flatMap((y) => [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z))),
      )
      flat = false
      const { centre, distance } = fit(corners, OPENING_VIEW)
      look(centre, OPENING_VIEW.clone(), distance)
      placeGrid()
    },
    zoom: (factor) => {
      const away = camera.position.clone().sub(orbit.target)
      const distance = Math.min(orbit.maxDistance, Math.max(orbit.minDistance, away.length() * factor))
      look(orbit.target.clone(), away.normalize(), distance)
    },
    face: (slice) =>
      look(orbit.target.clone(), new THREE.Vector3(...across(slice)), camera.position.distanceTo(orbit.target)),
    dispose: () => {
      cancelAnimationFrame(waiting)
      cancelAnimationFrame(fillFrame)
      watch.disconnect()
      orbit.dispose()
      dropBars()
      dropShells()
      dropStrata()
      dropFace()
      dropGrid()
      dropLand()
      scale.remove()
      tag.remove()
      round.dispose()
      picture?.dispose()
      collars.geometry.dispose()
      chosenCollar.geometry.dispose()
      spot.geometry.dispose()
      ghosts.geometry.dispose()
      marker.geometry.dispose()
      marker.material.dispose()
      cylinder.dispose()
      for (const material of [solid, line, outside, land, rule, collarPoints, chosenPoint, pointedPoint])
        material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}

/** Denser where a surface turns away from the eye, as glass is: without it a clear surface reads as a flat shape. */
const rimmed = (opacity: number) => (shader: { fragmentShader: string }) => {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `float turned = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));
    diffuseColor.a = mix(diffuseColor.a, ${opacity.toFixed(2)}, turned * turned);
    outgoingLight *= mix(1.0, ${RIM_SHADE.toFixed(2)}, turned * turned);
    #include <opaque_fragment>`,
  )
}

/** A stretch as dashes: full width, then thin, the pattern counted from the top of the hole. */
function broken<T extends Span & { width: number }>(part: T, step: number): T[] {
  const pieces: T[] = []
  let at = part.from
  for (let dash = Math.floor(part.from / step); at < part.to; dash++)
    for (const [end, width] of [
      [(dash + DASH.share) * step, part.width],
      [(dash + 1) * step, Math.min(part.width, RADIUS.path / 2)],
    ]) {
      const to = Math.min(end, part.to)
      if (to > at) {
        pieces.push({ ...part, from: at, to, width })
        at = to
      }
    }
  return pieces
}

function roundTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  if (context) {
    context.fillStyle = '#ffffff'
    context.beginPath()
    context.arc(16, 16, 15, 0, Math.PI * 2)
    context.fill()
  }
  return new THREE.CanvasTexture(canvas)
}

/** A layer as clear glass, or as a slice's flat colour. */
function layerSkin(color: string, sure: boolean, cut: boolean) {
  const look = { color, side: THREE.DoubleSide, transparent: true, depthWrite: false }
  return cut
    ? new THREE.MeshBasicMaterial({ ...look, opacity: LAYER_OPACITY[sure ? 'cut' : 'cutFaint'] })
    : new THREE.MeshLambertMaterial({ ...look, opacity: LAYER_OPACITY[sure ? 'body' : 'bodyFaint'] })
}

/** A body squashed onto its own underside: where filling it in starts from. */
function flattened(positions: Float32Array) {
  const lowest = new Map<string, number>()
  const place = (at: number) => `${positions[at]} ${positions[at + 2]}`
  for (let at = 0; at < positions.length; at += 3)
    lowest.set(place(at), Math.min(lowest.get(place(at)) ?? Infinity, positions[at + 1]))
  const flat = positions.slice()
  for (let at = 0; at < flat.length; at += 3) flat[at + 1] = lowest.get(place(at))!
  return flat
}

/** Where a place falls on the photo, for its texture. */
const onPhoto = ({ west, east, north, south }: Photo, x: number, y: number) => [
  (x - west) / (east - west),
  (south - y) / (south - north),
]

/** The top of a block, to lay the photo on. */
function lidGeometry({ layers, columns, rows, east, south, step }: LayerModel, photo: Photo) {
  const highest = (node: number) =>
    layers.reduce((most, { top }: Layer) => (Number.isNaN(top[node]) ? most : Math.max(most, top[node])), -Infinity)
  const ups = Float32Array.from({ length: columns * rows }, (_, node) => highest(node))
  const axis = (from: number, length: number) => Float32Array.from({ length }, (_, at) => from + at * step)
  const surface = {
    east: axis(east, columns),
    south: axis(south, rows),
    up: ups.map((up) => (Number.isFinite(up) ? up : NaN)),
  }
  const lid = landGeometry(surface, photo)
  if (lid.index?.count) return lid
  lid.dispose()
  return null
}

function landGeometry({ east, south, up }: Surface, photo: Photo | null) {
  const points = new Float32Array(up.length * 3)
  const faces: number[] = []
  const known = (...cells: number[]) => cells.every((cell) => !Number.isNaN(up[cell]))
  for (let row = 0; row < south.length; row++)
    for (let col = 0; col < east.length; col++) {
      const at = row * east.length + col
      points.set([east[col], Number.isNaN(up[at]) ? 0 : up[at], south[row]], at * 3)
      const [right, below, corner] = [at + 1, at + east.length, at + east.length + 1]
      if (col + 1 < east.length && row + 1 < south.length && known(at, right, below, corner))
        faces.push(at, below, right, right, below, corner)
    }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(points, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  if (photo)
    geometry.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        [...south].flatMap((y) => [...east].flatMap((x) => onPhoto(photo, x, y))),
        2,
      ),
    )
  return geometry
}
