import type { CrownProfile } from './crownProfile'
import { type SentinelPair } from './sentinel'
import { localFrame, type Position } from '@/lib/geo/sceneCamera'
import { catalog, simulateStand, type ForestScenario } from './forestSimulation'
import { TREE_SPECIES_IDS, type TreeInstance } from './treeModel'

export type ForestRenderer = 'native' | 'smartimposter'
export type ForestView = { renderer: ForestRenderer; groundCover: boolean; scenario?: ForestScenario }

export type Crown = [east: number, north: number, base: number, height: number, width: number, profile?: CrownProfile]
export type Survey = {
  project: string
  days: readonly string[]
  points: Int16Array
  ground: Int16Array
  trees: Crown[]
}
export type ForestSource = {
  centre: Position
  /** Absolute elevation represented by zero in the native map. */
  datum: number
  survey?: Survey & { id: string }
  terrain: { west: number; south: number; columns: number; rows: number; spacing: number; heights: Float32Array }
  /** Scene v1 tree records. Simulation, species choice and harvest happen upstream of the renderer. */
  trees: { fields: string[]; species: string[]; count: number; data: Float32Array; profiles?: Float32Array }
}
export const dotColor: [number, number, number] = [62, 232, 255]
export const returnMinimum = 0.5

/** XYZ in scene v1 metres. Do not fit measurements to the nearest canopy or rendered DEM. */
export function measuredPositions(points: Int16Array, datum: number) {
  if (points.length % 4) throw new Error('Incomplete LiDAR return')
  const values = new Float32Array((points.length / 4) * 3)
  let n = 0
  for (let i = 0; i < points.length; i += 4) {
    if (points[i + 3] < returnMinimum * 100) continue
    values[n++] = points[i] / 100
    values[n++] = points[i + 1] / 100
    values[n++] = datum + points[i + 2] / 100
  }
  return values.slice(0, n)
}

export function treeReturns(points: Int16Array, unit: number) {
  const xyz = measuredPositions(points, 0)
  const vertices = new Float32Array(xyz.length * 2)
  for (let i = 0; i < xyz.length; i += 3) {
    vertices[2 * i] = xyz[i] * unit
    vertices[2 * i + 1] = -xyz[i + 1] * unit
    vertices[2 * i + 2] = xyz[i + 2] * unit
    for (let j = 0; j < 3; j++) vertices[2 * i + 3 + j] = dotColor[j] / 255
  }
  return vertices
}

// Preserve the original five inventory slots for existing scene consumers.
const species = [...new Set<string>([...TREE_SPECIES_IDS, ...catalog.entries.map((e) => e.key), 'snag'])]
const slot = (tree: TreeInstance) => species.indexOf(tree.drawing ?? tree.species)

export function crownStand(
  centre: Position,
  crowns: Crown[],
  scenario?: ForestScenario,
  bare = false,
  plan = false,
  evidence?: SentinelPair,
) {
  const frame = localFrame(centre)
  const stems = crowns.map(([x, y, z, height, width, profile]): TreeInstance => {
    const { lng, lat } = frame.point(x, y)
    const hash = Math.abs(Math.floor(x * 59 + y * 177.31))
    const variant = hash % 4
    return {
      ...(profile && !bare ? { profile } : {}),
      lng,
      lat,
      elevationMeters: z,
      heightMeters: height,
      slenderness: plan && bare ? 0.015 : width / height,
      // These are illustrative conifer drawings. The survey does not identify species.
      species: 'pine',
      drawing: bare ? 'snag' : ['pine', 'spruce', 'fir'][variant % 3],
      variant,
      tone: (hash % 97) / 96,
    }
  })
  return simulateStand(stems, scenario, evidence)
}

const fields = ['x', 'y', 'z', 'species', 'height', 'crownWidth', 'tone']
function grid(heights: Float32Array, spacing: number) {
  const columns = Math.sqrt(heights.length)
  if (!Number.isInteger(columns) || columns < 2) throw new Error('Expected a square terrain grid')
  const west = (-spacing * (columns - 1)) / 2
  return { west, south: west, columns, rows: columns, spacing, heights }
}

/** South-to-north centimetre posts and crown bases share this survey's vertical origin. */
export function surveyScene(
  centre: Position,
  datum: number,
  scan: Survey,
  spacing = 1,
  scenario?: ForestScenario,
  evidence?: SentinelPair,
): ForestSource {
  const id = [scan.project, ...scan.days, ...centre, datum].join('/')
  const data = new Float32Array(scan.trees.length * fields.length)
  // Optional parallel array keeps the seven-field v1 inventory compatible with other consumers.
  let profiles: Float32Array | undefined
  crownStand(centre, scan.trees, scenario, false, false, evidence).forEach((tree, i) => {
    const [x, y, z, h] = scan.trees[i]
    if (tree.profile) {
      profiles ??= new Float32Array(scan.trees.length * 32)
      profiles.set(tree.profile.reach, i * 32)
      profiles.set(tree.profile.branches, i * 32 + 8)
    }
    data.set([x, y, datum + z, slot(tree), h, h * tree.slenderness, tree.tone], i * fields.length)
  })
  return {
    centre,
    datum,
    survey: { ...scan, id },
    terrain: grid(
      Float32Array.from(scan.ground, (z) => (z === -32768 ? NaN : datum + z / 100)),
      spacing,
    ),
    trees: { fields, species, count: scan.trees.length, data, profiles },
  }
}

/** Take one non-overlapping sample of the already grown native bands. */
export function simulatedScene(
  centre: Position,
  bands: { far: number }[],
  groups: TreeInstance[][],
  elevation: { elevationAt(lng: number, lat: number): number },
  radius = 1200,
): ForestSource {
  const frame = localFrame(centre)
  const spacing = radius / 120
  const heights = Float32Array.from({ length: 241 * 241 }, (_, i) => {
    const point = frame.point(((i % 241) - 120) * spacing, (Math.floor(i / 241) - 120) * spacing)
    return elevation.elevationAt(point.lng, point.lat)
  })
  const data: number[] = []
  groups.forEach((group, i) => {
    const near = i === 0 ? 0 : bands[i - 1].far
    if (near >= radius) return
    for (const tree of group) {
      const [x, y] = frame.offset([tree.lng, tree.lat])
      const distance = Math.hypot(x, y)
      if (distance < near || distance >= Math.min(radius, bands[i].far)) continue
      data.push(
        x,
        y,
        tree.elevationMeters,
        slot(tree),
        tree.heightMeters,
        tree.slenderness * tree.heightMeters,
        tree.tone,
      )
    }
  })
  return {
    centre,
    datum: 0,
    terrain: grid(heights, spacing),
    trees: { fields, species, count: data.length / fields.length, data: Float32Array.from(data) },
  }
}

/** Compact rendering subset of pgmaps-forest-scene v1. Return buffers travel independently. */
export function workerScene(source: ForestSource, generatedGroundCover: boolean) {
  const {
    centre: [lng, lat],
    survey,
    terrain,
    trees,
  } = source
  return {
    format: 'pgmaps-forest-scene',
    version: 1,
    treegenRevision: catalog.revision,
    origin: { lng, lat, elevationMeters: source.datum },
    terrain,
    trees,
    treeRadiusMeters: Math.hypot(terrain.west, terrain.south),
    survey: survey && { id: survey.id, project: survey.project, days: survey.days },
    generatedGroundCover,
  }
}
