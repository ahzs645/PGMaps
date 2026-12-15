import { geoDistance, geoEquirectangular, geoInterpolate, geoOrthographic, geoPath, geoGraticule10 } from 'd3-geo'
import { feature } from 'topojson-client'
import type { Topology } from 'topojson-specification'
import type { ProjectGlobeMap } from '@/lib/mapApps/projectMaps'
type Point = [number, number]
type Airport = ProjectGlobeMap['airports'][number]
const coords = (a: Airport): Point => [a.location[1], a.location[0]]
let land: ReturnType<typeof feature> | undefined
function coastline() {
  if (!land) {
    const world = require('world-atlas/land-110m.json') as Topology
    land = feature(world, world.objects.land)
  }
  return land
}
export function globeGeometry(center: Point, flat: boolean, zoom: number) {
  const scale = (flat ? 350 / Math.PI : 291) * zoom
  const projection = (flat ? geoEquirectangular() : geoOrthographic())
    .rotate([-center[0], flat ? 0 : -center[1]])
    .translate([400, 400])
    .scale(scale)
    .precision(0.7)
  const path = geoPath(projection)
  const position = (lonlat: Point, lift = 0) => {
    const p = projection(lonlat)!
    const radius = 1 + lift
    // Reject points behind the globe unless the elevated arc clears its limb.
    const depth = flat ? 1 : Math.cos(geoDistance(center, lonlat))
    if (depth < 0 && radius * radius * (1 - depth * depth) < 1) return
    return { x: 400 + (p[0] - 400) * (flat ? 1 : radius), y: 400 + (p[1] - 400) * radius }
  }
  return {
    land: path(coastline()) ?? '',
    ocean: path({ type: 'Sphere' }) ?? '',
    grid: path(geoGraticule10()) ?? '',
    airport: (a: Airport, elevation: number) => position(coords(a), elevation),
    arc: (from: Airport, to: Airport, height: number) => {
      const interpolate = geoInterpolate(coords(from), coords(to))
      const peak = height * Math.min(1, geoDistance(coords(from), coords(to)))
      return Array.from({ length: 81 }, (_, i) => position(interpolate(i / 80), peak * Math.sin((Math.PI * i) / 80)))
    },
  }
}
export type ArcPoints = ReturnType<ReturnType<typeof globeGeometry>['arc']>
export function arcPath(points: ArcPoints, start = 0, end = 1) {
  let path = '',
    prev: number | undefined
  for (let i = Math.floor(start * (points.length - 1)); i <= Math.ceil(end * (points.length - 1)); i++) {
    const p = points[i]
    if (!p) {
      prev = undefined
      continue
    }
    path += (prev === undefined || Math.abs(prev - p.x) > 360 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)
    prev = p.x
  }
  return path
}
