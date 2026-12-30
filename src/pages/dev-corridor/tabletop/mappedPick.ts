import { Raycaster, Vector2, type Object3D, type OrthographicCamera } from 'three'
import { alongSegment } from '@pgmaps/geo-toolkit/editing/segment'
import type { Ground, NodeXY } from './catalogue'
import { insideBuilding, nearby, type LayerKey, type SiteMap, type Way } from './landmarks'
import { groundSection, nearestPiece, sampleAt } from './measures'
import { nodePoint } from './model'

export interface TouchView {
  camera: OrthographicCamera
  surface: Object3D
  vertical: number
  width: number
  height: number
}

interface Pick {
  way: Way
  part: number
}
interface Candidate extends Pick {
  pixels: number
  at: NodeXY
}

const radius = 14 // CSS pixels, independent of device pixel ratio
const maxCells = 8 // Limit reach at low zoom and grazing camera angles.

/** Match the actual draped line in screen space without moving the terrain probe.
 * Orthographic projection is linear within each supported triangle of a section. */
export function mappedPick(
  grid: Ground,
  tap: NodeXY,
  map: SiteMap,
  active: LayerKey[],
  view?: TouchView,
): Pick | undefined {
  if (!active.length) return
  if (!view) {
    const way = nearby(tap, map, active)
    return way && { way, part: nearestPiece(tap, way) }
  }
  const z = sampleAt(grid, tap)
  if (z === null || sampleAt(grid, [Math.round(tap[0]), Math.round(tap[1])]) === null) return
  const { camera, vertical, width, height, surface } = view
  function project([x, y]: NodeXY, heightM: number): NodeXY {
    const p = nodePoint(grid, x, y, heightM, vertical).project(camera)
    return [(p.x * width) / 2, (p.y * height) / 2]
  }
  const screen = project(tap, z)
  const candidates: Candidate[] = []
  for (const way of map.features) {
    if (!active.includes(way.layer)) continue
    if (insideBuilding(tap, way)) return { way, part: 0 }
    for (const [part, path] of way.paths.entries()) {
      if (!path.some((p, i) => i > 0 && alongSegment(tap, path[i - 1], p).away <= maxCells)) continue
      const profile = groundSection(grid, path)
      if (!profile) continue
      let best: Candidate | undefined
      for (let i = 1; i < profile.points.length; i++) {
        const a = profile.points[i - 1],
          b = profile.points[i]
        if (a.y === null || b.y === null) continue
        const { t, away } = alongSegment(screen, project(a.at, a.y), project(b.at, b.y))
        if (away > radius || (best && away >= best.pixels)) continue
        const at: NodeXY = [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t]
        if (Math.hypot(at[0] - tap[0], at[1] - tap[1]) <= maxCells) best = { way, part, pixels: away, at }
      }
      if (best) candidates.push(best)
    }
  }
  // A nearer ridge can conceal a line. Bound the extra mesh raycasts per touch.
  const ray = new Raycaster()
  for (const { at, way, part } of candidates.sort((a, b) => a.pixels - b.pixels).slice(0, 2)) {
    const elevation = sampleAt(grid, at)
    if (elevation === null) continue
    // Don't reach a supported line through a missing triangle.
    if (Math.hypot(at[0] - tap[0], at[1] - tap[1]) > 1e-7 && groundSection(grid, [tap, at])?.rise == null) continue
    const point = nodePoint(grid, at[0], at[1], elevation, vertical)
    const ndc = point.clone().project(camera)
    if (Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue
    ray.setFromCamera(new Vector2(ndc.x, ndc.y), camera)
    const hit = ray.intersectObject(surface, false)[0]
    if (hit && hit.point.distanceTo(point) < 0.00001) return { way, part }
  }
}
