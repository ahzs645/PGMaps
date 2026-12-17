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
 *   hill's forest (`RIDE_FORESTS`). No crown closure: the engine grows no trees of its own on the runs.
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
  type LiveSceneInput,
  type LiveTree,
  type LocalFrame,
  type SnowRuns,
  type WindowShape,
} from '@/lib/engines/liveScene'

/** A point on the hill's plane, metres: east, up, south. */
export type HillPoint = { x: number; y: number; z: number }

/** What of the game's `Hill` a live scene reads. */
export type RideHill = {
  terrain: { localWidth: number; localHeight: number; pixelSize: number }
  land: {
    elevationAt: (x: number, z: number) => number
    around: { x: number; z: number; spanM: number; cellM: number } | null
  }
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
  const step = Math.max(1, Math.round(stepM / field.cellM))
  const columns = Math.floor((field.width - 1) / step) + 1
  const rows = Math.floor((field.height - 1) / step) + 1
  const lastRow = (rows - 1) * step
  const groomed = new Float32Array(columns * rows)
  const across = new Float32Array(columns * rows)
  for (let j = 0; j < rows; j += 1) {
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
export function rideSceneInput({
  hill,
  field,
  trees,
  forest,
  centre = hillCentre(hill),
  verticalFovDegrees,
  view,
}: {
  hill: RideHill
  field: RideRunField
  /** The hill's trees clear of its runs and lifts, as found (`clearTrees`). */
  trees: readonly RideHillTree[]
  forest: RideForestZone
  centre?: { x: number; z: number }
  verticalFovDegrees: number
  view?: { eye: HillPoint; target: HillPoint } | null
}): Omit<LiveSceneInput, 'environment' | 'createdAt'> & { frame: LocalFrame } {
  const frame = rideFrame(centre)
  const { lon, lat } = hill.projection.toLngLat(centre.x, centre.z)
  const liveTrees: LiveTree[] = trees.map((tree) => {
    const { species, young } = treeSpecies(forest, tree.heightM, rollAt(tree.x, tree.z))
    return {
      east: tree.x - centre.x,
      north: centre.z - tree.z,
      foot: hill.land.elevationAt(tree.x, tree.z),
      height: tree.heightM,
      crownWidth: tree.crownM * 2,
      species,
      ...(young ? { form: 'young' as const } : {}),
    }
  })
  return {
    frame,
    origin: { lng: lon, lat },
    shape: rideWindowShape(hill, centre),
    groundAt: (east, north) => hill.land.elevationAt(centre.x + east, centre.z - north),
    trees: liveTrees,
    treeSource: 'measured',
    snowRuns: snowRunsOf(field, frame),
    camera: rideStartCamera(hill, frame, verticalFovDegrees, view),
    notes: [
      'The hill’s own ground near, the land round it beyond; the hill grid’s north taken as true north.',
      'Trees as the survey found them, clear of the runs and lifts; species drawn by height, not surveyed.',
      'Run widths, jumps and rails are the game’s, not surveyed.',
    ],
  }
}
