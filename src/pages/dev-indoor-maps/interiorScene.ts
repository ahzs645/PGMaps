import * as THREE from 'three'
import { createLocalScene } from '@pgmaps/geo-toolkit/local-scene'
import type { DrawingFloor } from './interiorDrawing'

function fill(name: string) {
  if (/stair/i.test(name)) return 0xe3d5ee
  if (/wash|shower|w,c|gender/i.test(name)) return 0xc5daff
  if (/lobby|foyer|corridor|vestibule/i.test(name)) return 0xffe2a9
  if (/office|storage|mech/i.test(name)) return 0xdce6ed
  return 0xb6e2d7
}

/** A shared renderer for the visitor plans and local drawing reviews. */
export function interiorScene(host: HTMLElement, floor: DrawingFloor, plan: boolean, labels: HTMLElement[]) {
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
  scene.background = new THREE.Color(0xf6f8fa)
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb2c7ce, 1.95))
  const sun = new THREE.DirectionalLight(0xffffff, 1.85)
  sun.position.set(-30, 50, 20)
  scene.add(sun)
  const geometry = (positions: number[]) => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    return geo
  }
  function faces(points: number[], color: number, lit = false) {
    const geo = geometry(points)
    const options = { color, side: THREE.DoubleSide }
    if (lit) geo.computeVertexNormals()
    const mesh = new THREE.Mesh(
      geo,
      lit ? new THREE.MeshLambertMaterial(options) : new THREE.MeshBasicMaterial(options),
    )
    scene.add(mesh)
    return mesh
  }
  const areas = floor.regions.map((r) => {
    const color = r.assumed ? 0xf6cb82 : r.shared ? 0xf4e4c8 : fill(floor.rooms[r.room]?.name ?? '')
    return { room: r.shared ? -1 : r.room, mesh: faces(r.positions, color), color }
  })
  faces(floor.stairs, 0xd6c4e9)
  const walls = faces(floor.walls, plan ? 0x6a8596 : 0x9bb1bf, !plan)
  walls.scale.y = plan ? 0.003 : 1
  if (!plan) faces(floor.doors, 0x31949a, true)
  const strokes = geometry(floor.strokes)
  scene.add(new THREE.LineSegments(strokes, new THREE.LineBasicMaterial({ color: 0x355267 })))
  scene.add(new THREE.LineSegments(geometry(floor.treads), new THREE.LineBasicMaterial({ color: 0x8953a5 })))
  const markers = (floor.connections ?? []).map((c) => {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(0.34, 20, 12),
      new THREE.MeshBasicMaterial({
        color: c.kind === 'stairs' ? 0x7637ba : 0x145ac2,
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
  for (const t of floor.traces) {
    const pts = t.points.map(([x, z]) => new THREE.Vector3(x, 0.16, z))
    const path = new THREE.CurvePath<THREE.Vector3>()
    pts.slice(1).forEach((p, i) => path.add(new THREE.LineCurve3(pts[i], p)))
    const paint = new THREE.MeshBasicMaterial({ color: 0x1b61dc, transparent: true, depthTest: false })
    trace.add(new THREE.Mesh(new THREE.TubeGeometry(path, 128, 0.16, 8), paint))
    for (const p of [pts[0], pts[pts.length - 1]]) {
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.24), paint)
      dot.position.copy(p)
      trace.add(dot)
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
  function zoom(factor: number) {
    view.focus(controls.target.clone(), camera.zoom * factor)
  }
  function focus(index: number, sketch: boolean, connection = '') {
    stopId = connection
    const stop = floor.connections?.find((c) => c.id === connection)
    markers.forEach((m, i) => {
      m.visible = !!stop && floor.connections?.[i]?.id === connection
    })
    selected = index
    areas.forEach(({ mesh, room, color }) =>
      mesh.material.color.set(room === selected && selected >= 0 ? 0x64cfc1 : color),
    )
    trace.visible = sketch
    const width = host.clientWidth,
      height = host.clientHeight
    if (!width || !height) return
    view.resize(width, height, Math.min(devicePixelRatio, 2))
    const offset = plan ? new THREE.Vector3(0, 260, 0.01) : new THREE.Vector3(85, 220, 140)
    view.setPlan(plan)
    fit = view.frame(strokes, { width: width * 0.91, height: height * 0.85, offset })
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
      view.focus(target, Math.max(fit, Math.min(width, height) / 14))
    } else if (sketch) {
      const box = new THREE.Box3().setFromObject(trace)
      const size = box.getSize(new THREE.Vector3()).length()
      view.focus(box.getCenter(new THREE.Vector3()), Math.min(width, height) / Math.max(10, size * 1.16))
    } else if (index >= 0) {
      const [x, z] = floor.rooms[index].at
      view.focus(new THREE.Vector3(x, 0, z), Math.max(fit, Math.min(width, height) / 13))
    } else {
      // The middle of the plan's bounding box can be far from the centre
      // of the projected strokes on an asymmetric floor.
      const projected = new THREE.Box3()
      const point = new THREE.Vector3()
      const vertices = strokes.getAttribute('position')
      for (let i = 0; i < vertices.count; i++)
        projected.expandByPoint(point.fromBufferAttribute(vertices, i).applyMatrix4(camera.matrixWorldInverse))
      const centre = projected.getCenter(point)
      centre.z = -camera.position.distanceTo(controls.target)
      view.focus(centre.applyMatrix4(camera.matrixWorld), fit)
    }
  }
  const observer = new ResizeObserver(() => focus(selected, trace.visible, stopId))
  observer.observe(host)
  return {
    focus,
    zoom,
    dispose() {
      observer.disconnect()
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
