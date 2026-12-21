/**
 * A rideable hill as a live scene for an engine (`docs/engine-live-scenes.md`): what `engineRide.ts` hands the shared
 * engine host (`src/lib/engines/liveScene.ts`) for any hill the game can load.
 *
 * - **Frame**: the game's hill is in metres east (`x`), up (`y`, absolute heights) and south (`z`) of its grid's
 *   north-west corner. The package's origin is a window centre on the hill's own posts (`rideFrame`). The hill's grid
 *   is the UTM zone's, so its north is grid north; the package treats it as true north (the two differ by the zone's
 *   convergence, under 1° in British Columbia's zones near a central meridian, 0.15° at Hart).
 * - **Ground** (`rideWindowShape`): the hill's own posts near (the 2 m LiDAR grid, blended by the game into the land
 *   round it: `hill.land`), out past the hill and its seam; then the land round it at its own spacing out to its edge.
 *   A hill too big for one window gets coarser near posts until it fits.
 * - **Trees**: the hill's trees clear of its runs and lifts, at the heights and crowns the survey found (`clearTrees`;
 *   the ride's own picture halves heights above 8 m, the engine draws trees as found). Species by size, from the
 *   hill's forest (`RIDE_FORESTS`). On a hill larger than one window every tree stands in the window's fine ground and
 *   an even share of the rest, wider, past it (`windowTrees`), so far slopes are wooded and their runs stay open.
 * - **Woods** (`distantWoods`): past the square the trees were surveyed in, the engine grows its own distant forest
 *   to the tree cover the hill's package measured there. None inside it, so never on a run.
 * - **Snow**: `snowRuns` from the game's run field (`RunField`), one cell a metre.
 *
 * The game's types are taken by shape, so this file needs neither three.js nor the game. DOM-free and network-free.
 */

import type { PackageSpeciesId } from '@/pages/dev-forestry/forest'
import type { SceneCamera } from '@/lib/engines/sceneCamera'
import {
  cameraFromEyeTarget,
  toPackage,
  windowShapeProblem,
  type DistantWoods,
  type LiveSceneInput,
  type LiveTree,
  type LocalFrame,
  type SnowRuns,
  type WindowShape,
} from '@/lib/engines/liveScene'
import { finishSteps, inParts, type Steps } from '@/lib/engines/steps'

/** Each step of a window's making is a fraction of a millisecond: trees chosen, trees placed, cells of snow read. */
const TREES_SORTED_A_STEP = 16_384
const TREES_PLACED_A_STEP = 2048
const SNOW_CELLS_A_STEP = 32_768

/** A point on the hill's plane, metres: east, up, south. */
export type HillPoint = { x: number; y: number; z: number }

/** What of the game's `Hill` a live scene reads. */
export type RideHill = {
  terrain: { localWidth: number; localHeight: number; pixelSize: number }
  land: {
    elevationAt: (x: number, z: number) => number
    around: {
      x: number
      z: number
      spanM: number
      cellM: number
      /** Share of the ground under trees, 0 to 1, and their mean height in metres. */
      coverAt: (x: number, z: number) => number
      canopyAt: (x: number, z: number) => number
    } | null
  }
  /** The square the trees were surveyed in, when the hill has any. */
  meta: { trees?: { x: number; z: number; spanM: number } }
  projection: { toLngLat: (x: number, z: number) => { lon: number; lat: number } }
}

/** One of the hill's trees as the game reads it: `crownM` is the crown's radius. */
export type RideHillTree = { x: number; z: number; heightM: number; crownM: number }

/**
 * The game's run field (`world/runField.ts`): four values a cell, the groomed share second, then the way across; `x`
 * and `z` its first cell on the hill (0 for a field of the whole hill).
 */
export type RideRunField = { width: number; height: number; cellM: number; data: Float32Array; x?: number; z?: number }

/** How far past the hill's own grid the game blends it into the land round it (`SEAM_M` there). */
const SEAM_M = 60

/** A biogeoclimatic zone a rideable hill can stand in (`RideEntry.forest` in `hills.ts`). */
export type RideForestZone = 'SBS' | 'ICH'

/**
 * The near ground of one window reaches this far each way at most: a hill larger than that is drawn a window at a time,
 * the trees and the groomed snow of each window only.
 */
export const RIDE_WINDOW_HALF_M = 800

/** Past a window's fine ground one tree in this many stands for the rest, its crown as much wider as covers them. */
export const RIDE_FAR_TREES_EVERY = 4
/** The widest a tree standing for others is drawn, as a share of its height. */
const FAR_CROWN_MOST = 0.8

type SpeciesShare = readonly [PackageSpeciesId, number]
type SizeClass = { below: number; young?: true; species: readonly SpeciesShare[] }

/**
 * The species a hill's trees are drawn as, by height, for each forest a hill can name. The survey gives a tree's height
 * and place, not its species, so these are shares drawn by a fixed roll for each tree.
 *
 * `SBS`, the Sub-Boreal Spruce zone round Prince George: hybrid white spruce and subalpine fir lead, lodgepole pine
 * on drier ground, some Douglas-fir among the tallest on warm slopes, paper birch scattered (PGMaps' regional mix for
 * the area, `DEFAULT_SPECIES_MIX` in `forest.ts`: spruce 37%, fir 17%, aspen 21%, birch 13%, Douglas-fir 6%, pine
 * 6%). Two departures, both for a ski hill in winter: trembling aspen is left out, as the engines draw it in leaf,
 * and birch is held to a few in a hundred, as the ride's own picture draws it (bare). Short trees are regeneration
 * under the canopy, shade-tolerant fir and spruce, drawn young (crowns to the ground).
 */
export const RIDE_FORESTS: Record<RideForestZone, readonly SizeClass[]> = {
  SBS: [
    {
      below: 5,
      young: true,
      species: [
        ['fir', 0.6],
        ['spruce', 0.4],
      ],
    },
    {
      below: 15,
      species: [
        ['fir', 0.4],
        ['spruce', 0.4],
        ['pine', 0.12],
        ['birch', 0.08],
      ],
    },
    {
      below: Infinity,
      species: [
        ['spruce', 0.55],
        ['fir', 0.2],
        ['pine', 0.15],
        ['douglasFir', 0.05],
        ['birch', 0.05],
      ],
    },
  ],
  /*
   * `ICH`, the Interior Cedar–Hemlock zone of the Columbia Mountains (Revelstoke), as a reading of the zone, not
   * surveyed: western redcedar and western hemlock lead the tall forest, with Engelmann spruce and subalpine fir,
   * which take over towards the subalpine (ESSF) above, so they lead the short and young trees here; Douglas-fir and
   * western larch on warm slopes, birch a few in a hundred.
   */
  ICH: [
    {
      below: 5,
      young: true,
      species: [
        ['fir', 0.5],
        ['spruce', 0.3],
        ['hemlock', 0.2],
      ],
    },
    {
      below: 15,
      species: [
        ['fir', 0.3],
        ['spruce', 0.25],
        ['hemlock', 0.25],
        ['westernRedcedar', 0.15],
        ['birch', 0.05],
      ],
    },
    {
      below: Infinity,
      species: [
        ['westernRedcedar', 0.3],
        ['hemlock', 0.3],
        ['spruce', 0.2],
        ['fir', 0.1],
        ['douglasFir', 0.05],
        ['westernLarch', 0.03],
        ['birch', 0.02],
      ],
    },
  ],
}

/** A fixed roll 0 to 1 for a place on the hill: the same tree is the same species on every visit. */
function rollAt(x: number, z: number): number {
  let h = Math.imul(Math.round(x * 20) | 0, 0x9e3779b1) ^ Math.imul(Math.round(z * 20) | 0, 0x85ebca77)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** The species and form a tree of this height is drawn as, in a forest. */
export function treeSpecies(
  forest: RideForestZone,
  heightM: number,
  roll: number,
): { species: PackageSpeciesId; young: boolean } {
  const classes = RIDE_FORESTS[forest]
  const size = classes.find((entry) => heightM < entry.below) ?? classes[classes.length - 1]
  let left = roll
  for (const [species, share] of size.species) {
    left -= share
    if (left < 0) return { species, young: size.young === true }
  }
  return { species: size.species[size.species.length - 1][0], young: size.young === true }
}

/**
 * A large hill's trees for the window about `centre`: all of them in its fine ground, and past it an even share, each
 * with a crown as much wider. Which ones stand is fixed by their place, so no tree comes and goes but with the window.
 */
export function windowTrees(
  trees: readonly RideHillTree[],
  centre: { x: number; z: number },
  half: number,
  every = RIDE_FAR_TREES_EVERY,
): RideHillTree[] {
  return finishSteps(windowTreesSteps(trees, centre, half, every))
}

/** `windowTrees` a step at a time. */
export function* windowTreesSteps(
  trees: readonly RideHillTree[],
  centre: { x: number; z: number },
  half: number,
  every = RIDE_FAR_TREES_EVERY,
): Steps<RideHillTree[]> {
  const wider = Math.sqrt(every)
  const out: RideHillTree[] = []
  yield* inParts(trees.length, TREES_SORTED_A_STEP, (from, to) => {
    for (let i = from; i < to; i += 1) {
      const tree = trees[i]
      if (Math.abs(tree.x - centre.x) <= half && Math.abs(tree.z - centre.z) <= half) out.push(tree)
      else if (rollAt(tree.z, tree.x) * every < 1)
        out.push({
          ...tree,
          crownM: Math.max(tree.crownM, Math.min(tree.crownM * wider, (tree.heightM * FAR_CROWN_MOST) / 2)),
        })
    }
  })
  return out
}

/** Mean heights the distant woods are drawn at, metres: a stand for each, its species the forest's for that height. */
const WOODS_HEIGHTS = [4, 8, 12, 17, 23, 30]

/** The forest past the surveyed trees, from the tree cover of the land round the hill; none when it has neither. */
export function distantWoods(hill: RideHill, forest: RideForestZone, frame: LocalFrame): DistantWoods | undefined {
  const { around } = hill.land
  const surveyed = hill.meta.trees
  if (!around || !surveyed) return undefined
  const [east0, , south0] = frame.origin
  return {
    closureAt: (east, north) => {
      const x = east0 + east
      const z = south0 - north
      const listed =
        x >= surveyed.x && x <= surveyed.x + surveyed.spanM && z >= surveyed.z && z <= surveyed.z + surveyed.spanM
      return listed ? 0 : around.coverAt(x, z)
    },
    standAt: (east, north) => {
      const height = around.canopyAt(east0 + east, south0 - north)
      let best = 0
      for (let i = 1; i < WOODS_HEIGHTS.length; i += 1)
        if (Math.abs(WOODS_HEIGHTS[i] - height) < Math.abs(WOODS_HEIGHTS[best] - height)) best = i
      return best
    },
    stands: WOODS_HEIGHTS.map((heightMeters) => {
      const classes = RIDE_FORESTS[forest]
      const size = classes.find((entry) => heightMeters < entry.below) ?? classes[classes.length - 1]
      return {
        heightMeters,
        species: size.species.map(([species, share]) => ({ species, share })),
        source: 'regional' as const,
      }
    }),
  }
}

/** The package's frame on the hill: its origin at `centre` (east and south on the hill's plane), heights absolute. */
export function rideFrame(centre: { x: number; z: number }): LocalFrame {
  return { axes: ['east', 'up', 'south'], origin: [centre.x, 0, centre.z] }
}

/**
 * The ground for a hill: its own posts out past the hill and its seam, then the land round it to its edge, each
 * square about `centre` and on posts that fall on the hill's own. The near posts grow coarser if the whole would be
 * more than the engines take.
 */
export function rideWindowShape(hill: RideHill, centre: { x: number; z: number }): WindowShape {
  const { localWidth, localHeight, pixelSize } = hill.terrain
  const around = hill.land.around
  const farSpacing = around ? Math.max(around.cellM, pixelSize * 2) : 0
  const lattice = Math.max(pixelSize, farSpacing)
  const reachOfHill = Math.max(centre.x, localWidth - centre.x, centre.z, localHeight - centre.z) + SEAM_M
  const nearHalf = Math.ceil(Math.min(reachOfHill, RIDE_WINDOW_HALF_M) / lattice) * lattice
  const far =
    around && farSpacing
      ? (() => {
          const reach = Math.min(
            centre.x - around.x,
            around.x + around.spanM - centre.x,
            centre.z - around.z,
            around.z + around.spanM - centre.z,
          )
          const half = Math.floor(reach / farSpacing) * farSpacing
          return half > nearHalf ? { spacing: farSpacing, half } : undefined
        })()
      : undefined
  for (let spacing = pixelSize; ; spacing *= 2) {
    const shape: WindowShape = {
      near: { spacing, half: Math.ceil(nearHalf / spacing) * spacing },
      ...(far ? { far } : {}),
    }
    if (!windowShapeProblem(shape)) return shape
    if (spacing > 1000) throw new Error('This hill is too big for an engine’s ground.')
  }
}

/** The centre of the hill's one window: the hill grid's middle, on one of its posts. */
export function hillCentre(hill: RideHill): { x: number; z: number } {
  const { localWidth, localHeight, pixelSize } = hill.terrain
  return {
    x: Math.round(localWidth / 2 / pixelSize) * pixelSize,
    z: Math.round(localHeight / 2 / pixelSize) * pixelSize,
  }
}

/**
 * Where the groomer has been, in the package's frame: the run field read every `stepM` metres or so on its own cells
 * (no resampling), rows from the south. Off the runs `groomed` is 0 and `across` NaN.
 */
export function snowRunsOf(field: RideRunField, frame: LocalFrame, stepM = 1): SnowRuns {
  return finishSteps(snowRunsSteps(field, frame, stepM))
}

function* snowRunsSteps(field: RideRunField, frame: LocalFrame, stepM = 1): Steps<SnowRuns> {
  const step = Math.max(1, Math.round(stepM / field.cellM))
  const columns = Math.floor((field.width - 1) / step) + 1
  const rows = Math.floor((field.height - 1) / step) + 1
  const lastRow = (rows - 1) * step
  const groomed = new Float32Array(columns * rows)
  const across = new Float32Array(columns * rows)
  yield* inParts(rows, Math.ceil(SNOW_CELLS_A_STEP / columns), (from, to) => {
    for (let j = from; j < to; j += 1) {
      const r = lastRow - j * step
      for (let i = 0; i < columns; i += 1) {
        const k = (r * field.width + i * step) * 4
        const share = field.data[k + 1]
        groomed[j * columns + i] = share
        if (share > 0) {
          // The way across, on the hill's plane (east, south), as a bearing.
          const bearing = (Math.atan2(field.data[k + 2], -field.data[k + 3]) * 180) / Math.PI
          across[j * columns + i] = (bearing + 360) % 360
        } else across[j * columns + i] = Number.NaN
      }
    }
  })
  const [west, south] = toPackage(frame, [field.x ?? 0, 0, (field.z ?? 0) + lastRow * field.cellM])
  return { west, south, spacing: step * field.cellM, columns, rows, groomed, across }
}

/** The scene's start camera: `view` when the ride has one, else from above the hill's lower edge looking up it. */
export function rideStartCamera(
  hill: RideHill,
  frame: LocalFrame,
  verticalFovDegrees: number,
  view?: { eye: HillPoint; target: HillPoint } | null,
): SceneCamera {
  const centre = { x: frame.origin[0], z: frame.origin[2] }
  const eye = view?.eye ?? {
    x: centre.x,
    y: hill.land.elevationAt(centre.x, hill.terrain.localHeight) + 60,
    z: hill.terrain.localHeight + 120,
  }
  const target = view?.target ?? { x: centre.x, y: hill.land.elevationAt(centre.x, centre.z), z: centre.z }
  const { position, bearingDegrees, pitchDegrees } = cameraFromEyeTarget(
    toPackage(frame, [eye.x, eye.y, eye.z]),
    toPackage(frame, [target.x, target.y, target.z]),
    verticalFovDegrees,
  )
  return { position, bearingDegrees, pitchDegrees, verticalFovDegrees, rollDegrees: 0 }
}

/** Everything `buildLiveScene` needs for a hill's window about `centre`. */
export function rideSceneInput(window: RideSceneWindow): RideSceneInput {
  return finishSteps(rideSceneInputSteps(window))
}

export type RideSceneInput = Omit<LiveSceneInput, 'environment' | 'createdAt'> & { frame: LocalFrame }

export type RideSceneWindow = {
  hill: RideHill
  field: RideRunField
  /** The hill's trees clear of its runs and lifts, as found (`clearTrees`); a large hill's, `windowTrees`. */
  trees: readonly RideHillTree[]
  forest: RideForestZone
  centre?: { x: number; z: number }
  verticalFovDegrees: number
  view?: { eye: HillPoint; target: HillPoint } | null
}

/** `rideSceneInput` a step at a time. */
export function* rideSceneInputSteps({
  hill,
  field,
  trees,
  forest,
  centre = hillCentre(hill),
  verticalFovDegrees,
  view,
}: RideSceneWindow): Steps<RideSceneInput> {
  const frame = rideFrame(centre)
  const { lon, lat } = hill.projection.toLngLat(centre.x, centre.z)
  const liveTrees: LiveTree[] = []
  yield* inParts(trees.length, TREES_PLACED_A_STEP, (from, to) => {
    for (let i = from; i < to; i += 1) {
      const tree = trees[i]
      const { species, young } = treeSpecies(forest, tree.heightM, rollAt(tree.x, tree.z))
      liveTrees.push({
        east: tree.x - centre.x,
        north: centre.z - tree.z,
        foot: hill.land.elevationAt(tree.x, tree.z),
        height: tree.heightM,
        crownWidth: tree.crownM * 2,
        species,
        ...(young ? { form: 'young' as const } : {}),
      })
    }
  })
  yield
  const snowRuns = yield* snowRunsSteps(field, frame)
  return {
    frame,
    origin: { lng: lon, lat },
    shape: rideWindowShape(hill, centre),
    groundAt: (east, north) => hill.land.elevationAt(centre.x + east, centre.z - north),
    trees: liveTrees,
    treeSource: 'measured',
    woods: distantWoods(hill, forest, frame),
    snowRuns,
    camera: rideStartCamera(hill, frame, verticalFovDegrees, view),
    notes: [
      'The hill’s own ground near, the land round it beyond; the hill grid’s north taken as true north.',
      'Trees as the survey found them, clear of the runs and lifts; species drawn by height, not surveyed.',
      'Run widths, jumps and rails are the game’s, not surveyed.',
    ],
  }
}
