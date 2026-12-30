import * as THREE from 'three'
import { createLocalMesh, createLocalScene } from '@pgmaps/geo-toolkit/local-scene'
import { chooseEngine } from '@/lib/engines/chooseEngine'
import { DRAW_WAIT_MS, SCENE_MESHES, startEngineSession } from '@/lib/engines/engineSession'
import { buildLiveScene, meshToPackage } from '@/lib/engines/liveScene'
import type { SceneCamera } from '@/lib/engines/sceneCamera'
import { fitCampus, original } from './alignment'
import { initialDraft } from './campusJourney'
import { campusShells } from './closedBuildings'
import type { GroundHeight } from './campusGround'
import { outdoorDrawing } from './campusOutdoor'
import { deckElevation, storeyElevation, venueFrame, type Venue } from './mapFloors'
import grid from './campus-ground.json'
import { resizedCamera, surfaceCamera } from '@/lib/photoMatching/surfaceProjection'
import { cameraAxes } from '@/lib/photoMatching/photoPose'
import { snapPoint, type OnScreen } from '@/lib/photoMatching/snapPick'
import { photoCamera, photoFrame, photoWallBases, type Camera, type Spot } from './campusPhoto'

// The same compact drawings as the map. Project to east, up, south once,
// so a pick on a post or rooftop has its actual model elevation.
export function photoModel(venue: Venue, ground?: GroundHeight) {
  const frame = venueFrame(venue, fitCampus(initialDraft().draft?.project ?? original))
  const [lng, lat] = frame.at(0, 0)
  const local = photoFrame({ lng, lat })
  const base = venue === 'main' ? grid.floor1 : storeyElevation(`${venue}-1`)
  function fromModel([x, y, z]: [number, number, number]) {
    const [lng, lat] = frame.at(x, z)
    return local.point({ lng, lat, elevation: base + y })
  }
  const { positions, colors, indices } = campusShells[venue]
  const points = new Float32Array(positions.length)
  for (let i = 0; i < positions.length; i += 3) {
    points.set(fromModel([positions[i], positions[i + 1], positions[i + 2]]), i)
  }
  if (venue === 'main' && ground) {
    const grades = photoWallBases(campusShells.main, frame.at, ground, base, deckElevation(base))
    for (const [index, elevation] of grades) points[index * 3 + 1] = elevation
  }
  return {
    ...local,
    venue,
    base,
    fromModel,
    drawing: { positions: points, colors, indices },
    /** Lamps, stairs and shelters: drawn and paired with, never measured as building edges or walls. */
    outdoor: outdoorDrawing(local),
  }
}
export type Model = ReturnType<typeof photoModel>

/** The building and what stands round it. */
function modelMeshes(model: Model) {
  const parts = [model.drawing, model.outdoor].map(createLocalMesh)
  const object = new THREE.Group()
  object.add(...parts.map((part) => part.object))
  return {
    object,
    dispose() {
      for (const part of parts) part.dispose()
    },
  }
}

const creases = new WeakMap<Model, Float32Array>()
/** The model's corners and edges, worked out once: where two faces meet at an angle, or one ends. */
function modelEdges(model: Model) {
  const known = creases.get(model)
  if (known) return known
  const parts = [model.drawing, model.outdoor].map(({ positions, indices }) => {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setIndex(new THREE.BufferAttribute(indices, 1))
    const edges = new THREE.EdgesGeometry(geometry, 20)
    const ends = edges.getAttribute('position').array as Float32Array
    geometry.dispose()
    edges.dispose()
    return ends
  })
  const all = new Float32Array(parts[0].length + parts[1].length)
  all.set(parts[0])
  all.set(parts[1], parts[0].length)
  creases.set(model, all)
  return all
}

/** How far a click reaches for a corner: pixels, and no farther than this on the model. */
const SNAP_PX = 8
const SNAP_METRES = 0.75

export type FacadeTexture = { pixels: ImageData; depth: Float32Array }

// Project onto the *existing* triangles. A second transparent mesh can bleed through
// the building and leaves a seam at grazing angles. Here the camera's own, nearest
// depth decides visibility, independently of the orbit used to inspect the result.
function facadeMaterial(model: Model, pose: Camera, { pixels, depth }: FacadeTexture) {
  const { width, height, data } = pixels
  const image = new THREE.DataTexture(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width, height)
  image.minFilter = image.magFilter = THREE.LinearFilter
  const visible = new THREE.DataTexture(depth, width, height, THREE.RedFormat, THREE.FloatType)
  image.needsUpdate = visible.needsUpdate = true
  const { right, down, forward } = cameraAxes(pose)
  const { focalPx } = resizedCamera(pose, pixels)
  const material = new THREE.ShaderMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    uniforms: {
      eye: { value: model.point({ ...pose, elevation: pose.altitudeMeters }) },
      // Camera axes are east, north, up. Local vertices are east, up, south.
      axes: { value: new THREE.Matrix3().set(...right, ...down, ...forward) },
      focal: { value: [focalPx / width, focalPx / height] },
      image: { value: image },
      visible: { value: visible },
    },
    vertexShader: `
      varying vec3 xyz, rgb;
      uniform vec3 eye;
      void main() {
        xyz = position - eye;
        rgb = color;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 xyz, rgb;
      uniform mat3 axes;
      uniform vec2 focal;
      uniform sampler2D image;
      uniform highp sampler2D visible;
      void main() {
        gl_FragColor = vec4(rgb, 1.);
        vec3 normal = normalize(cross(dFdx(xyz), dFdy(xyz)));
        vec3 ray = axes * vec3(xyz.x, -xyz.z, xyz.y);
        if (abs(normal.y) > 0.3 || ray.z <= 0.) return;
        vec2 p = ray.xy / ray.z;
        vec2 uv = 0.5 + focal * p;
        if (any(lessThan(uv, vec2(0.))) || any(greaterThanEqual(uv, vec2(1.)))) return;
        // The nearest depth sample is at a pixel centre. Compare it with
        // that ray's intersection with this face, avoiding stripes on sloping
        // walls. At grazing angles the image would stretch beyond recognition.
        vec3 n = axes * vec3(normal.x, -normal.z, normal.y);
        if (abs(dot(n, normalize(ray))) < 0.18) return;
        vec2 size = vec2(textureSize(visible, 0));
        vec2 centre = (floor(uv * size) + 0.5) / size;
        float expected = dot(n, ray) / dot(n, vec3((centre - 0.5) / focal, 1.));
        float hit = texture2D(visible, centre).r;
        if (hit > 0. && abs(hit - expected) < 0.12) gl_FragColor = texture2D(image, uv);
      }`,
  })
  // Centre the oblique inspection on the photographed walls, which can be
  // at quite different distances from the camera across the campus.
  const camera = surfaceCamera({
    pose: resizedCamera(pose, pixels),
    eye: model.point({ ...pose, elevation: pose.altitudeMeters }),
  })
  const centre = new THREE.Vector3()
  let hits = 0
  const stride = Math.max(1, Math.ceil(Math.max(width, height) / 32))
  for (let y = 0; y < height; y += stride) {
    for (let x = 0; x < width; x += stride) {
      const hit = camera.sample(depth, x + 0.5, y + 0.5)
      if (hit) {
        centre.add(new THREE.Vector3(...hit))
        hits++
      }
    }
  }
  return {
    material,
    target: hits ? centre.divideScalar(hits) : undefined,
    dispose() {
      material.dispose()
      image.dispose()
      visible.dispose()
    },
  }
}

export type PickedOn = 'building' | 'outdoor' | 'ground'

export function campusPicker(
  host: HTMLElement,
  model: Model,
  pick: (spot: Spot, on: PickedOn) => void,
  /** For pairing points: draws the lamps, stairs and shelters too, and lets them be picked. */
  { landmarks = false }: { landmarks?: boolean } = {},
) {
  const view = createLocalScene({ label: 'Campus landmarks', onChange: draw })
  const { canvas, camera, scene } = view
  canvas.className = 'block size-full cursor-crosshair'
  host.prepend(canvas)
  const shell = createLocalMesh(model.drawing)
  scene.add(shell.object)
  const outdoor = landmarks ? createLocalMesh(model.outdoor) : undefined
  if (outdoor) scene.add(outdoor.object)
  let snapping = false
  const inView = new THREE.Vector3()
  const depthOf = (point: THREE.Vector3) => -inView.copy(point).applyMatrix4(camera.matrixWorldInverse).z
  /** The first surface under a spot on the screen. */
  function hit(x: number, y: number) {
    const building = view.pick(shell.object, x, y)
    const piece = outdoor && view.pick(outdoor.object, x, y)
    if (piece && (!building || depthOf(piece) < depthOf(building))) return { point: piece, on: 'outdoor' as const }
    return building && { point: building, on: 'building' as const }
  }
  function snapped(x: number, y: number) {
    const [w, h] = [host.clientWidth, host.clientHeight]
    const project = (e: number, up: number, s: number): OnScreen => {
      inView.set(e, up, s).applyMatrix4(camera.matrixWorldInverse)
      return { x: w / 2 + inView.x * camera.zoom, y: h / 2 - inView.y * camera.zoom, depth: -inView.z }
    }
    // One pixel is 1 / zoom metres in this parallel view.
    const reach = Math.max(1.5, Math.min(SNAP_PX, SNAP_METRES * camera.zoom))
    const spot = snapPoint(modelEdges(model), project, { x, y }, reach, (corner) => {
      const front = hit(corner.x, corner.y)
      return !front || depthOf(front.point) > corner.depth - 0.2
    })
    return spot && new THREE.Vector3(...spot.point)
  }
  const markers: { node: HTMLElement; point: [number, number, number] }[] = []
  let direction: HTMLSpanElement | undefined
  let heading = 0
  const plain = shell.object.material
  let facade: ReturnType<typeof facadeMaterial> | undefined
  let overlay: ((project: typeof view.project) => void) | undefined
  let editingView: Parameters<typeof view.move>[0] | undefined
  function draw() {
    view.render()
    overlay?.(view.project)
    for (const { node, point } of markers) {
      const [x, y] = view.project(point)
      node.style.left = x + 'px'
      node.style.top = y + 'px'
      if (direction && node === markers[0].node) {
        const [u, v] = view.project([point[0] + Math.sin(heading), point[1], point[2] - Math.cos(heading)])
        direction.style.transform = 'rotate(' + Math.atan2(u - x, y - v) + 'rad)'
      }
    }
  }
  function size() {
    view.resize(host.clientWidth, host.clientHeight, Math.min(devicePixelRatio, 2))
    draw()
  }
  function reset() {
    const zoom = view.frame(shell.object.geometry, {
      offset: new THREE.Vector3(0, 380, 260),
      width: host.clientWidth,
      height: host.clientHeight,
    })
    view.focus(view.controls.target.clone(), zoom * 0.92)
  }
  size()
  reset()
  const observer = new ResizeObserver(size)
  observer.observe(host)
  let press: PointerEvent | undefined
  canvas.onpointerdown = (e) => {
    press = e.isPrimary && e.button === 0 ? e : undefined
  }
  canvas.onpointerup = (e) => {
    if (
      !press ||
      e.pointerId !== press.pointerId ||
      Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) > 4
    )
      return
    press = undefined
    const corner = snapping && snapped(e.offsetX, e.offsetY)
    const found = corner ? { point: corner, on: 'building' as const } : hit(e.offsetX, e.offsetY)
    if (found) pick(model.at(found.point.x, found.point.y, found.point.z), found.on)
    else {
      // A location for the camera can be picked in open space. Never
      // count the background as a measured building landmark.
      const ray = new THREE.Raycaster()
      ray.setFromCamera(
        new THREE.Vector2((2 * e.offsetX) / host.clientWidth - 1, 1 - (2 * e.offsetY) / host.clientHeight),
        camera,
      )
      const ground = ray.ray.intersectPlane(
        new THREE.Plane(new THREE.Vector3(0, 1, 0), -model.base),
        new THREE.Vector3(),
      )
      if (ground) pick(model.at(ground.x, ground.y, ground.z), 'ground')
    }
  }
  function clear() {
    for (const { node } of markers) node.remove()
    markers.length = 0
    direction = undefined
  }
  // Have the corners ready before the first click asks for them.
  const ready = landmarks ? setTimeout(() => modelEdges(model), 400) : undefined
  return {
    reset,
    /** Whether a click takes the corner or edge beside it. */
    snap(on: boolean) {
      snapping = on
    },
    /** Looks from above and behind a camera, the way it faces. Without a bearing, from the south. */
    lookFrom(eye: Spot, bearing = 0) {
      const angle = THREE.MathUtils.degToRad(bearing)
      const [x, y, z] = model.point(eye)
      view.move(
        {
          target: new THREE.Vector3(x + 35 * Math.sin(angle), y + 4, z - 35 * Math.cos(angle)),
          zoom: Math.min(host.clientWidth, host.clientHeight) / 100,
          tilt: 0.96,
          azimuth: -angle,
        },
        0,
      )
    },
    overlay(drawMarkers: typeof overlay) {
      overlay = drawMarkers
      overlay?.(view.project)
    },
    project(pose?: Camera, texture?: FacadeTexture) {
      const last = facade
      facade = pose && texture ? facadeMaterial(model, pose, texture) : undefined
      shell.object.material = facade ? [facade.material] : plain
      last?.dispose()
      draw()
    },
    overview(points: [number, number, number][]) {
      if (!points.length) return
      const box = new THREE.Box3().setFromPoints(points.map((p) => new THREE.Vector3(...p)))
      const span = box.getSize(new THREE.Vector3())
      view.move(
        {
          target: box.getCenter(new THREE.Vector3()),
          tilt: 0.04,
          zoom: Math.min(host.clientWidth / (span.x + 20), host.clientHeight / (span.z + 20)) * 0.8,
        },
        0,
      )
    },
    centre(pose: Camera, oblique = false) {
      const angle = THREE.MathUtils.degToRad(pose.bearing)
      const target = new THREE.Vector3(...model.point({ ...pose, elevation: pose.altitudeMeters }))
      if (!oblique && Math.hypot(target.x, target.z) > 400) {
        const margin = 210
        this.overview([
          [target.x, target.y, target.z],
          [-margin, model.base, -margin],
          [margin, model.base, margin],
        ])
        return
      }
      target.x += 20 * Math.sin(angle)
      target.z -= 20 * Math.cos(angle)
      view.move(
        {
          target: oblique && facade?.target ? facade.target : target,
          zoom: Math.min(host.clientWidth, host.clientHeight) / (oblique ? 65 : 140),
          tilt: oblique ? 1.04 : 0.04,
          azimuth: oblique ? -angle : 0,
        },
        0,
      )
    },
    mark(spots: Spot[], bearing?: number) {
      clear()
      if (editingView && bearing === undefined) {
        view.move(editingView, 0)
        editingView = undefined
      }
      spots.forEach((spot, i) => {
        const node = document.createElement('span')
        node.className =
          'pointer-events-none absolute grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-background bg-primary text-xs font-semibold text-primary-foreground'
        node.textContent = i === 0 ? 'C' : String(i)
        if (i === 0 && bearing !== undefined) {
          heading = THREE.MathUtils.degToRad(bearing)
          direction = document.createElement('span')
          direction.className = 'absolute inset-0 text-center'
          const arrow = document.createElement('span')
          arrow.className = 'absolute bottom-full left-1/2 -translate-x-1/2 text-primary'
          arrow.textContent = '▲'
          direction.append(arrow)
          node.style.zIndex = '1'
          node.append(direction)
        }
        host.append(node)
        markers.push({ node, point: model.point(spot) })
      })
      if (bearing !== undefined) {
        // Keep the solved camera and its landmarks in view, including
        // the closest corner, even when the editing view was zoomed in.
        editingView = {
          target: view.controls.target.clone(),
          zoom: camera.zoom,
          tilt: view.controls.getPolarAngle(),
          azimuth: view.controls.getAzimuthalAngle(),
        }
        const box = new THREE.Box3().setFromPoints(markers.map((m) => new THREE.Vector3(...m.point)))
        const span = box.getSize(new THREE.Vector3())
        view.move(
          {
            target: box.getCenter(new THREE.Vector3()),
            tilt: 0,
            zoom: Math.min(host.clientWidth / (span.x + 15), host.clientHeight / (span.z + 15)) * 0.86,
          },
          0,
        )
      }
      draw()
    },
    dispose() {
      clear()
      facade?.dispose()
      clearTimeout(ready)
      observer.disconnect()
      shell.dispose()
      outdoor?.dispose()
      view.dispose()
    },
  }
}

function engineMesh(id: string, drawing: Model['drawing']) {
  // The indoor shader draws both sides. Give a one-sided engine both
  // windings, including the thin faces under the handrails.
  const { positions, colors, indices } = drawing
  const faces = new Uint32Array(indices.length * 2)
  faces.set(indices)
  faces.set(indices.slice().reverse(), indices.length)
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  const normals = geometry.getAttribute('normal').array as Float32Array
  geometry.dispose()
  const linear = Float32Array.from(
    { length: 256 },
    (_, i) => new THREE.Color().setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r,
  )
  return meshToPackage(
    { axes: ['east', 'up', 'south'], origin: [0, 0, 0] },
    {
      id,
      positions,
      indices: faces,
      colors: Float32Array.from(colors, (n) => linear[n]),
      normals,
      unlit: true,
    },
  )
}

function aim(lens: THREE.PerspectiveCamera, next: SceneCamera) {
  const [east, north, height] = next.position
  lens.position.set(east, height, -north)
  lens.fov = next.verticalFovDegrees
  lens.rotation.set(
    THREE.MathUtils.degToRad(next.pitchDegrees),
    -THREE.MathUtils.degToRad(next.bearingDegrees),
    0,
    'YXZ',
  )
}

/** The building from a camera as one still picture, `width` pixels across, in the photo's shape. */
export function perspectivePicture(model: Model, pose: Camera, width: number): HTMLCanvasElement {
  const height = Math.round((width * pose.height) / pose.width)
  const { camera, scale, middle } = photoCamera(model, pose)
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const shell = modelMeshes(model)
  try {
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0xe6f1f6)
    scene.add(shell.object)
    const lens = new THREE.PerspectiveCamera(camera.verticalFovDegrees, width / height, 0.05, 2000)
    aim(lens, camera)
    lens.updateProjectionMatrix()
    renderer.setSize(Math.round(width * scale), Math.round(height * scale), false)
    renderer.render(scene, lens)
    // The renderer stands upright: turn its picture by the roll and crop it, as the live view does.
    const picture = document.createElement('canvas')
    picture.width = width
    picture.height = height
    const context = picture.getContext('2d')
    if (!context) throw Error('This browser could not draw the model.')
    context.translate(width * middle[0], height * middle[1])
    context.rotate(THREE.MathUtils.degToRad(pose.roll))
    context.drawImage(renderer.domElement, (-width * scale) / 2, (-height * scale) / 2, width * scale, height * scale)
    return picture
  } finally {
    shell.dispose()
    renderer.dispose()
  }
}

function localPicture(host: HTMLElement, model: Model, camera: SceneCamera) {
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  const lens = new THREE.PerspectiveCamera(camera.verticalFovDegrees, 1, 0.05, 2000)
  function move(next: SceneCamera) {
    aim(lens, next)
    draw()
  }
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xe6f1f6)
  const shell = modelMeshes(model)
  scene.add(shell.object)
  renderer.domElement.className = 'absolute inset-0 size-full'
  host.append(renderer.domElement)
  const draw = () => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    lens.aspect = w / h
    lens.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    renderer.render(scene, lens)
  }
  const observer = new ResizeObserver(draw)
  observer.observe(host)
  move(camera)
  return {
    move,
    dispose() {
      observer.disconnect()
      shell.dispose()
      renderer.domElement.remove()
      renderer.dispose()
    },
  }
}

export function renderPerspective(
  host: HTMLElement,
  model: Model,
  camera: SceneCamera,
  status: (note: string) => void,
) {
  const plan = chooseEngine({
    engines: ['smartimposter'],
    preference: 'auto',
    device: { webGpu: 'gpu' in navigator, coarsePointer: matchMedia('(pointer: coarse)').matches },
    env: import.meta.env,
  })
  let active: { move: (pose: SceneCamera) => void; dispose: () => void } | undefined
  let current = camera
  function fallback(reason: string) {
    status(reason + ' Showing the local building model.')
    active = localPicture(host, model, current)
  }
  if (!plan.engine) fallback(plan.reason ?? 'No engine is available.')
  else {
    try {
      status('Starting ' + plan.label + '…')
      const session = startEngineSession(plan.url, host, {
        label: plan.label,
        needs: [SCENE_MESHES],
        drawWaitMs: DRAW_WAIT_MS,
      })
      active = { move: (next) => session.setCamera({ ...next }), dispose: () => session.dispose() }
      session.onFailure((reason) => {
        session.dispose()
        fallback(reason)
      })
      session.onReady(() => status(plan.label))
      session.setMeshes([engineMesh('campus', model.drawing), engineMesh('outdoor', model.outdoor)])
      session.setScene(
        buildLiveScene({
          origin: model.origin,
          camera,
          // The campus mesh includes the decks and landings. Leave terrain
          // unmeasured to keep the engine's procedural ground and vegetation
          // out of the comparison, just as in the local mesh preview.
          shape: { near: { half: 280, spacing: 20 } },
          trees: [],
          treeSource: 'measured',
          groundAt: () => NaN,
        }),
      )
      session.setCamera({ ...camera })
    } catch (error) {
      active?.dispose()
      fallback(error instanceof Error ? error.message : 'The engine could not start.')
    }
  }
  return {
    move(next: SceneCamera) {
      current = next
      active?.move(next)
    },
    dispose() {
      active?.dispose()
    },
  }
}
