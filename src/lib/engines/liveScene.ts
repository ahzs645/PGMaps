/**
 * A live scene for a road-view engine (`docs/engine-live-scenes.md`): the scene package a page hands an engine before it
 * drives it frame by frame, and the frame helpers every such page needs.
 *
 * - **The package** (`buildLiveScene`) is a `ScenePackage` (`scenePackage.ts`), the road view's too, made from plain inputs: an origin, a ground
 *   height over the package's frame, a list of trees (from the shared tree record by `drawnTrees.ts`), optionally the
 *   distant woods past them and `snowRuns`, a start camera and notes. An engine grows trees of its own only to the closure of the distant woods (`DistantWoods`), on
 *   the far ground; without them only the trees listed stand.
 * - **The window** (`WindowShape`): the ground is one square near grid about the origin and an optional coarser far
 *   grid, both within what the engines take (`ENGINE_GRID_POSTS` posts a side as they count them). A place bigger than
 *   one window is drawn a window at a time: `needsNewWindow` says when what the page follows has left the middle of
 *   the one drawn, and `windowCentre` where the next is centred, on posts shared by every window.
 * - **Frames**: a page's own frame of reference to the package's (x east, y north, z up, heights absolute)
 *   (`LocalFrame`, `toPackage`, `frameMatrix`, `transformToPackage`, `meshToPackage`) and a camera from an eye and a
 *   point it looks at (`cameraFromEyeTarget`).
 *
 * Nothing here knows what the page shows. DOM-free and network-free.
 */

import type { TreeFound, TreeRecord, TreeState } from '@/lib/trees/treeRecord'
import type { EngineEnvironment } from './environment'
import { packageSpeciesRecord, type PackageSpeciesId } from './packageSpecies'
import type { SceneCamera } from './sceneCamera'
import { SCENE_TREE_FIELDS } from './sceneComponents'
import { finishSteps, inParts, type Steps } from './steps'
import {
  SCENE_DEBRIS_FIELDS,
  SCENE_PACKAGE_FORMAT,
  SCENE_PACKAGE_VERSION,
  SCENE_TREATED_FIELDS,
  SCENE_TREATED_KINDS,
  type ScenePackage,
  type SceneStandRecord,
} from './scenePackage'

/** Posts a side the engines take for the whole ground, near and far together (SmartImposter's limit). */
export const ENGINE_GRID_POSTS = 2049
/** Farthest the ground may reach from the origin, metres (SmartImposter's limit). */
export const ENGINE_GRID_REACH_M = 60_000

/** What is known of a scene before it is ready to send. */
export type WarmScene = {
  /** It will be drawn from frames (`live-frames-v1`). */
  live: boolean
  /** The species its trees are drawn as, and those drawn young: the engine may fetch their models. */
  species?: readonly PackageSpeciesId[]
  youngSpecies?: readonly PackageSpeciesId[]
  /** The drawings its trees name. */
  drawings?: readonly string[]
}

/** A square grid of ground posts about the origin: one every `spacing` metres, out to `half` each way. */
export type GroundGrid = { spacing: number; half: number }

/** The ground a window holds: a near grid, and optionally a coarser far one round it to the horizon. */
export type WindowShape = { near: GroundGrid; far?: GroundGrid }

/**
 * Where groomed snow lies (`snow-runs-v1`): `groomed` 0 off the runs to 1 on them, `across` the bearing across the run,
 * degrees clockwise from north (NaN off the runs), each row by row from the south, west to east, in the package frame.
 */
export type SnowRuns = {
  west: number
  south: number
  spacing: number
  columns: number
  rows: number
  groomed: Float32Array
  across?: Float32Array
}

export type LiveScenePackage = Omit<ScenePackage, 'trees'> & {
  snowRuns?: SnowRuns
  trees: ScenePackage['trees'] & {
    /**
     * `CROWN_PROFILE_FIELDS` numbers for each tree of `data`, in its order (`crown-profiles-v1`): how far its crown
     * reaches in eight directions from east, and by branch at three heights in each, relative to its `crownWidth`.
     * All zero for a tree whose crown was not measured. Absent when none was.
     */
    profiles?: Float32Array
    /** `CROWN_TIP_FIELDS` more for each tree of `profiles` (`crown-tips-v1`): its branches in the top tenth. */
    crownTips?: Float32Array
    /**
     * The drawing of each tree by its place in `drawingIds`, from 1; 0 leaves it to its species (`tree-drawings-v1`).
     * An engine draws a name it does not have as the tree's species.
     */
    drawings?: Uint8Array
    drawingIds?: string[]
  }
}

/** Numbers to a crown in `trees.profiles`: 8 reaches, then 3 rows of 8 branch lengths (`CrownProfile`). */
export const CROWN_PROFILE_FIELDS = 32
export const CROWN_TIP_FIELDS = 8

/** One standing tree, in the package's frame. */
export type LiveTree = {
  east: number
  north: number
  /** Ground height at its foot; the window's ground there when absent. */
  foot?: number | null
  height: number
  /** Crown across, metres. */
  crownWidth: number
  species: PackageSpeciesId
  /** One of the engine's drawings by name, where it has it: a shape, never a species. */
  drawing?: string
  /** Height up the stem where the crown starts, 0 to 1, when known. */
  crownBase?: number | null
  /** The crown's measured reach each way, when known. Never for a dead tree. */
  crownShape?: TreeRecord['crownShape']
  /** Diameter at breast height, centimetres, when known. Only a dead tree is drawn by it. */
  dbhCm?: number | null
  form?: 'young' | 'shrub'
  /** A dead tree stands as a bare snag, in the package's `treated` stems; anything else is drawn in leaf. */
  state?: TreeState | null
  /** How this tree was found, where a scene holds more than one kind; else the scene's `treeSource`. */
  found?: TreeFound | null
}

/** Trees that are worked out one at a time as the builder reads them, once and in order (`drawnTrees.ts`). */
export type LiveTrees = { readonly length: number; at(index: number): LiveTree | undefined }

/**
 * The forest past the trees listed one by one, as a measured share of ground under crowns: an engine grows its own
 * distant trees to that share and never on ground a page gives as 0. Written on the far ground's posts, so it needs a
 * window with far ground.
 */
export type DistantWoods = {
  /** Share of the ground under trees at a point of the package's frame, 0 to 1; 0 wherever the page lists the trees. */
  closureAt: (east: number, north: number) => number
  /** Which of `stands` grows there. */
  standAt: (east: number, north: number) => number
  stands: readonly SceneStandRecord[]
}

export type LiveSceneInput = {
  /** The window's centre on the globe: the package's origin. */
  origin: { lng: number; lat: number }
  shape: WindowShape
  /** Absolute ground height at a point of the package's frame, metres; NaN where unknown. */
  groundAt: (east: number, north: number) => number
  trees: LiveTrees | readonly LiveTree[]
  /**
   * How the trees were found: `measured` (each surveyed where it stands, as from LiDAR) or `generated` (placed by a
   * rule). Written into each tree's `source` field.
   */
  treeSource: 'measured' | 'generated'
  /**
   * What the near ground is at a point, as `ScenePackage.terrain.cover` numbers it (1 open grass and rock, 3 herb or
   * grass, 4 rock or exposed soil); null where unknown. An engine dresses the ground by it. Absent, the package says
   * nothing of its cover.
   */
  coverAt?: (east: number, north: number) => number | null
  /**
   * Ground made bare or paved, on which nothing grows: rings of east and north in the package's frame. Written as the
   * package's `roadScars`.
   */
  bareGround?: ReadonlyArray<Array<[number, number]>>
  /** The forest past `trees`, for the far ground. */
  woods?: DistantWoods
  snowRuns?: SnowRuns
  camera: SceneCamera
  environment?: EngineEnvironment
  notes?: readonly string[]
  createdAt?: Date
}

const round = (value: number, places: number) => {
  const scale = 10 ** places
  return Math.round(value * scale) / scale
}

/** Why a window shape cannot be drawn by the engines, or null when it can. */
export function windowShapeProblem(shape: WindowShape): string | null {
  const { near, far } = shape
  const whole = (value: number, step: number) => Math.abs(value / step - Math.round(value / step)) < 1e-9
  if (!(near.spacing > 0 && near.half > 0)) return 'The near ground needs a positive spacing and size.'
  if (!whole(near.half, near.spacing)) return 'The near ground must end on one of its posts.'
  if (far) {
    if (!(far.spacing > near.spacing && far.half > near.half)) return 'The far ground must be coarser and wider.'
    if (!whole(far.half, far.spacing) || !whole(near.half, far.spacing))
      return 'The far ground must end on its own posts and meet the near ground on one of them.'
  }
  if ((far ?? near).half > ENGINE_GRID_REACH_M) return `The ground reaches past ${ENGINE_GRID_REACH_M / 1000} km.`
  if (groundPosts(shape) > ENGINE_GRID_POSTS) return `The ground needs more than ${ENGINE_GRID_POSTS} posts a side.`
  return null
}

/** Posts a side of the engine's one ground grid for a window: the near posts, then the far ones past them. */
export function groundPosts({ near, far }: WindowShape): number {
  const nearSide = Math.round(near.half / near.spacing)
  const farSide = far ? Math.round((far.half - near.half) / far.spacing) : 0
  return 2 * (nearSide + farSide) + 1
}

/**
 * How far what a page follows may stray from a window's centre before a new window is due, metres: a share of the
 * near ground's half width, so the fine ground and the trees reach well past it on every side.
 */
export function windowSafeRadius(shape: WindowShape, share = 0.5): number {
  return shape.near.half * share
}

/** Whether a subject at `at` has left the safe middle of the window centred on `centre` (both in one flat frame). */
export function needsNewWindow(
  centre: readonly [number, number],
  at: readonly [number, number],
  safeRadius: number,
): boolean {
  return Math.hypot(at[0] - centre[0], at[1] - centre[1]) > safeRadius
}

/**
 * The centre of a window for a subject at `at` (in the page's flat frame): the nearest point of a lattice the size of
 * the coarsest ground's spacing, so the posts of any two windows fall on the same places and the ground does not
 * shift under the eye when the window changes.
 */
export function windowCentre(shape: WindowShape, at: readonly [number, number]): [number, number] {
  const step = (shape.far ?? shape.near).spacing
  return [Math.round(at[0] / step) * step, Math.round(at[1] / step) * step]
}

/** Ground posts worked out in one step: a fraction of a millisecond's work. */
const POSTS_A_STEP = 4096
/** Trees written in one step. */
const TREES_A_STEP = 2048

function* groundGrid(grid: GroundGrid, groundAt: LiveSceneInput['groundAt']): Steps<ScenePackage['terrain']> {
  const count = Math.round(grid.half / grid.spacing) * 2 + 1
  const heights: Array<number | null> = new Array(count * count)
  yield* inParts(count, Math.ceil(POSTS_A_STEP / count), (from, to) => {
    for (let row = from; row < to; row += 1) {
      const north = -grid.half + row * grid.spacing
      for (let column = 0; column < count; column += 1) {
        const h = groundAt(-grid.half + column * grid.spacing, north)
        heights[row * count + column] = Number.isFinite(h) ? round(h, 2) : null
      }
    }
  })
  return { west: -grid.half, south: -grid.half, spacing: grid.spacing, columns: count, rows: count, heights }
}

/** The near ground's cover at each of its posts. */
function* coverGrid(grid: GroundGrid, coverAt: NonNullable<LiveSceneInput['coverAt']>): Steps<Array<number | null>> {
  const count = Math.round(grid.half / grid.spacing) * 2 + 1
  const cover: Array<number | null> = new Array(count * count)
  yield* inParts(count, Math.ceil(POSTS_A_STEP / count), (from, to) => {
    for (let row = from; row < to; row += 1)
      for (let column = 0; column < count; column += 1)
        cover[row * count + column] = coverAt(-grid.half + column * grid.spacing, -grid.half + row * grid.spacing)
  })
  return cover
}

/** The far ground with its distant woods: how closed, and which stand, at each post. */
function* woodedGrid(grid: GroundGrid, input: LiveSceneInput, woods: DistantWoods): Steps<ScenePackage['terrain']> {
  const ground = yield* groundGrid(grid, input.groundAt)
  yield
  const canopy: Array<number | null> = new Array(ground.heights.length)
  const cells: number[] = new Array(ground.heights.length)
  yield* inParts(ground.rows, Math.ceil(POSTS_A_STEP / ground.columns), (from, to) => {
    for (let row = from; row < to; row += 1) {
      const north = ground.south + row * grid.spacing
      for (let column = 0; column < ground.columns; column += 1) {
        const east = ground.west + column * grid.spacing
        const closure = Math.max(0, Math.min(1, woods.closureAt(east, north) || 0))
        const i = row * ground.columns + column
        canopy[i] = round(closure, 2)
        cells[i] = closure > 0 ? woods.standAt(east, north) : -1
      }
    }
  })
  return { ...ground, canopy, stand: { cells, records: [...woods.stands] } }
}

/** A small stable number from a place, 0 to 1: each tree's shade of green. */
function toneAt(east: number, north: number): number {
  let h = Math.imul(Math.round(east * 20) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(north * 20) | 0, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h ^= h >>> 13
  return round(0.2 + 0.6 * ((h >>> 0) / 4294967296), 3)
}

/** A package's `source` for how a tree was found: 2 a tree of its own, 1 a stand's record, 0 the region's usual stand. */
const SOURCE_OF: Record<TreeFound, number> = { detected: 2, listed: 2, inventory: 1, regional: 0 }

/**
 * A dead stem's diameter over its height where nobody measured it: a drawing rule. The road view's height to diameter
 * curve gives about this at 25 m.
 */
const DEAD_STEM_SLIMNESS = 1 / 80
const THINNEST_DEAD_STEM_M = 0.08
const SNAG = SCENE_TREATED_KINDS.indexOf('snag')

/** The scene package for one window. Throws when the window's shape is one the engines cannot draw. */
export function buildLiveScene(input: LiveSceneInput): LiveScenePackage {
  return finishSteps(liveSceneSteps(input))
}

/** The same package made a step at a time, for a page that makes its next window while the last is on screen. */
export function* liveSceneSteps(input: LiveSceneInput): Steps<LiveScenePackage> {
  const problem = windowShapeProblem(input.shape)
  if (problem) throw new Error(problem)
  const { near, far } = input.shape
  const reach = (far ?? near).half
  const species: PackageSpeciesId[] = []
  const data: number[] = []
  const dead: number[] = []
  /** The measured crowns, by their tree's place in `data`. */
  const shapes: Array<[tree: number, shape: NonNullable<LiveTree['crownShape']>]> = []
  /** The trees that name a drawing, by their place in `data`. */
  const named: Array<[tree: number, id: number]> = []
  const drawingIds: string[] = []
  let deadShrubs = 0
  let farthest = 0
  const untold = input.treeSource === 'measured' ? 2 : 0
  const write = (tree: LiveTree) => {
    if (Math.abs(tree.east) > reach || Math.abs(tree.north) > reach) return
    const isDead = tree.state === 'dead'
    if (!(tree.height > 0 && (isDead || tree.crownWidth > 0))) return
    const foot = tree.foot ?? input.groundAt(tree.east, tree.north)
    if (!Number.isFinite(foot)) return
    if (isDead) {
      // No engine has a dead shrub to draw, and a bare pole is not one.
      if (tree.form === 'shrub') {
        deadShrubs += 1
        return
      }
      const diameter = tree.dbhCm != null && tree.dbhCm > 0 ? tree.dbhCm / 100 : tree.height * DEAD_STEM_SLIMNESS
      dead.push(
        round(tree.east, 2),
        round(tree.north, 2),
        round(foot, 2),
        SNAG,
        round(tree.height, 2),
        round(Math.max(THINNEST_DEAD_STEM_M, diameter), 3),
        0,
      )
      farthest = Math.max(farthest, Math.hypot(tree.east, tree.north))
      return
    }
    if (tree.crownShape) shapes.push([data.length / SCENE_TREE_FIELDS.length, tree.crownShape])
    if (tree.drawing) {
      let id = drawingIds.indexOf(tree.drawing)
      if (id < 0) id = drawingIds.push(tree.drawing) - 1
      named.push([data.length / SCENE_TREE_FIELDS.length, id + 1])
    }
    let index = species.indexOf(tree.species)
    if (index < 0) index = species.push(tree.species) - 1
    data.push(
      round(tree.east, 2),
      round(tree.north, 2),
      round(foot, 2),
      index,
      round(tree.height, 2),
      round(tree.crownWidth, 2),
      toneAt(tree.east, tree.north),
      tree.crownBase != null && Number.isFinite(tree.crownBase) ? Math.max(0, Math.min(1, tree.crownBase)) : -1,
      0,
      1,
      tree.form === 'young' ? 1 : tree.form === 'shrub' ? 2 : 0,
      tree.found ? SOURCE_OF[tree.found] : untold,
    )
    farthest = Math.max(farthest, Math.hypot(tree.east, tree.north))
  }
  yield* inParts(input.trees.length, TREES_A_STEP, (from, to) => {
    for (let i = from; i < to; i += 1) write(input.trees.at(i)!)
  })
  yield
  const ground = yield* groundGrid(near, input.groundAt)
  yield
  const terrain = input.coverAt ? { ...ground, cover: yield* coverGrid(near, input.coverAt) } : ground
  const originHeight = input.groundAt(0, 0)
  const woods = far ? input.woods : undefined
  for (const stand of woods?.stands ?? [])
    for (const entry of stand.species) {
      const id = entry.species as PackageSpeciesId
      if (!species.includes(id)) species.push(id)
    }
  const count = data.length / SCENE_TREE_FIELDS.length
  const profiles = shapes.length ? new Float32Array(count * CROWN_PROFILE_FIELDS) : null
  const crownTips = shapes.some(([, { tip }]) => tip) ? new Float32Array(count * CROWN_TIP_FIELDS) : null
  for (const [tree, { reach, branches, tip }] of shapes) {
    profiles!.set(reach, tree * CROWN_PROFILE_FIELDS)
    profiles!.set(branches, tree * CROWN_PROFILE_FIELDS + reach.length)
    crownTips?.set(tip ?? branches.subarray(-CROWN_TIP_FIELDS), tree * CROWN_TIP_FIELDS)
  }
  const drawings = named.length ? new Uint8Array(count) : null
  for (const [tree, id] of named) drawings![tree] = id
  const farTerrain = far && (yield* woods ? woodedGrid(far, input, woods) : groundGrid(far, input.groundAt))
  return {
    format: SCENE_PACKAGE_FORMAT,
    version: SCENE_PACKAGE_VERSION,
    createdAt: (input.createdAt ?? new Date()).toISOString(),
    origin: {
      lng: input.origin.lng,
      lat: input.origin.lat,
      elevationMeters: Number.isFinite(originHeight) ? round(originHeight, 2) : 0,
    },
    frame: 'local metres: x east, y north, z up; heights absolute',
    terrain,
    ...(farTerrain ? { farTerrain } : {}),
    trees: {
      fields: SCENE_TREE_FIELDS,
      species,
      count,
      data,
      ...(profiles ? { profiles } : {}),
      ...(crownTips ? { crownTips } : {}),
      ...(drawings ? { drawings, drawingIds } : {}),
    },
    species: packageSpeciesRecord(species),
    openings: [],
    debris: { fields: SCENE_DEBRIS_FIELDS, count: 0, data: [] },
    ...(dead.length
      ? {
          treated: {
            fields: SCENE_TREATED_FIELDS,
            kinds: SCENE_TREATED_KINDS,
            count: dead.length / SCENE_TREATED_FIELDS.length,
            data: dead,
          },
        }
      : {}),
    roadScars: (input.bareGround ?? []).map((ring) => ({ kind: 'cut', ring })),
    camera: input.camera,
    ...(input.environment ? { environment: input.environment } : {}),
    // Past this an engine may grow the distant woods; their closure is 0 wherever the trees are listed.
    treeRadiusMeters: woods ? near.half : Math.max(near.half, Math.ceil(farthest)),
    ...(input.snowRuns ? { snowRuns: input.snowRuns } : {}),
    notes: [
      'A live scene: the page sends frames (docs/engine-live-scenes.md).',
      woods
        ? 'Crown closure on the far ground only, where no tree is listed: the engine grows those woods.'
        : `No crown closure${input.coverAt ? '' : ', cover'} or stand: only the trees listed stand.`,
      ...(dead.length ? ['Dead trees stand as snags; a diameter nobody measured is an 80th of the height.'] : []),
      ...(deadShrubs ? [`Dead shrubs are not drawn: ${deadShrubs} left out.`] : []),
      ...(input.notes ?? []),
    ],
  }
}

// ---- frames of reference ----

export type Axis = 'east' | 'west' | 'north' | 'south' | 'up' | 'down'

/** A page's own frame of reference, as the package's sees it. */
export type LocalFrame = {
  /** Which way each of the local frame's three axes points. */
  axes: readonly [Axis, Axis, Axis]
  /** Clockwise bearing of local north from true north. Defaults to aligned axes. */
  bearingDegrees?: number
  /**
   * The package's origin in local coordinates. Package heights are absolute, so the local frame's vertical part is the
   * local value at height 0 (0 when the page's heights are absolute too).
   */
  origin: readonly [number, number, number]
}

const AXES: Record<Axis, readonly [number, number, number]> = {
  east: [1, 0, 0],
  west: [-1, 0, 0],
  north: [0, 1, 0],
  south: [0, -1, 0],
  up: [0, 0, 1],
  down: [0, 0, -1],
}

/** The 3 × 3 turn from local axes to the package's, row by row. Throws unless the axes are one of each direction. */
function turnOf(frame: LocalFrame): number[][] {
  const columns = frame.axes.map((axis) => AXES[axis])
  const used = columns.map((column) => column.findIndex((v) => v !== 0))
  if (new Set(used).size !== 3)
    throw new Error('A local frame needs one axis east or west, one north or south, one up or down.')
  const rows = [0, 1, 2].map((row) => columns.map((column) => column[row]))
  if (frame.bearingDegrees !== undefined) {
    if (!Number.isFinite(frame.bearingDegrees)) throw new Error('A local bearing must be finite.')
    const angle = (frame.bearingDegrees * Math.PI) / 180
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    for (let i = 0; i < 3; i++) {
      const east = rows[0][i],
        north = rows[1][i]
      rows[0][i] = east * cos + north * sin
      rows[1][i] = north * cos - east * sin
    }
  }
  return rows
}

/** The 4 × 4 matrix, column-major, from the local frame to the package's. */
export function frameMatrix(frame: LocalFrame): Float64Array {
  const turn = turnOf(frame)
  const out = new Float64Array(16)
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) out[column * 4 + row] = turn[row][column]
    out[12 + row] = -(turn[row][0] * frame.origin[0] + turn[row][1] * frame.origin[1] + turn[row][2] * frame.origin[2])
  }
  out[15] = 1
  return out
}

/** A local point in the package's frame. */
export function toPackage(frame: LocalFrame, point: readonly [number, number, number]): [number, number, number] {
  const m = frameMatrix(frame)
  const [x, y, z] = point
  return [0, 1, 2].map((row) => m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]) as [number, number, number]
}

/** A package point in the local frame. */
export function fromPackage(frame: LocalFrame, point: readonly [number, number, number]): [number, number, number] {
  const turn = turnOf(frame)
  // The turn is orthogonal, so its inverse is its transpose.
  return [0, 1, 2].map(
    (column) =>
      turn[0][column] * point[0] + turn[1][column] * point[1] + turn[2][column] * point[2] + frame.origin[column],
  ) as [number, number, number]
}

/**
 * `frame` (local to package, `frameMatrix`) times a local transform `m` (16 numbers, column-major, from a part's own
 * coordinates to the local frame), written into `out` at `offset`: the part's transform in the package's frame. An
 * all-zero `m` (a part not shown) stays all zeros.
 */
export function transformToPackage(
  frame: ArrayLike<number>,
  m: ArrayLike<number>,
  out: Float32Array,
  offset = 0,
): void {
  let any = false
  for (let i = 0; i < 16; i += 1) if (m[i] !== 0) any = true
  if (!any) {
    out.fill(0, offset, offset + 16)
    return
  }
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0
      for (let k = 0; k < 4; k += 1) sum += frame[k * 4 + row] * m[column * 4 + k]
      out[offset + column * 4 + row] = sum
    }
  }
}

/** A mesh as a page hands it over: in its local frame, or a moving part in its own coordinates. */
export type LocalMesh = {
  id: string
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  indices: Uint32Array
  instances?: Float32Array
  moving?: true
  /** Its vertices move: a frame's `shapes` give it new positions (`mesh-shapes-v1`). */
  reshaped?: true
  unlit?: true
  roughness?: number
  /**
   * What its faces are made of (`mesh-surfaces-v1`), over its vertices' colours: `places` holds each vertex's metres
   * along and up its face and its row in `table`, whose rows are a pattern's number, the width and height of one of its
   * pieces in metres, and its strength.
   */
  patterns?: { places: Float32Array; table: Float32Array }
  /** In place of its colours, a picture (RGBA as on a screen) that repeats every `metres` over the ground. */
  picture?: { width: number; height: number; metres: number; data: Uint8Array }
}

/**
 * A mesh in the package's frame. A standing mesh's positions and normals (or, when instanced, its instances) are moved
 * into it; a moving part keeps its own coordinates, for its frames' transforms (`transformToPackage`) to place.
 */
export function meshToPackage<M extends LocalMesh>(frame: LocalFrame, mesh: M): M {
  return finishSteps(meshToPackageSteps(frame, mesh))
}

/** Vertices, or instances, moved in one step. */
const VERTICES_A_STEP = 8192

/** `meshToPackage` a step at a time. */
export function* meshToPackageSteps<M extends LocalMesh>(frame: LocalFrame, mesh: M): Steps<M> {
  if (mesh.moving) return mesh
  const m = frameMatrix(frame)
  const local = mesh.instances
  if (local) {
    const instances = new Float32Array(local.length)
    yield* inParts(local.length / 16, VERTICES_A_STEP, (from, to) => {
      for (let i = from * 16; i < to * 16; i += 16) transformToPackage(m, local.subarray(i, i + 16), instances, i)
    })
    return { ...mesh, instances }
  }
  const positions = new Float32Array(mesh.positions.length)
  const normals = new Float32Array(mesh.normals.length)
  yield* inParts(mesh.positions.length / 3, VERTICES_A_STEP, (from, to) => {
    for (let i = from * 3; i < to * 3; i += 3) {
      const [x, y, z] = [mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]]
      const [nx, ny, nz] = [mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]]
      for (let row = 0; row < 3; row += 1) {
        positions[i + row] = m[row] * x + m[4 + row] * y + m[8 + row] * z + m[12 + row]
        normals[i + row] = m[row] * nx + m[4 + row] * ny + m[8 + row] * nz
      }
    }
  })
  return { ...mesh, positions, normals }
}

/** A camera as `pgmaps-camera`: level. */
export type LiveCamera = {
  position: [number, number, number]
  bearingDegrees: number
  pitchDegrees: number
  verticalFovDegrees: number
}

/** A frame's camera, which may tilt: a scene package's and a still view's may not. */
export type FrameCamera = LiveCamera & {
  /** Turned about the way it looks, clockwise as a head leaning right; level when absent. `camera-roll-v1`. */
  rollDegrees?: number
}

/**
 * The camera at `eye` looking at `target`, both in the package's frame: bearing clockwise from north, pitch up from
 * level. Looking straight up or down keeps north as the bearing.
 */
export function cameraFromEyeTarget(
  eye: readonly [number, number, number],
  target: readonly [number, number, number],
  verticalFovDegrees: number,
): LiveCamera {
  const east = target[0] - eye[0]
  const north = target[1] - eye[1]
  const up = target[2] - eye[2]
  const level = Math.hypot(east, north)
  const bearing = level > 1e-9 ? (Math.atan2(east, north) * 180) / Math.PI : 0
  return {
    position: [eye[0], eye[1], eye[2]],
    bearingDegrees: ((bearing % 360) + 360) % 360,
    pitchDegrees: (Math.atan2(up, level) * 180) / Math.PI,
    verticalFovDegrees,
  }
}
