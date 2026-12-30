/** The twin's solid models as deck.gl layers: lines and pipes, plant, measured gaps and vehicles. */
import { LineLayer, SolidPolygonLayer } from '@deck.gl/layers'
import { SimpleMeshLayer } from '@deck.gl/mesh-layers'
import type { Layer } from '@deck.gl/core'
import { displayScale, stackSolid } from '@pgmaps/geo-toolkit/calculations/solid-models'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'
import type { MapRef } from '@/components/ui/map'
import { pointOnBearing } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { Plant, PlantKind, Point, TwinSupports } from './model'
import { groundOf, material, meshFor, type Color, type Ground, type ModelScene, type Vertex } from './drawing'
import { pipeLayers } from './pipeLayers'
import { powerLayers, powerLines } from './powerLayers'
import { tallTreeLayers } from './tallTreeLayers'
import { TREES_FROM } from './tallTrees'
import { bucketReach, droneModel, excavatorModel, pickupModel } from '../vehicles'

export type { ModelScene } from './drawing'
export interface Vehicle {
  kind: 'drone' | 'pickup' | 'excavator'
  id: string
  /** Where it is; for the excavator, where its bucket is. */
  point: Point
  bearing: number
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
    const heights = shape.ring.map((point) => ground(point))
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
    ...(scene.tallTrees && zoom >= TREES_FROM ? tallTreeLayers(scene.tallTrees, ground) : []),
  ]
  return layers.filter((layer) => (layer.props.data as unknown[]).length)
}

const vehicles = {
  drone: { mesh: droneModel, size: 1, pixels: 34 },
  pickup: { mesh: pickupModel, size: 5.6, pixels: 26 },
  excavator: { mesh: excavatorModel, size: 9, pixels: 44 },
}
export function vehicleLayers(map: MapRef, list: readonly Vehicle[], zoom: number): Layer[] {
  const ground = groundOf(map, zoom)
  const placed = list.flatMap((item) => {
    const { size, pixels } = vehicles[item.kind]
    const scale = displayScale(size, pixels, item.point[1], zoom)
    // The bucket stays on its place however large the machine is drawn.
    const point =
      item.kind === 'excavator' ? pointOnBearing(item.point, item.bearing + 180, bucketReach * scale) : item.point
    const base = ground(point, `vehicle:${item.id}`)
    if (base === null) return []
    // A drone surveys about 80 m up; drawn large it needs the room to clear the ground.
    return [{ ...item, point, base, scale, up: item.kind === 'drone' ? Math.max(80, size * scale * 1.3) : 0 }]
  })
  type Placed = (typeof placed)[number]
  return [
    new LineLayer<Placed>({
      id: 'drone-drops',
      data: placed.filter(({ kind }) => kind === 'drone'),
      getSourcePosition: ({ point, base }) => [...point, base],
      getTargetPosition: ({ point, base, up }) => [...point, base + up],
      getColor: [255, 255, 255, 150],
      getWidth: 1.2,
    }),
    ...(Object.keys(vehicles) as Vehicle['kind'][]).map(
      (kind) =>
        new SimpleMeshLayer<Placed>({
          id: `vehicle-${kind}`,
          data: placed.filter((item) => item.kind === kind),
          mesh: meshFor(kind, vehicles[kind].mesh),
          getPosition: ({ point, base, up }) => [...point, base + up],
          getOrientation: ({ bearing }) => [0, -bearing, 0],
          getScale: ({ scale }) => [scale, scale, scale],
          getColor: [255, 255, 255, 255],
          material,
        }),
    ),
  ].filter((layer) => (layer.props.data as unknown[]).length)
}
