/** The twin's solid models as deck.gl layers: towers and their wires, pipes, plant, trees and vehicles. */
import { LineLayer, SolidPolygonLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { Layer } from '@deck.gl/core'
import {
  displayScale,
  droneSolid,
  excavatorSolid,
  metresPerPixel,
  pickupSolid,
  stackSolid,
  towerSolid,
  tubePieces,
  tubeSolid,
  type SolidMesh,
  type TubePiece,
} from '@pgmaps/geo-toolkit/calculations/solid-models'
import {
  powerGeometry,
  powerRoute,
  wireElevation,
  type PowerRoute,
  type PowerSegment,
} from '@pgmaps/geo-toolkit/calculations/power-lines'
import { nearestOnLine } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { MapRef } from '@/components/ui/map'
import type { Plant, PlantKind, Point, TwinLine, TwinSite, TwinSupports } from './model'

type Color = [number, number, number, number]
type Vertex = [number, number, number]
/** A part of a line that a condition threatens, metres along it. */
export interface Stretch {
  line: string
  from: number
  to: number
  color: string
}
export interface Vehicle {
  kind: 'drone' | 'pickup' | 'excavator'
  point: Point
  bearing: number
}
export interface ModelScene {
  site: TwinSite
  stretches: Stretch[]
  tower: { line: TwinLine; index: number } | null
  gaps: boolean
  onTower: (line: string, index: number) => void
}

const cream: Color = [255, 246, 222, 255]
const pink: Color = [255, 190, 212, 255]
const chosen: Color = [140, 228, 255, 255]
const material = { ambient: 0.62, diffuse: 0.62, shininess: 18, specularColor: [40, 40, 38] as Vertex }
const rgb = (hex: string, alpha = 255): Color => {
  const value = parseInt(hex.slice(1), 16)
  return [value >> 16, (value >> 8) & 255, value & 255, alpha]
}

// Meshes are built once each and shared by every place.
const meshes = new Map<string, SolidMesh>()
const meshFor = (key: string, build: () => SolidMesh) => {
  let mesh = meshes.get(key)
  if (!mesh) meshes.set(key, (mesh = build()))
  return mesh
}

/** Ground heights for one drawing of the map. Null where the terrain has not loaded or is far outside the view. */
function groundOf(map: MapRef, zoom: number) {
  const bounds = map.getBounds()
  const [west, south, east, north] = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
  const [wide, tall] = zoom >= 13 ? [0.02, 0.012] : [0.3, 0.2]
  return ([lng, lat]: readonly [number, number]) =>
    lng < west - wide || lng > east + wide || lat < south - tall || lat > north + tall
      ? null
      : (map.queryTerrainElevation([lng, lat]) ?? null)
}
type Ground = ReturnType<typeof groundOf>

/** Every nth support, for a map too small to draw them all, with sag for the longer spans between them. */
const thinned = new WeakMap<TwinSupports, Map<number, { ids: number[]; route: PowerRoute }>>()
function thin(supports: TwinSupports, stride: number) {
  let byStride = thinned.get(supports)
  if (!byStride) thinned.set(supports, (byStride = new Map()))
  let result = byStride.get(stride)
  if (!result) {
    const { route } = supports
    const ids = route.flatMap((_, i) => (i % stride === 0 || i === route.length - 1 ? [i] : []))
    result = {
      ids,
      route:
        stride === 1
          ? route
          : powerRoute(
              ids.map((id, i) => ({
                ...route[id],
                sag: i < ids.length - 1 ? route[id].attachments.map(() => 9) : undefined,
              })),
            ),
    }
    byStride.set(stride, result)
  }
  return result
}

/** How far each power line runs from the ones drawn before it, so lines on one right-of-way do not pile up. */
const apart = new WeakMap<TwinSite, { line: TwinLine; beside: number }[]>()
function powerLines(site: TwinSite) {
  let list = apart.get(site)
  if (!list) {
    const lines = site.lines
      .filter((line) => line.supports)
      .sort((a, b) => Number(b.id === b.asset) - Number(a.id === a.asset))
    list = lines.map((line, i) => ({
      line,
      beside: Math.min(
        Infinity,
        ...lines.slice(0, i).map((other) => {
          const gaps = line.path.map((point) => nearestOnLine(point, other.path).distance).sort((a, b) => a - b)
          return gaps[Math.floor(gaps.length / 2)]
        }),
      ),
    }))
    apart.set(site, list)
  }
  return list
}

function powerLayers(scene: ModelScene, line: TwinLine, beside: number, zoom: number, ground: Ground): Layer[] {
  const supports = line.supports!
  const latitude = line.path[0][1]
  const height = Math.max(...supports.route.map((support) => support.height))
  const pixel = metresPerPixel(latitude, zoom)
  const scale = displayScale(height, 34, latitude, zoom, 20)
  const reach = Math.max(...supports.route[0].attachments.map(([x]) => Math.abs(x)))
  if (beside < reach * scale * 1.6) return []
  const total = supports.route[supports.route.length - 1].metres
  const spacing = total / (supports.route.length - 1) / pixel
  const { ids, route } = thin(supports, Math.max(1, Math.ceil(26 / spacing)))
  const heights = route.map((support) => ground(support.point))
  const tall = (height * scale) / pixel
  const bands = route[0].attachments.length
  const [level, thickness, detailed] =
    tall < 48 ? ['far', 1.5, false] : tall < 120 ? ['mid', 0.75, true] : ['near', 0.34, true]
  const stretches = scene.stretches.filter((item) => item.line === line.id)
  const threat = (from: number, to: number) => stretches.find((item) => item.from < to && item.to > from)
  const picked = scene.tower?.line === line ? scene.tower.index : -1

  // Supports of one shape share a mesh.
  const shapes = new Map<string, number[]>()
  route.forEach((support, i) => {
    if (heights[i] === null) return
    const key = JSON.stringify([support.design, support.height, support.attachments])
    const list = shapes.get(key)
    if (list) list.push(i)
    else shapes.set(key, [i])
  })
  const towers = [...shapes].map(
    ([key, list], group) =>
      new SimpleMeshLayer<number>({
        id: `towers-${line.id}-${group}`,
        data: list,
        mesh: meshFor(`${key}${level}`, () =>
          towerSolid(route[list[0]], { thickness: thickness as number, detailed: detailed as boolean }),
        ),
        sizeScale: scale,
        getPosition: (i) => [...route[i].point, heights[i]!],
        getOrientation: (i) => [0, (-route[i].axis * 180) / Math.PI, 0],
        getColor: (i) => {
          if (ids[i] === picked) return chosen
          const { metres } = supports.route[ids[i]]
          const near = threat(metres - 1, metres + 1)
          return near ? rgb(near.color) : cream
        },
        updateTriggers: { getColor: [picked, stretches] },
        material,
        pickable: true,
        onClick: ({ object }) => {
          if (object !== undefined) scene.onTower(line.id, ids[object])
        },
      }),
  )
  const wires = powerGeometry(route, heights, { scale, detailed: false, sections: zoom >= 14 ? 24 : 6 }).filter(
    // Eight wires read as one band from far away; the lowest pair and the top pair still show the shape.
    ({ part, band = 0 }) => part === 'wire' && (tall >= 48 || bands <= 4 || band < 2 || band >= bands - 2),
  )
  const colorOf = ({ index }: PowerSegment) =>
    threat(supports.route[ids[index]].metres, supports.route[ids[index + 1]].metres)?.color
  const threatened = wires.filter(colorOf)
  const wire = {
    getSourcePosition: (segment: PowerSegment) => segment.a,
    getTargetPosition: (segment: PowerSegment) => segment.b,
  }
  return [
    ...towers,
    new LineLayer<PowerSegment>({
      id: `wires-${line.id}`,
      data: wires,
      ...wire,
      getColor: (segment) => {
        const color = colorOf(segment)
        return color
          ? rgb(color)
          : segment.index === ids.indexOf(picked)
            ? chosen
            : [255, 246, 222, tall < 48 ? 150 : 225]
      },
      getWidth: (segment) => (colorOf(segment) ? 2.4 : zoom >= 14 ? 1.5 : 1.1),
      updateTriggers: { getColor: [picked, stretches], getWidth: stretches },
      pickable: true,
      onClick: ({ object }) => {
        if (object) scene.onTower(line.id, ids[object.index])
      },
    }),
    new LineLayer<PowerSegment>({
      id: `wires-glow-${line.id}`,
      data: threatened,
      ...wire,
      getColor: (segment) => rgb(colorOf(segment)!, 60),
      getWidth: 9,
      updateTriggers: { getColor: stretches },
    }),
  ]
}

function pipeLayers(scene: ModelScene, line: TwinLine, zoom: number, ground: Ground): Layer[] {
  const pixel = metresPerPixel(line.path[0][1], zoom)
  const radius = Math.max(0.45, pixel * 1.9)
  const lift = radius * 3.2
  const pieces = tubePieces(line.path, ground, {
    step: Math.min(250, Math.max(30, pixel * 22)),
    lift,
    overlap: radius * 0.5,
  })
  const stretches = scene.stretches.filter((item) => item.line === line.id)
  const colorOf = ({ along }: TubePiece) => stretches.find((item) => item.from <= along && item.to >= along)?.color
  const every = Math.max(1, Math.round((pixel * 70) / (pieces[0]?.length ?? 1)))
  return [
    new LineLayer<TubePiece>({
      id: `pipe-pins-${line.id}`,
      data: pieces.filter((_, i) => i % every === 0),
      getSourcePosition: ({ position }) => position,
      getTargetPosition: ({ position: [lng, lat, z] }) => [lng, lat, z - lift],
      getColor: [255, 220, 232, 120],
      getWidth: 1,
    }),
    new SimpleMeshLayer<TubePiece>({
      id: `pipe-${line.id}`,
      data: pieces,
      mesh: meshFor('tube', () => tubeSolid(12)),
      getPosition: ({ position }) => position,
      getOrientation: ({ orientation }) => orientation,
      getScale: ({ length }) => [length, radius, radius],
      getColor: (piece) => {
        const color = colorOf(piece)
        return color ? rgb(color) : pink
      },
      updateTriggers: { getColor: stretches, getScale: radius },
      material,
    }),
  ]
}

const plantColors: Record<PlantKind, Color> = {
  building: [226, 224, 216, 255],
  industrial: [198, 204, 206, 255],
  tank: [240, 241, 240, 255],
  stack: [255, 255, 255, 255],
  yard: [150, 148, 140, 255],
}
function plantLayers(plant: Plant, zoom: number, ground: Ground): Layer[] {
  // Footprints stay life size, so heights are stretched less than a tower's.
  const stretch = displayScale(13, 9, plant.shapes[0].ring[0][1], zoom, 3)
  const standing = plant.shapes.flatMap((shape) => {
    const heights = shape.ring.map(ground)
    if (heights.some((height) => height === null)) return []
    const [low, high] = [Math.min(...(heights as number[])), Math.max(...(heights as number[]))]
    return [{ ...shape, low, tall: shape.height * stretch + high - low }]
  })
  const stacks = standing.filter(({ kind }) => kind === 'stack')
  const solid = standing.filter(({ kind }) => kind !== 'stack')
  type Shape = (typeof standing)[number]
  const middle = ({ ring, low }: Shape): Vertex => {
    const open = ring.slice(0, -1)
    return [
      open.reduce((sum, [lng]) => sum + lng, 0) / open.length,
      open.reduce((sum, [, lat]) => sum + lat, 0) / open.length,
      low,
    ]
  }
  return [
    new SolidPolygonLayer<Shape>({
      id: 'plant',
      data: solid,
      extruded: true,
      getPolygon: ({ ring, low }) => ring.map(([lng, lat]): Vertex => [lng, lat, low]),
      getElevation: ({ tall }) => tall,
      getFillColor: ({ kind }) => plantColors[kind],
      material: { ...material, ambient: 0.5 },
      updateTriggers: { getElevation: stretch },
    }),
    new SimpleMeshLayer<Shape>({
      id: 'stacks',
      data: stacks,
      mesh: meshFor('stack', stackSolid),
      getPosition: middle,
      getScale: ({ tall }) => [3.2 * stretch, 3.2 * stretch, tall],
      getColor: plantColors.stack,
      material,
      updateTriggers: { getScale: stretch },
    }),
  ]
}

/** Measured gaps under the wires of one span, moved from the scan's ground to the map's. */
function gapLayer(supports: TwinSupports, index: number, ground: Ground): Layer[] {
  const profile = supports.profile?.(index)
  const [a, b] = [supports.route[index], supports.route[index + 1]]
  const ends = [a, b].map((support) => support && ground(support.point))
  const scanned = [supports.scanGround?.(index), supports.scanGround?.(index + 1)]
  if (!profile?.trees.length || ends.some((z) => z == null) || scanned.some((z) => z == null)) return []
  const [cos, sin] = [Math.cos(a.axis), Math.sin(a.axis)]
  const latitude = Math.cos((a.point[1] * Math.PI) / 180)
  return [
    new LineLayer<(typeof profile.trees)[number]>({
      id: 'gaps',
      data: profile.trees,
      getSourcePosition: ({ t, band }) => at(t, band, 0),
      getTargetPosition: ({ t, band, gap }) => at(t, band, gap),
      getColor: ({ gap }) => (gap < 6 ? [255, 90, 77, 255] : gap < 10 ? [245, 184, 61, 255] : [150, 214, 150, 255]),
      getWidth: 2,
    }),
  ]
  function at(t: number, band: number, drop: number): Vertex {
    const wire = profile!.wires[band]
    const shift = ends[0]! - scanned[0]! + (ends[1]! - scanned[1]! - ends[0]! + scanned[0]!) * t
    const [x] = a.attachments[band]
    return [
      a.point[0] + (b.point[0] - a.point[0]) * t + (cos * x) / (111_195 * latitude),
      a.point[1] + (b.point[1] - a.point[1]) * t - (sin * x) / 111_195,
      wireElevation(wire.start, wire.end, wire.sag, t) + shift - drop,
    ]
  }
}

export function staticLayers(map: MapRef, scene: ModelScene, zoom: number): Layer[] {
  const ground = groundOf(map, zoom)
  const layers = [
    ...(scene.site.plant ? plantLayers(scene.site.plant, zoom, ground) : []),
    ...scene.site.lines.filter((line) => line.kind === 'pipe').flatMap((line) => pipeLayers(scene, line, zoom, ground)),
    ...powerLines(scene.site).flatMap(({ line, beside }) => powerLayers(scene, line, beside, zoom, ground)),
    ...(scene.tower && scene.gaps && zoom >= 13.5
      ? gapLayer(scene.tower.line.supports!, scene.tower.index, ground)
      : []),
  ]
  return layers.filter((layer) => (layer.props.data as unknown[]).length)
}

const vehicles = {
  drone: { mesh: droneSolid, size: 1, pixels: 30 },
  pickup: { mesh: pickupSolid, size: 5.4, pixels: 24 },
  excavator: { mesh: excavatorSolid, size: 8, pixels: 34 },
}
export function vehicleLayers(map: MapRef, list: readonly Vehicle[], zoom: number): Layer[] {
  const ground = groundOf(map, zoom)
  const placed = list.flatMap((item) => {
    const base = ground(item.point)
    if (base === null) return []
    const { size, pixels } = vehicles[item.kind]
    const scale = displayScale(size, pixels, item.point[1], zoom)
    // A drone surveys about 80 m up; drawn large it needs the room to clear the ground.
    return [{ ...item, base, scale, up: item.kind === 'drone' ? Math.max(80, size * scale * 1.3) : 0 }]
  })
  const drones = placed.filter(({ kind }) => kind === 'drone')
  return [
    new LineLayer<(typeof placed)[number]>({
      id: 'drone-drops',
      data: drones,
      getSourcePosition: ({ point, base }) => [...point, base],
      getTargetPosition: ({ point, base, up }) => [...point, base + up],
      getColor: [255, 255, 255, 150],
      getWidth: 1.2,
      transitions: { getSourcePosition: 1000, getTargetPosition: 1000 },
    }),
    ...(Object.keys(vehicles) as Vehicle['kind'][]).flatMap((kind) => {
      const data = placed.filter((item) => item.kind === kind)
      return data.length
        ? [
            new SimpleMeshLayer<(typeof placed)[number]>({
              id: `vehicle-${kind}`,
              data,
              mesh: meshFor(kind, vehicles[kind].mesh),
              getPosition: ({ point, base, up }) => [...point, base + up],
              getOrientation: ({ bearing }) => [0, -bearing, 0],
              getScale: ({ scale }) => [scale, scale, scale],
              getColor: [255, 255, 255, 255],
              material,
              transitions: { getPosition: 1000 },
              updateTriggers: { getScale: zoom },
            }),
          ]
        : []
    }),
  ]
}
