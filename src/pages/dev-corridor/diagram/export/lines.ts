import { intersection } from 'polygon-clipping'
import type { Outline, XY } from '../../city/sceneData'
import { resolved } from '../materials'
import { isVehicle } from '../items'
import { clipPath, siteExtent } from '../clip'
import { boundary } from '../site'
import { contourPaths } from '../contours'
import { roadStyle } from '../render/plan'
import { arcPoint, polar, type Point3 } from '../render/sky'
import type { DiagramScene } from '../render/scene'
import { buildingInk, treePopulation } from '../render/siteMesh'
import { degrees } from '../sun'
import type { Options, ModelLayer } from './options'

export type Line = { layer: ModelLayer; name: string; colour: string; path: Point3[] }
export type Area = { name: string; colour: string; rings: Outline }
export function linework(scene: DiagramScene, layers: Options['layers'], cad: boolean) {
  const { data, p } = scene.frame!,
    { radius: r, style: s } = p,
    { ink, show } = s
  const add = (layer: ModelLayer, name: string, colour: string, path: Point3[]) => {
    if (layers[layer] && path.length >= 2) lines.push({ layer, name, colour, path })
  }
  const site = boundary(r, s.footprint)
  const extent = siteExtent(r, s.footprint)
  const lines: Line[] = [],
    areas: Area[] = []
  const base = scene.surface!.sample
  function onSite(layer: ModelLayer, name: string, colour: string, path: XY[]) {
    for (const part of clipPath(path, extent))
      add(
        layer,
        name,
        colour,
        part.map(([x, z]) => [x, base([x, z]) + 0.1, z]),
      )
  }
  if (layers.ground && cad) {
    add(
      'ground',
      'Boundary',
      ink.edge,
      site.map((at) => scene.ground(at)),
    )
    if (show.contours)
      for (const level of contourPaths(data, r, s).levels)
        for (const path of level.lines) onSite('ground', 'Contours', ink.contour, path)
  }
  if (layers.plan) {
    function land(name: string, colour: string, polys: Outline[]) {
      for (const poly of polys)
        for (const rings of intersection(poly, [site])) {
          areas.push({ name, colour, rings })
          if (cad)
            for (const ring of rings)
              add(
                'plan',
                name,
                colour,
                ring.map((at) => scene.ground(at)),
              )
        }
    }
    if (show.parks) land('Parks', ink.park, data.parks)
    if (show.water) land('Water', ink.water, data.water)
    if (show.flood) land('Floodplain', ink.civic, data.flood)
    if (show.zones) for (const area of data.zones) for (const ring of area) onSite('plan', 'Zoning', ink.edge, ring)
    if (show.roads)
      for (const road of data.roads) {
        const mark = roadStyle(s, road.kind)
        if (mark.visible) onSite('plan', 'Roads-' + road.kind, mark.colour, road.path)
      }
    if (show.mains) for (const main of data.mains) onSite('plan', 'Mains-' + main.kind, ink.edge, main.path)
  }
  if (cad && layers.buildings && show.buildings)
    for (const b of data.buildings) {
      if (p.changes[b.id]?.hidden) continue
      const h = base(b.at) + (p.changes[b.id]?.height ?? b.height ?? 0.25) * s.height
      for (const ring of b.rings) {
        const loop = [...ring, ring[0]]
        add(
          'buildings',
          'Roof',
          buildingInk(p, b),
          loop.map(([x, z]) => [x, h, z]),
        )
        add(
          'buildings',
          'Footprint',
          ink.edge,
          loop.map((v) => scene.ground(v)),
        )
      }
    }
  if (cad && layers.trees && show.trees)
    for (const tree of treePopulation(data, p)) {
      const [x, z] = tree.at,
        h = (tree.height ?? 7) * s.treeHeight
      add(
        'trees',
        'Trees',
        ink.tree,
        Array.from({ length: 13 }, (_, i) => {
          const [dx, , dz] = polar(Math.min(h * 0.36, 6), i * 30)
          return [x + dx, base(tree.at) + h * 0.6, z + dz]
        }),
      )
    }
  if (layers.sky) {
    if (show.sun)
      for (const arc of scene.arcs)
        for (const segment of arc.segments)
          add(
            'sky',
            arc.primary ? 'Sun' : 'Sun-' + arc.label,
            arc.colour,
            segment.map((t) => arcPoint(p, t)),
          )
    if (show.compass) {
      add(
        'sky',
        'Compass',
        ink.compass,
        Array.from({ length: 181 }, (_, i) => polar(1.04 * r, i * 2, s.elevation)),
      )
      for (let i = 0; i < 360; i += 15)
        add('sky', 'Compass', ink.compass, [polar(1.04 * r, i, s.elevation), polar(1.073 * r, i, s.elevation)])
    }
    if (show.rings)
      for (let i = 1; i <= s.rings; i++)
        add(
          'sky',
          'Distance',
          ink.ring,
          Array.from({ length: 161 }, (_, j) => polar((r * i) / s.rings, (360 * j) / 160, s.elevation)),
        )
  }
  if (layers.symbols && show.wind)
    for (const [i, wind] of [p.wind.primary, p.wind.secondary].entries()) {
      if (!wind.enabled || !wind.speed) continue
      const v = wind.bearing * degrees,
        y = s.elevation + r * 0.12
      const loc = (d: number, t: number): Point3 => [
        r * (d * Math.sin(v) + t * Math.cos(v)),
        y,
        r * (-d * Math.cos(v) + t * Math.sin(v)),
      ]
      const end = 1.14 - Math.min(0.85, 0.32 + wind.speed * 0.061) * s.windScale * s.scale
      for (const b of [-0.07, 0, 0.07]) {
        const colour = i ? ink.breeze : ink.wind
        add('symbols', 'Wind', colour, [loc(1.14, b), loc(end, b)])
        add('symbols', 'Wind', colour, [loc(end + 0.055, b - 0.02), loc(end, b), loc(end + 0.055, b + 0.02)])
      }
    }
  for (const raw of p.items) {
    const i = resolved(p, raw)
    if (!scene.items.has(i.id) || isVehicle(i.kind)) continue
    const c = Math.cos(i.angle * degrees),
      t = Math.sin(i.angle * degrees)
    const at = ([x, z]: XY): Point3 => [i.x + x * c - z * t, base([i.x, i.z]) + i.y, i.z + x * t + z * c]
    if (i.points) {
      const path = i.kind === 'area' ? [...i.points, i.points[0]] : i.points
      const xs = path.map((v) => v[0]),
        zs = path.map((v) => v[1])
      const w = Math.max(...xs) - Math.min(...xs) || 1,
        d = Math.max(...zs) - Math.min(...zs) || 1
      add(
        'symbols',
        i.kind,
        i.colour,
        path.map(([x, z]) => at([(x * i.w) / w, (z * i.d) / d])),
      )
    } else if (cad && i.kind !== 'text') {
      const layer: ModelLayer = scene.items.get(i.id)!.userData.layer
      add(
        layer,
        i.kind,
        i.colour,
        (
          [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
            [-1, -1],
          ] as XY[]
        ).map(([x, z]) => at([(x * i.w) / 2, (z * i.d) / 2])),
      )
    }
  }
  return { lines, areas }
}

/** An ASCII drawing of 3D polylines in local east, north and elevation, with units set to metres. */
export function dxf(lines: Line[]) {
  if (!lines.length) throw Error('No visible linework in these layers. Choose another layer.')
  const records: (string | number)[] = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1015',
    9,
    '$INSUNITS',
    70,
    6,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
  ]
  const number = (n: number) => Number(n.toFixed(4))
  for (const { name, path } of lines) {
    const layer = name.replace(/[^a-z0-9_-]/gi, '_')
    records.push(0, 'POLYLINE', 8, layer, 66, 1, 70, 8, 10, 0, 20, 0, 30, 0)
    for (const [x, y, z] of path)
      records.push(0, 'VERTEX', 8, layer, 70, 32, 10, number(x), 20, number(-z), 30, number(y))
    records.push(0, 'SEQEND', 8, layer)
  }
  records.push(0, 'ENDSEC', 0, 'EOF', '')
  return records.join('\r\n')
}
