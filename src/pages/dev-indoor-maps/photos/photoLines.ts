/**
 * The campus's layers over a photo: which there are, how each looks, and their lines as the photo's camera sees them,
 * the parts that the model hides left out. The drawing itself is the shared one (`photoDraw.ts`). No DOM.
 */
import type { LineSymbol } from '@/lib/mapSheet/symbols'
import type { DrawnFeature } from '@/lib/photoMatching/photoDraw'
import { projectedPaths, sightOf } from '@/lib/photoMatching/photoOverlay'
import type { PhotoPose } from '@/lib/photoMatching/photoPose'
import { linesInView } from '@/lib/photoMatching/surfaceLines'
import type { Vec3 } from '@/lib/photoMatching/surfaceProjection'
import { lineLayers, type CampusLines, type LineLayer } from '../walk/lines'

/**
 * `hiddenLines` is the shared drawing's own: what is behind something, dotted. `fit` draws every line in the colour of
 * how it lies on the photo, in place of its own (`closer/useLineFit.ts`).
 */
export type CampusPhotoLayer = LineLayer | 'hiddenLines' | 'fit'
export type LayerGroup = 'ground' | 'buildings' | 'reading'
export const layerGroups: readonly { id: LayerGroup; title: string }[] = [
  { id: 'ground', title: 'On the ground' },
  { id: 'buildings', title: 'Buildings' },
  { id: 'reading', title: 'Reading aids' },
]

const line = (label: string, color: string, width: number, dash?: number[]): LineSymbol => ({
  kind: 'line',
  label,
  // Dark under light, to be read on snow and on asphalt.
  layers: [
    { color: '#111827', width: width + 1.5, opacity: 0.6, cap: 'round', join: 'round' },
    { color, width, cap: 'round', join: 'round', ...(dash && { dash }) },
  ],
})

export interface LayerFacts {
  label: string
  group: LayerGroup
  /** Whether it is on to start with. */
  usual: boolean
  source: string
  symbol: LineSymbol
  /** Metres from the camera past which it is only clutter. */
  reach: number
}
export const photoLayers: Record<CampusPhotoLayer, LayerFacts> = {
  fit: {
    label: 'Coloured by fit',
    group: 'reading',
    usual: false,
    source:
      'Every line of the model, green where it lies on an edge of the photo, amber and dashed a little beside one, red and dotted where the photo has none. Snow, trees and furniture hide edges too.',
    symbol: line('Coloured by fit', '#00d08a', 1.4),
    reach: Infinity,
  },
  roads: {
    label: 'Roads and parking',
    group: 'ground',
    usual: true,
    source: 'Where the asphalt of the roads and lots ends, traced from the aerial photo.',
    symbol: line('Roads and parking', '#fb923c', 1.4),
    reach: 300,
  },
  crosswalks: {
    label: 'Crosswalks',
    group: 'ground',
    usual: false,
    source: 'The painted bars, traced from the aerial photo.',
    symbol: line('Crosswalks', '#ffffff', 0.8),
    reach: 120,
  },
  curbs: {
    label: 'Curbs',
    group: 'ground',
    usual: true,
    source: 'The upper edge of each curb on the road’s side, measured from street photos and the aerial photo.',
    symbol: line('Curbs', '#fde047', 1.2),
    reach: 150,
  },
  paths: {
    label: 'Paths and plazas',
    group: 'ground',
    usual: true,
    source: 'Where sidewalks, plazas, gravel and trails end, traced from the aerial photo.',
    symbol: line('Paths and plazas', '#86efac', 1.2),
    reach: 200,
  },
  stairs: {
    label: 'Stairs and ramps',
    group: 'ground',
    usual: true,
    source: 'The edge of each step, outdoors and on the floor the photo was taken on.',
    symbol: line('Stairs and ramps', '#f0abfc', 1),
    reach: 100,
  },
  buildings: {
    label: 'Building corners and roofs',
    group: 'buildings',
    usual: true,
    source: 'Corners and rooflines of the closed buildings, from the building model.',
    symbol: line('Building corners and roofs', '#5eead4', 1.4),
    reach: 600,
  },
  openings: {
    label: 'Windows and doors',
    group: 'buildings',
    usual: false,
    source: 'The openings of the main buildings, from the building model.',
    symbol: line('Windows and doors', '#7dd3fc', 0.8),
    reach: 120,
  },
  railings: {
    label: 'Railings',
    group: 'buildings',
    usual: false,
    source: 'The railings of the main buildings, from the building model.',
    symbol: line('Railings', '#c4b5fd', 0.9),
    reach: 120,
  },
  walls: {
    label: 'Walls and doorways inside',
    group: 'buildings',
    usual: true,
    source: 'Where walls meet each other, the floor and the ceiling, on the floor the photo was taken on.',
    symbol: line('Walls and doorways inside', '#5eead4', 1),
    reach: 40,
  },
  hiddenLines: {
    label: 'Lines behind things',
    group: 'reading',
    usual: false,
    source: 'What the model has behind something else, dotted. Trees hide nothing: their branches are not measured.',
    symbol: line('Lines behind things', '#ffffff', 0.9, [0.1, 2.4]),
    reach: Infinity,
  },
}
export const photoLayerIds = Object.keys(photoLayers) as CampusPhotoLayer[]
/** Every line there is. */
export const everyLine = Object.fromEntries(lineLayers.map((layer) => [layer, true])) as Record<LineLayer, boolean>
/** Those that the outdoors' lines are needed for. */
export const isOutdoors = (layer: CampusPhotoLayer) => layer !== 'walls' && layer !== 'hiddenLines'
const isLayer = (layer: string): layer is CampusPhotoLayer => layer in photoLayers
export const symbolOf = (layer: string) => (isLayer(layer) ? photoLayers[layer].symbol : null)

export type LayersOn = Record<CampusPhotoLayer, boolean>
/** Which are on: as they start, with what was kept laid over it. */
export function layersOn(kept?: unknown): LayersOn {
  const own = kept && typeof kept === 'object' ? (kept as Record<string, unknown>) : {}
  return Object.fromEntries(
    photoLayerIds.map((id) => [id, typeof own[id] === 'boolean' ? own[id] : photoLayers[id].usual]),
  ) as LayersOn
}

/** Pixels on the longer side of the picture that the lines are worked out on. */
const SIDE = 720
/** The photo's camera at that size, with whole pixels. */
export function linePose<P extends PhotoPose>(pose: P): P {
  const scale = SIDE / Math.max(pose.width, pose.height)
  const [width, height] = [pose.width, pose.height].map((side) => Math.max(1, Math.round(side * scale)))
  return { ...pose, width, height, focalPx: pose.focalPx * scale }
}

/** A line and the model of the same thing are up to this far apart, metres: a window stands back in its wall. */
const SLACK = 0.25
/** How much farther than its pixel a line may be, by share. The model's distances are its own, so it is little. */
const TOLERANCE = 1.004

export interface LineSource {
  lines: CampusLines
  /** Metres that they are drawn higher than they are listed. */
  lift: number
}
/**
 * The lines of the layers that are on, in the pixels of `pose`. `distance` is how far each of those pixels sees in the
 * model, without which nothing is hidden.
 */
export function campusPhotoPaths(
  sources: readonly LineSource[],
  { eye, pose, distance }: { eye: Vec3; pose: PhotoPose; distance?: Float32Array },
  on: Readonly<Record<string, boolean>>,
): DrawnFeature[] {
  const { width, height } = pose
  const seen = distance
    ? sightOf(
        { width, height, photoWidth: width, photoHeight: height, distance },
        { tolerance: TOLERANCE, slackMeters: SLACK },
      )
    : () => true
  return lineLayers.flatMap((layer) =>
    on[layer]
      ? sources.flatMap(({ lines, lift }): DrawnFeature[] => {
          const list = lines[layer]
          if (!list) return []
          const { reach } = photoLayers[layer]
          return [{ paths: projectedPaths({ layer }, pose, seen, linesInView(list, { eye, pose, lift, reach })) }]
        })
      : [],
  )
}
