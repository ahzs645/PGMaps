import * as THREE from 'three'
import { createLocalScene } from '@pgmaps/geo-toolkit/local-scene'
import { openingFaces, type DrawingFloor } from './interiorDrawing'
import { drawingColours as colours } from './presentation'
import { chooseLabels, distanceTo, NEAR_ROUTE, type RoomLabel } from './roomLabels'

// The campus drawing's colours (`presentation.ts`), so a Sport Centre or Forestry Laboratory floor
// reads as the same map as a main-campus floor: unlit, walls two-toned rather than shaded by a
// light, and the same paper, walking-area tint, stairs, openings, route and ends. Dark appearance
// is the host's: it draws this element through `drawingAppearance(dark).filter`.
const tints = {
  washroom: '#c5daff',
  assumed: '#f6cb82',
  shared: '#f4e4c8',
  /** A chosen room's floor, a pale step of the selection ring's blue. */
  chosen: '#bcdcf0',
  /** The campus stairs' riser shade, so the treads show on the stairs' own tint. */
  treads: '#9fb3a9',
  stairsLink: '#2f6b55',
}

/** The screen a followed step's cards cover, in CSS pixels. */
export interface StepCards {
  top: number
  bottom: number
}

/** A named room's floor colour, by the room-use words the campus drawing reads. */
function fill(name: string) {
  if (/stair/i.test(name)) return colours.stairs
  if (/wash|shower|w,c|gender/i.test(name)) return tints.washroom
  if (/lobby|foyer|corridor|vestibule|circulation|hallway|entry/i.test(name)) return colours.walkway
  if (/office/i.test(name)) return colours.rooms.office
  return colours.rooms.other
}

/**
 * A shared renderer for the visitor plans and local drawing reviews. With `names`, the labels follow
 * the campus map's rules (`roomLabels.ts`); a review shows every number it has room for.
 */
export function interiorScene(
  host: HTMLElement,
  floor: DrawingFloor,
  plan: boolean,
  labels: HTMLElement[],
  names?: readonly RoomLabel[],
) {
  let frame = 0,
    selected = -1,
    fit = 1
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw)
  }
  const view = createLocalScene({ label: floor.name + ' · interior drawing', onChange: schedule, maxTilt: 1.32 })
  const { scene, canvas, camera, controls } = view
  canvas.className = 'block size-full'
  host.prepend(canvas)
  scene.background = new THREE.Color(colours.paper)
  const geometry = (positions: number[]) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    return geo
  }
  function faces(points: number[], color: string) {
    const mesh = new THREE.Mesh(geometry(points), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }))
    scene.add(mesh)
    return mesh
  }
  // A level triangle is a top and any other a side, coloured as the campus drawing's walls are.
  function twoTone(points: number[], top: string, side: string) {
    const geo = geometry(points)
    const [up, across] = [new THREE.Color(top), new THREE.Color(side)]
    const rgb = new Float32Array(points.length)
    for (let i = 0; i < points.length; i += 9) {
      const c = points[i + 1] === points[i + 4] && points[i + 1] === points[i + 7] ? up : across
      for (let k = 0; k < 9; k += 3) rgb.set([c.r, c.g, c.b], i + k)
    }
    geo.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
    scene.add(mesh)
    return mesh
  }
  const areas = floor.regions.map((r) => {
    const color = r.assumed
      ? tints.assumed
      : r.shared
        ? tints.shared
        : r.room < 0
          ? colours.walkway
          : fill(floor.rooms[r.room]?.name ?? '')
    return { room: r.shared ? -1 : r.room, mesh: faces(r.positions, color), color }
  })
  twoTone(floor.stairs, colours.stairs, tints.treads)
  const walls = twoTone(floor.walls, colours.wallTop, colours.wallSide)
  const counters = twoTone(floor.counters ?? [], colours.counter, colours.counterSide)
  for (const mesh of [walls, counters]) mesh.scale.y = plan ? 0.003 : 1
  if (!plan) faces(floor.doors, colours.opening)
  if (floor.openings) faces(openingFaces(floor, plan, false), colours.opening)
  const roomDoors = floor.openings && faces(openingFaces(floor, plan, true), colours.opening)
  const strokes = geometry(floor.strokes)
  // Small buildings can have walls taller on screen than the fit padding.
  const boundsGeometry = plan ? strokes : geometry(floor.strokes.concat(floor.walls))
  scene.add(new THREE.LineSegments(strokes, new THREE.LineBasicMaterial({ color: colours.wallSide })))
  scene.add(new THREE.LineSegments(geometry(floor.treads), new THREE.LineBasicMaterial({ color: tints.treads })))
  const markers = (floor.connections ?? []).map((c) => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 20, 12),
      new THREE.MeshBasicMaterial({
        color: c.kind === 'stairs' ? tints.stairsLink : colours.lift,
        depthTest: false,
        transparent: true,
      }),
    )
    dot.renderOrder = 3
    dot.position.set(c.at[0], !plan && c.kind === 'elevator' ? 2.8 : 0.2, c.at[1])
    scene.add(dot)
    return dot
  })
  let stopId = ''
  const trace = new THREE.Group()
  // The campus drawing's route: a white casing under the line, both over everything else.
  const casing = new THREE.MeshBasicMaterial({ color: colours.routeCasing, transparent: true, depthTest: false })
  const paint = new THREE.MeshBasicMaterial({ color: colours.route, transparent: true, depthTest: false })
  for (const t of floor.traces) {
    const pts = t.points.map(([x, z], i) => new THREE.Vector3(x, 0.16 + (t.rise?.[i] ?? 0), z))
    const path = new THREE.CurvePath<THREE.Vector3>()
    pts.slice(1).forEach((p, i) => path.add(new THREE.LineCurve3(pts[i], p)))
    for (const [material, radius, order] of [
      [casing, 0.26, 4],
      [paint, 0.16, 5],
    ] as const) {
      const line = new THREE.Mesh(new THREE.TubeGeometry(path, 128, radius, 8), material)
      line.renderOrder = order
      trace.add(line)
      for (const p of [pts[0], pts[pts.length - 1]]) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(radius + 0.08), material)
        dot.renderOrder = order
        dot.position.copy(p)
        trace.add(dot)
      }
    }
  }
  trace.visible = false
  scene.add(trace)
  function draw() {
    frame = 0
    view.render()
    // Always keep the active label. Reveal neighbouring numbers as the user zooms in.
    const placed: [number, number][] = []
    const marker = markers.find((m) => m.visible)
    if (marker) placed.push(view.project([marker.position.x, marker.position.y, marker.position.z]))
    if (names) return drawNames(names, placed)
    const order = labels.map((_, i) => i)
    if (selected >= 0) order.unshift(...order.splice(selected, 1))
    for (const i of order) {
      const [x, z] = floor.rooms[i].at
      const [u, v] = view.project([x, 0.25, z])
      const el = labels[i]
      const hidden =
        u < 30 ||
        v < 16 ||
        u > host.clientWidth - 30 ||
        v > host.clientHeight - 16 ||
        placed.some(([a, b]) => Math.abs(u - a) < 59 && Math.abs(v - b) < 32)
      el.style.display = hidden ? 'none' : ''
      if (!hidden) {
        placed.push([u, v])
        el.style.left = u + 'px'
        el.style.top = v + 'px'
      }
    }
  }
  const onMap = new Set<number>()
  function drawNames(names: readonly RoomLabel[], taken: [number, number][]) {
    const walk = trace.visible ? floor.traces[0]?.points : undefined
    const seen = floor.rooms.flatMap((room, i) => {
      const [x, y] = view.project([room.at[0], 0.25, room.at[1]])
      if (x < 8 || y < 8 || x > host.clientWidth - 8 || y > host.clientHeight - 8) return []
      const chosen = i === selected
      if (walk && !chosen && names[i].rank !== 'landmark' && distanceTo(walk, ...room.at) > NEAR_ROUTE) return []
      const { offsetWidth: width, offsetHeight: height } = labels[i]
      const rank = chosen ? ('landmark' as const) : names[i].rank
      return [{ ...names[i], rank, x, y, width, height, shown: chosen || onMap.has(i), i, chosen }]
    })
    // The chosen place first, whatever else is near it.
    seen.sort((a, b) => Number(b.chosen) - Number(a.chosen))
    const boxes = taken.map(([x, y]) => ({ x0: x - 12, y0: y - 12, x1: x + 12, y1: y + 12 }))
    const kept = new Set(chooseLabels(seen, camera.zoom, boxes).map((n) => seen[n].i))
    onMap.clear()
    labels.forEach((el, i) => {
      const at = seen.find((s) => s.i === i)
      if (at) {
        el.style.left = at.x + 'px'
        el.style.top = at.y + 'px'
      }
      if (kept.has(i)) onMap.add(i)
      el.style.opacity = kept.has(i) ? '1' : '0'
      el.style.pointerEvents = kept.has(i) ? '' : 'none'
      el.tabIndex = kept.has(i) ? 0 : -1
      el.ariaHidden = kept.has(i) ? null : 'true'
    })
  }
  function zoom(factor: number) {
    view.focus(controls.target.clone(), camera.zoom * factor)
  }
  /** Turned so the way ahead is up the screen, between the host's cards (GeoToolkit's followed step). */
  function follow(target: THREE.Vector3, size: number, { top, bottom }: StepCards) {
    const way = floor.traces[0]?.points
    const [from, to] = [way?.[0], way?.at(-1)]
    const azimuth = trace.visible && from && to ? Math.atan2(from[0] - to[0], from[1] - to[1]) : 0
    const orbit = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    const tall = Math.max(120, host.clientHeight - top - bottom)
    const scale = Math.max(fit, Math.min(host.clientWidth * 0.8, tall * 0.7) / Math.max(13, size))
    const up = new THREE.Vector3(-Math.sin(azimuth), 0, -Math.cos(azimuth))
    target.y = 0
    target.addScaledVector(up, (top - bottom) / 2 / (scale * Math.cos(orbit.phi)))
    view.focus(target, scale)
    camera.position
      .copy(controls.target)
      .add(new THREE.Vector3().setFromSphericalCoords(orbit.radius, orbit.phi, azimuth))
    controls.update()
    schedule()
  }
  let cards: StepCards | undefined
  function focus(index: number, sketch: boolean, connection = '', guide?: StepCards) {
    cards = guide
    stopId = connection
    const stop = floor.connections?.find((c) => c.id === connection)
    markers.forEach((m, i) => {
      m.visible = !!stop && floor.connections?.[i]?.id === connection
    })
    selected = index
    areas.forEach(({ mesh, room, color }) =>
      mesh.material.color.set(room === selected && selected >= 0 ? tints.chosen : color),
    )
    trace.visible = sketch
    const width = host.clientWidth,
      height = host.clientHeight
    if (!width || !height) return
    view.resize(width, height, Math.min(devicePixelRatio, 2))
    const offset = plan ? new THREE.Vector3(0, 260, 0.01) : new THREE.Vector3(85, 220, 140)
    view.setPlan(plan)
    fit = view.frame(boundsGeometry, { width: width * 0.91, height: height * 0.85, offset })
    controls.minZoom = fit * 0.45
    controls.maxZoom = Math.max(180, fit * 8)
    if (stop) {
      // Keep some of the adjoining floor in view at a perimeter landing.
      const target = new THREE.Vector3(stop.at[0], 0, stop.at[1])
      strokes.computeBoundingBox()
      const bounds = strokes.boundingBox!
      const centre = bounds.getCenter(new THREE.Vector3())
      const size = bounds.getSize(new THREE.Vector3())
      for (const axis of ['x', 'z'] as const) {
        const inset = Math.min(3.5, size[axis] / 2)
        target[axis] = THREE.MathUtils.clamp(
          target[axis],
          centre[axis] - size[axis] / 2 + inset,
          centre[axis] + size[axis] / 2 - inset,
        )
      }
      if (guide) follow(target, 14, guide)
      else view.focus(target, Math.max(fit, Math.min(width, height) / 14))
    } else if (sketch) {
      const box = new THREE.Box3().setFromObject(trace)
      const size = box.getSize(new THREE.Vector3()).length()
      if (guide) follow(box.getCenter(new THREE.Vector3()), size, guide)
      else view.focus(box.getCenter(new THREE.Vector3()), Math.min(width, height) / Math.max(10, size * 1.16))
    } else if (index >= 0) {
      const [x, z] = floor.rooms[index].at
      view.focus(new THREE.Vector3(x, 0, z), Math.max(fit, Math.min(width, height) / 13))
    } else {
      // The middle of the plan's bounding box can be far from the centre
      // of the projected strokes on an asymmetric floor.
      const projected = new THREE.Box3()
      const point = new THREE.Vector3()
      const vertices = boundsGeometry.getAttribute('position')
      for (let i = 0; i < vertices.count; i++)
        projected.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(camera.matrixWorldInverse))
      const centre = projected.getCenter(point)
      centre.z = -camera.position.distanceTo(controls.target)
      view.focus(centre.applyMatrix4(camera.matrixWorld), fit)
    }
  }
  const observer = new ResizeObserver(() => focus(selected, trace.visible, stopId, cards))
  observer.observe(host)
  return {
    focus,
    zoom,
    showRoomDoors(visible: boolean) {
      if (roomDoors) {
        roomDoors.visible = visible
        schedule()
      }
    },
    dispose() {
      observer.disconnect()
      if (boundsGeometry !== strokes) boundsGeometry.dispose()
      cancelAnimationFrame(frame)
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Line) {
          obj.geometry.dispose()
          obj.material.dispose()
        }
      })
      view.dispose()
    },
  }
}
