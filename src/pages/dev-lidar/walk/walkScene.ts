/**
 * A walk's scene for an engine (`docs/lidar-walk.md`): the survey's trees and shrubs where it found them, on its own
 * ground, out to the skyline. What a plant or the ground is drawn as is a drawing choice, never the survey's word.
 * DOM-free and network-free.
 */
import { drawnTrees } from '@/lib/engines/drawnTrees'
import { buildLiveScene, type LiveCamera, type LiveScenePackage } from '@/lib/engines/liveScene'
import type { PackageSpeciesId } from '@/lib/engines/packageSpecies'
import type { Crown } from '@/lib/forestry/forestScene'
import { treeSet } from '@/lib/trees/treeRecord'
import type { CrownDrawing } from './crownFit'
import { HECTARE_HALF, type Hectare } from './hectare'
import type { Shrub } from './walkPath'

/** Low plants: returns this far above the ground, metres, in a cell with nothing taller. */
const LOW = 0.5
const TALL = 4
const CELL = 1.5
const LEAST = 6

/**
 * Low plants the returns stand for: in each 1.5 m cell with no return above 4 m, the returns from 0.5 to 4 m, at their
 * own middle and as tall as nine in ten of them. A stump, a boulder or a young tree can pass for one.
 */
export function measuredShrubs({ points }: Pick<Hectare, 'points'>): Shrub[] {
  const side = Math.ceil((2 * HECTARE_HALF) / CELL)
  const cells = new Map<number, number[]>()
  const covered = new Set<number>()
  for (let i = 0; i < points.length; i += 4) {
    const h = points[i + 3] / 100
    if (h < LOW) continue
    const column = Math.floor((points[i] / 100 + HECTARE_HALF) / CELL)
    const row = Math.floor((points[i + 1] / 100 + HECTARE_HALF) / CELL)
    if (column < 0 || row < 0 || column >= side || row >= side) continue
    const cell = row * side + column
    if (h > TALL) covered.add(cell)
    else if (cells.has(cell)) cells.get(cell)!.push(i)
    else cells.set(cell, [i])
  }
  const out: Shrub[] = []
  for (const [cell, found] of cells) {
    if (covered.has(cell) || found.length < LEAST) continue
    const heights = found.map((i) => points[i + 3] / 100).sort((a, b) => a - b)
    const mean = (k: number) => found.reduce((sum, i) => sum + points[i + k], 0) / found.length / 100
    const [east, north] = [mean(0), mean(1)]
    const spread = Math.sqrt(
      found.reduce((sum, i) => sum + (points[i] / 100 - east) ** 2 + (points[i + 1] / 100 - north) ** 2, 0) /
        found.length,
    )
    out.push({
      east,
      north,
      height: heights[Math.floor(0.9 * (heights.length - 1))],
      width: Math.max(0.5, Math.min(2.2, 3 * spread)),
    })
  }
  return out
}

/** Ground cover numbers (`ScenePackage.terrain.cover`) a walk uses. */
const SPARSE = 1
const HERB = 3
const BARE = 4

/** Shares of a cell's low returns from 10 to 50 cm up: the top quarter or so of the study's cells, and the lowest tenth. */
const GRASSY = 0.06
const SMOOTH = 0.005

/**
 * How the near ground is dressed, from the returns: thick grass where most stand between 10 and 50 cm, bare ground with
 * rocks where almost none do, open grass between. The measure is the survey's; that it is grass is a drawing choice.
 */
export function groundCover({ points }: Pick<Hectare, 'points'>) {
  const CELL = 5
  const side = (2 * HECTARE_HALF) / CELL
  const low = new Float32Array(side * side)
  const all = new Float32Array(side * side)
  for (let i = 0; i < points.length; i += 4) {
    const column = Math.floor((points[i] / 100 + HECTARE_HALF) / CELL)
    const row = Math.floor((points[i + 1] / 100 + HECTARE_HALF) / CELL)
    if (column < 0 || row < 0 || column >= side || row >= side || points[i + 3] >= LOW * 100) continue
    all[row * side + column] += 1
    if (points[i + 3] >= 10) low[row * side + column] += 1
  }
  return (east: number, north: number) => {
    const column = Math.floor((east + HECTARE_HALF) / CELL)
    const row = Math.floor((north + HECTARE_HALF) / CELL)
    if (column < 0 || row < 0 || column >= side || row >= side) return SPARSE
    const cell = row * side + column
    if (!all[cell]) return SPARSE
    const share = low[cell] / all[cell]
    return share > GRASSY ? HERB : share < SMOOTH ? BARE : SPARSE
  }
}

/** Trees past the survey's tile, in the tile's frame: east, north, height, metres. */
export type FarTree = readonly [east: number, north: number, height: number]

export type WalkInput = {
  origin: { lng: number; lat: number }
  /** Absolute height of the tile's zero. */
  zero: number
  hectare: Hectare
  crowns: readonly Crown[]
  /** `drawCrowns` of them. */
  drawings: readonly (CrownDrawing | null)[]
  /** `measuredShrubs` of the hectare. */
  shrubs: readonly Shrub[]
  far: readonly FarTree[]
  /** Metres above the tile's zero (`groundSampler`). */
  ground: (east: number, north: number) => number
  camera: LiveCamera
}

// The survey names no species. These are conifers of the place, for the trees no drawing was fitted to.
const CONIFERS: readonly PackageSpeciesId[] = ['ponderosaPine', 'douglasFir', 'ponderosaPine', 'fir']

export function walkScene(input: WalkInput): LiveScenePackage {
  const { origin, zero, hectare, crowns, drawings, shrubs, far, ground, camera } = input
  const trees = treeSet(crowns.length + shrubs.length + far.length, origin, (i, tree) => {
    tree.found = 'detected'
    tree.surveyed = hectare.days
    if (i < crowns.length) {
      const [east, north, base, height, width, shape] = crowns[i]
      Object.assign(tree, {
        east,
        north,
        foot: zero + base,
        height,
        crownWidth: width,
        crownShape: drawings[i]?.shape ?? shape ?? null,
      })
      tree.crownFrom = 'measured'
      tree.growth = 'tree'
    } else if (i < crowns.length + shrubs.length) {
      const { east, north, height, width } = shrubs[i - crowns.length]
      Object.assign(tree, { east, north, height, crownWidth: width })
      tree.crownFrom = 'measured'
      tree.growth = 'shrub'
    } else {
      const [east, north, height] = far[i - crowns.length - shrubs.length]
      Object.assign(tree, { east, north, height, crownWidth: Math.min(9, height * 0.21) })
      tree.crownFrom = 'rule'
      tree.growth = 'tree'
    }
  })
  return buildLiveScene({
    origin,
    shape: { near: { spacing: 1, half: 96 }, far: { spacing: 16, half: hectare.skyline.half } },
    groundAt: (east, north) => zero + ground(east, north),
    coverAt: groundCover(hectare),
    trees: drawnTrees(trees, (tree, i) => ({
      drawing: drawings[i]?.drawing,
      species:
        drawings[i]?.species ?? CONIFERS[Math.abs(Math.floor(tree.east * 59 + tree.north * 177.31)) % CONIFERS.length],
    })),
    treeSource: 'measured',
    camera,
    notes: ['Trees and shrubs stand where one LiDAR survey found them. Species and ground cover are drawing choices.'],
  })
}
