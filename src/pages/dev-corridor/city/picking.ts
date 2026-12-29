import { Matrix4, Raycaster, Vector2, Vector3, Vector4, type Mesh, type PerspectiveCamera } from 'three'
import { pointInRings } from '@/lib/geo/pointInRing'
import { builtBy, clamp, type Selection, type View } from './cityModel'
import type { CityData, XY } from './sceneData'
import { meshHeight, type Ground } from './terrain'
import { meshIndex } from './meshIndex'
import { horizonEnd, type ribbonPicking } from './ribbonPicking'
import { placeLayer } from './placeLayers'
import type { PermitSite } from './state/permitSites'

const dist = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])
const buildingIndex = (mesh: Mesh) => ({
  intersect: meshIndex(mesh.geometry, false),
  ids: mesh.geometry.getAttribute('info'),
})

function lineDistance(p: XY, a: XY, b: XY) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Coarse index of the static scene. Narrow phase uses the projected segment, not its bounding box. */
function grid<T>(entries: T[], bounds: (row: T) => XY[]) {
  const bins = new Map<string, number[]>()
  const bin = (x: number) => Math.floor(x / 100)
  entries.forEach((row, i) => {
    const path = bounds(row)
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (const [x, y] of path) {
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
    for (let x = bin(x0 - 40); x <= bin(x1 + 40); x++)
      for (let y = bin(y0 - 40); y <= bin(y1 + 40); y++) {
        const key = x + ',' + y
        const group = bins.get(key) ?? []
        group.push(i)
        bins.set(key, group)
      }
  })
  return ([x, y]: XY) => bins.get(bin(x) + ',' + bin(y)) ?? []
}

export function cityPicking(
  data: CityData,
  ground: Ground,
  camera: PerspectiveCamera,
  buildings: Mesh,
  terrain: Mesh,
  pickRibbon: ReturnType<typeof ribbonPicking>,
  distance: () => number,
) {
  const ray = new Raycaster()
  const hitGround = meshIndex(terrain.geometry, true)
  const current = buildingIndex(buildings)
  let archived: ReturnType<typeof buildingIndex> | null = null
  const nearRoads = grid(data.roads, (r) => r.path)
  const nearBikes = grid(data.bikeways ?? [], (r) => r.path)
  const nearTrees = grid(data.trees, (r) => [r.at])
  const nearPlaces = grid(data.places, (r) => [r.at])
  const nearParks = grid(data.parks, (r) => r.rings[0])
  const nearZones = grid(data.zones, (r) => r.rings[0])
  const nearFlood = grid(data.flood, (r) => r.rings[0])
  let width = 1,
    height = 1

  function project(p: XY, offset = 0): XY {
    const v = new Vector3(p[0], ground.surface(p) + offset, p[1]).project(camera)
    return [width * (1 + v.x) * 0.5, height * (1 - v.y) * 0.5]
  }
  function locate(p: XY): XY | null {
    ray.setFromCamera(new Vector2((2 * p[0]) / width - 1, 1 - (2 * p[1]) / height), camera)
    const hit = hitGround(ray.ray)?.point
    return hit ? [hit.x, hit.z] : null
  }
  const closest = (p: XY, offset: number) => {
    const y = ground.surface(p) + offset
    const { direction: d } = ray.ray
    return [p[0] + (offset * d.x) / d.y, p[1] + (offset * d.z) / d.y].map((v, k) =>
      Number.isFinite(v) && Number.isFinite(y) ? v : p[k],
    ) as XY
  }

  const projection = new Matrix4()
  const base = new Vector4(),
    tip = new Vector4(),
    next = new Vector4()
  const pixel = (v: Vector4): XY => [width * (1 + v.x / v.w) * 0.5, height * (1 - v.y / v.w) * 0.5]
  function hit(p: XY, at: XY | null, view: View, lens: XY, touch: boolean, sites: PermitSite[]): Selection | null {
    const { mode, shown } = view
    const zoom = distance()
    const far = Math.min(camera.far, horizonEnd(zoom))
    const { near } = camera
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    // Clip before the perspective divide. A segment crossing the eye plane
    // must not create a mirrored hit on the other side of the street.
    const segmentDistance = (end: number) => {
      if (Math.max(base.w, tip.w) < near || Math.min(base.w, tip.w) > end) return Infinity
      if (base.w < near || base.w > end) base.lerp(tip, (clamp(base.w, near, end) - base.w) / (tip.w - base.w))
      if (tip.w < near || tip.w > end) tip.lerp(base, (clamp(tip.w, near, end) - tip.w) / (base.w - tip.w))
      return lineDistance(p, pixel(base), pixel(tip))
    }
    const onLine = (path: XY[]) => {
      let nearest = Infinity
      base.set(path[0][0], ground.surface(path[0]), path[0][1], 1).applyMatrix4(projection)
      for (let j = 1; j < path.length; j++) {
        const q = path[j]
        next.set(q[0], ground.surface(q), q[1], 1).applyMatrix4(projection)
        tip.copy(next)
        nearest = Math.min(nearest, segmentDistance(far))
        base.copy(next)
      }
      return nearest
    }
    const limit = touch ? 12 : 5
    const permits = view.completed === null ? shown.permits : shown.completions
    if (permits && sites.length) {
      let best = limit,
        index = -1
      for (const site of sites) {
        if ((site.kind === 'completed' ? site.through : null) !== view.completed) continue
        const q = data.addresses[site.index].at
        const y = ground.surface(q)
        base.set(q[0], y, q[1], 1).applyMatrix4(projection)
        tip.set(q[0], y + site.height, q[1], 1).applyMatrix4(projection)
        // Permit stems are overlays with no distance fade.
        const d = segmentDistance(camera.far)
        if (d < best) {
          best = d
          index = site.index
        }
      }
      if (index >= 0) return { kind: 'addresses', index }
    }
    // A tier below the sheet can project past its near edge. Test its
    // screen-space ribbon even when the ray missed the terrain.
    if (mode !== 'surface') {
      const index = pickRibbon(camera, width, height, zoom, p, view, lens, limit)
      if (index !== -1) return { kind: 'main', index }
    }
    if (!at) return null
    // Terrain is opaque even where the horizon blends its ink into the sky.
    // Compare camera-space depths at the actual ray hit, not the label anchor.
    const groundDepth = base.set(at[0], meshHeight(ground.grid, ...at), at[1], 1).applyMatrix4(projection).w
    const visible = (depth: number) => depth >= near && depth < far
    const aboveGround = (depth: number) => depth <= groundDepth + 0.01
    const surfaceVisible = visible(groundDepth)
    const pointLayer = (kind: 'trees' | 'places', y: number) => {
      const nearby = kind === 'places' ? nearPlaces : nearTrees
      let best = limit,
        index = -1
      for (const n of nearby(closest(at, y))) {
        if (kind === 'places' && !shown[placeLayer(data.places[n])]) continue
        const q = data[kind][n].at
        base.set(q[0], ground.surface(q) + y, q[1], 1).applyMatrix4(projection)
        if (!visible(base.w) || (kind === 'trees' && !aboveGround(base.w))) continue
        const d = dist(pixel(base), p)
        if (d < best) {
          best = d
          index = n
        }
      }
      return index
    }
    const place = pointLayer('places', 10)
    if (place !== -1) return { kind: 'places', index: place }
    if (surfaceVisible && shown.bikeways && data.bikeways) {
      let best = limit,
        index = -1
      for (const i of nearBikes(at)) {
        const d = onLine(data.bikeways[i].path)
        if (d < best) {
          best = d
          index = i
        }
      }
      if (index !== -1) return { kind: 'bikeways', index }
    }
    if (shown.buildings) {
      const earlier = view.split !== null && p[0] < (width * view.split) / 100 ? archived : null
      const { intersect, ids } = earlier ?? current
      const result = intersect(
        ray.ray,
        earlier ? undefined : (vertex) => builtBy(data.buildings[ids.getX(vertex)], view.through),
      )
      if (result) {
        const { x, y, z } = result.point
        const depth = base.set(x, y, z, 1).applyMatrix4(projection).w
        if (visible(depth) && aboveGround(depth))
          return { kind: earlier ? 'archive' : 'buildings', index: ids.getX(result.vertex) }
      }
    }
    if (shown.trees) {
      const index = pointLayer('trees', 5)
      if (index !== -1) return { kind: 'trees', index }
    }
    if (!surfaceVisible) return null
    if (shown.roads) {
      let best = limit,
        index = -1
      for (const i of nearRoads(at)) {
        const d = onLine(data.roads[i].path)
        if (d < best) {
          best = d
          index = i
        }
      }
      if (index !== -1) return { kind: 'roads', index }
    }
    for (const kind of ['flood', 'parks', 'zones'] as const) {
      if (!shown[kind]) continue
      for (const i of (kind === 'flood' ? nearFlood : kind === 'parks' ? nearParks : nearZones)(at)) {
        if (pointInRings(...at, data[kind][i].rings)) return { kind, index: i }
      }
    }
    return null
  }
  return {
    project,
    locate,
    hit,
    archive(model: Mesh | null) {
      archived = model ? buildingIndex(model) : null
    },
    resize(w: number, h: number) {
      width = w
      height = h
    },
  }
}
