/**
 * The scene package: the renderer-neutral file the road view writes for another engine to draw, and what every page
 * hands an engine as its scene (`docs/engine-live-scenes.md`; the road view's contract in `docs/forestry-visual-quality.md`,
 * **The scene for other renderers**). This is the wire format only: its types, its fixed field lists, reading one back
 * (`parseScenePackage`) and sampling its ground (`packageHeightAt`). Building one from the road view's forest is the
 * road view's (`buildScenePackage`, `src/pages/dev-forestry/scenePackage.ts`); from plain inputs, `buildLiveScene`
 * (`liveScene.ts`).
 *
 * Coordinates are local metres east (`x`), north (`y`) and up (`z`) from an origin on the ground under the eye, so a
 * renderer never sees longitude and latitude. Heights are absolute metres (the terrain's own datum). Display only:
 * nothing here is an analysis input. DOM-free and network-free.
 */

import type { EngineEnvironment } from './environment'
import type { PackageSpeciesId } from './packageSpecies'
import { checkSceneCamera, type SceneCamera } from './sceneCamera'

export const SCENE_PACKAGE_FORMAT = 'pgmaps-forest-scene'
export const SCENE_PACKAGE_VERSION = 1

/** Fields of one tree record in `trees.data`, in order. `species` is an index into `trees.species`. */
export { SCENE_TREE_FIELDS } from './sceneComponents'
/** Fields of one debris pile in `debris.data`: base position and footprint across, metres. */
export const SCENE_DEBRIS_FIELDS = ['x', 'y', 'z', 'footprint'] as const
/**
 * Fields of one treated stem in `treated.data` (a stand prescription's stumps, felled trees, logs and
 * snags): base position, metres; `kind` an index into `treated.kinds`; length along the stem and its
 * diameter, metres; `heading` the way a lying stem points, degrees from north (0 for a standing one).
 */
export const SCENE_TREATED_FIELDS = ['x', 'y', 'z', 'kind', 'length', 'diameter', 'heading'] as const
export const SCENE_TREATED_KINDS = ['stump', 'felled', 'log', 'snag'] as const

export type ScenePackage = {
  format: typeof SCENE_PACKAGE_FORMAT
  version: typeof SCENE_PACKAGE_VERSION
  createdAt: string
  /** The local frame's origin: the ground under the eye. */
  origin: { lng: number; lat: number; elevationMeters: number }
  frame: 'local metres: x east, y north, z up; heights absolute'
  terrain: {
    /** South-west corner of the grid, local metres. */
    west: number
    south: number
    spacing: number
    columns: number
    rows: number
    /** Row-major from the south row, west to east; null where the source has no value. */
    heights: Array<number | null>
    /**
     * Crown closure at each post, 0–1, row-major like `heights`: the share of the ground under tree crowns, from
     * the stand the post falls in (VRI crown closure, else the regional stand), 0 on cut, non-treed and water
     * ground, null where unknown. Lets an engine draw the forest as a closed canopy past the stems it draws one by
     * one, and open ground as open. Absent from older packages.
     */
    canopy?: Array<number | null>
    /** Resolved stand height/composition and source, including beyond the explicit stem radius. */
    stand?: SceneStandGrid
    /**
     * Natural ground cover at each post, row-major like `heights` (`SCENE_COVER`): what the ground is where the
     * forest is not closed, from VRI's BC Land Cover Classification and the slope, so bluffs, rock, grass and shrub
     * openings read as they do in the reference renders. 0 forest, 1 sparse forest (open canopy over grass/rock),
     * 2 shrub, 3 herb/grass, 4 rock or exposed soil (VRI non-vegetated, a bluff steeper than about 45°, or rock
     * showing through a stand: see below), 5 water, 6 cut ground (an opening), 7 burnt (a recent wildfire: standing
     * dead snags over herb and shrub regrowth, the fire's year in `burntYear`); null unknown. Absent from older
     * packages; 7 is absent from packages written before it.
     *
     * Read in this order (`coverOnGrid`): no height → null; the sea (posts at or below 0 m reaching the grid's edge
     * or 3 ha or more) and the basemap's water → 5; an entry in `openings` → 6 (its age in `openings[].ageYears`);
     * VRI water → 5; the grid's own slope past 45° → 4, under any VRI polygon (a bluff in a treed polygon); else the
     * VRI rank-1 polygon's BCLCS (treed: 1 at level 5 `SP` or crown closure under 26 %, else 0; non-vegetated land:
     * 4; vegetated non-treed: 2 at level 4 `ST`/`SL`, else 3); a coastal treed polygon whose non-vegetated cover
     * components (`NON_VEG_COVER_TYPE_n`) record 10 % or more of bedrock, talus or blockfield → 4 over the whole
     * polygon, with its stand still standing (`canopy` keeps the stand's closure: draw pale rock ground between the
     * crowns, as the reference renders do; VRI does not say where in the polygon the rock lies); ground the inventory
     * read reached with no open-ground polygon → 0; ground it did not reach → null, never forest. Last, a post that
     * came out 0 or 1 inside a BC Wildfire Service perimeter from the 20 seasons up to the assessment year → 7 (a
     * perimeter's unburnt islands are not mapped, so this is an upper bound). Slope is read at the grid's own spacing, so a
     * coarse grid (60 m and wider) smooths most bluffs below 45°. Stems in `trees` are not thinned by slope, rock or
     * fire: the road view grows them on a bluff and in a burn, and `canopy` keeps their closure there (on burnt
     * posts, the pre-fire stand's: a guide to snag density). `notes` says where the inventory and fire reads stopped.
     */
    cover?: Array<number | null>
    /**
     * The fire season at each burnt post (cover 7), row-major like `heights`, null elsewhere; `fires` gives each
     * season's years since the fire at the scene's assessment year. An engine draws snags thinning and regrowth
     * rising with those years (herb and shrub in the first years, young conifers by 10–20). Present only when some
     * post on the grid burnt.
     */
    burntYear?: Array<number | null>
  }
  /**
   * Optional coarser terrain past `terrain`, out to the skyline (a capture's scene), the same layout. Engines draw it
   * where `terrain` has no posts, in place of ground of their own invention; null posts are unknown there too.
   */
  farTerrain?: ScenePackage['terrain']
  /**
   * Optional coarsest terrain past `farTerrain`, out to the farthest skyline the capture's frames show (a capture's
   * scene, when that skyline stands past `farTerrain`; at most 60 km, `captureTerrain`). The same layout, one square
   * grid centred on the origin covering the inner grids too. Engines draw it where neither `terrain` nor
   * `farTerrain` has posts, in place of ground of their own invention. Unlike the inner grids its heights already
   * carry the earth's curvature for an eye at the origin: each post is `z − d² / (2R) × (1 − k)`, with `d` its
   * horizontal distance from the origin and `R` and `k` in `earthCurvature`, so an engine drawing a flat frame shows
   * a ridge 30 km off about 60 m lower, as it stands from the eye. Draw it as given; do not drop it again, and do
   * not drop `terrain` or `farTerrain` (the step this leaves at `farTerrain`'s edge is the drop there, about 15 m at
   * 15 km). The camera's far plane must reach its corners (the half-width × √2).
   */
  skylineTerrain?: ScenePackage['terrain'] & { earthCurvature: { earthRadiusMeters: number; refraction: number } }
  trees: {
    fields: readonly string[]
    species: PackageSpeciesId[]
    count: number
    data: number[]
    ids?: string[]
  }
  /** How each species is drawn here, so a renderer can build a matching model. */
  species: Record<string, { label: string; crownRatio: number; crownBase: number; broadleaf: boolean }>
  /**
   * Each species' own detailed model (`detailedTreeMesh`), the one the road view draws when it stops, so another
   * renderer can draw the same trees and not only the same positions. Unit height and unit crown width: scale x
   * and y (across) by a stem's crown width and z by its height. Non-indexed triangles in the package frame (z up);
   * `bark` is 1 on wood, 0 on foliage. Our own geometry: no third-party asset to license.
   */
  models?: Record<string, { positions: number[]; normals: number[]; bark: number[] }>
  /**
   * Cut ground. `ageYears`: years from harvest to the assessment (or view) date, null when the record has no date;
   * an engine greens the ground up with age (slash and soil at 0–2, shrubs and seedlings by 5, a young stand by
   * 15–20). `retainedShare`: the share of the stand left standing in it as dispersed trees, 0–1 (the stems are in
   * `trees` already; this says how thick to expect them). Reserves and wildlife tree patches inside a block are not
   * cut ground: their stems stand, and they are cut out of these rings.
   */
  openings: Array<{
    kind: 'harvested'
    rings: Array<Array<[number, number]>>
    ageYears?: number | null
    retainedShare?: number | null
  }>
  debris: { fields: typeof SCENE_DEBRIS_FIELDS; count: number; data: number[] }
  /**
   * What stand prescriptions leave of the trees they take, within the tree radius: stumps, felled trees
   * with their crowns, limbed logs and snags (`stand/prescribedCells.ts`). Absent when no block has a
   * prescription, and from packages written before prescriptions; an engine that ignores it still
   * draws the right standing trees, which are in `trees`.
   */
  treated?: {
    fields: typeof SCENE_TREATED_FIELDS
    kinds: typeof SCENE_TREATED_KINDS
    count: number
    data: number[]
  }
  roadScars: Array<{ kind: 'cut' | 'fill'; ring: Array<[number, number]> }>
  /**
   * Lakes and rivers cut to the terrain grid, one entry per polygon: the outer ring first, then holes. The surface
   * is drawn at `elevationMeters`, the lowest ground under the outer ring (null where the terrain has none there).
   * Absent from packages written before water was added.
   *
   * Entries with `sea: true` are the sea, which the basemap's water leaves out: the posts at or below 0 m that reach
   * the grid's edge or cover 3 ha (`seaOnGrid`), outlined by marching squares at 0 m and simplified to half a post
   * spacing, at `elevationMeters` 0. Those from `terrain` lie on it; those from `farTerrain` lie on it outside
   * `terrain`'s square, so the two never overlap. Land drawn above 0 m hides the sea's edge, so the outline may run
   * a little under the shore. `skylineTerrain` adds none (its heights carry the curvature drop, which a flat sea
   * cannot): its sea is its posts with `cover` 5.
   */
  water?: Array<{ rings: Array<Array<[number, number]>>; elevationMeters: number | null; sea?: true }>
  camera: SceneCamera
  /** Resolved site clock and UTC instant, frozen when written; absent in older packages. */
  environment?: EngineEnvironment
  /**
   * The wildfires behind cover 7 on any grid (BC Wildfire Service perimeters), latest first: the fire number, season
   * (`terrain.burntYear`'s value), years from it to the assessment year (0 for this season's fire), and size in
   * hectares. Absent when no post burnt.
   */
  fires?: Array<{ fireNumber: string | null; year: number; yearsSinceFire: number; sizeHectares: number | null }>
  /** How far out the trees go, metres; the terrain reaches further. */
  treeRadiusMeters: number
  /**
   * A capture's package only: the bearings its frames span, [from, to] in degrees clockwise from north from the eye
   * (`to` may pass 360), so an engine that lists `capture-bearings-v1` builds its far forest there alone (with its own
   * margin). Sent only to such an engine (`sceneForEngine`); never on the road view's live package, which turns.
   */
  captureBearings?: [number, number]
  /** Live previews use an overlapping window of tree tiles in this package's fixed coordinate frame. */
  liveTreeTiles?: { generation: number; size: number; route?: Array<[east: number, north: number]> }
  notes: string[]
}

export type SceneStandRecord = {
  heightMeters: number
  species: Array<{ species: string; share: number; heightMeters?: number }>
  source: 'regional' | 'inventory' | 'imported'
}
export type SceneStandGrid = { cells: number[]; records: SceneStandRecord[] }

/** The optional palette is external file data too: reject invalid references before an adapter samples it. */
export function validStandGrid(value: unknown, posts: number): value is SceneStandGrid {
  const grid = value as Partial<SceneStandGrid> | null
  if (!grid || !Array.isArray(grid.cells) || grid.cells.length !== posts || !Array.isArray(grid.records)) return false
  const records = grid.records
  if (grid.cells.some((slot) => !Number.isInteger(slot) || slot < -1 || slot >= records.length)) return false
  return records.every((record) => {
    if (
      !record ||
      !Number.isFinite(record.heightMeters) ||
      record.heightMeters <= 0 ||
      !['regional', 'inventory', 'imported'].includes(record.source) ||
      !Array.isArray(record.species)
    )
      return false
    return (
      record.species.length > 0 &&
      record.species.every(
        (entry) =>
          typeof entry.species === 'string' &&
          entry.species.length > 0 &&
          Number.isFinite(entry.share) &&
          entry.share >= 0 &&
          (entry.heightMeters === undefined || (Number.isFinite(entry.heightMeters) && entry.heightMeters > 0)),
      ) &&
      record.species.reduce((sum, entry) => sum + entry.share, 0) > 0
    )
  })
}

/**
 * Reads a package back, refusing anything that is not one: the adapters read
 * through this, so a malformed file fails with a reason rather than a blank
 * render.
 */
export function parseScenePackage(raw: unknown): ScenePackage {
  const value = raw as Partial<ScenePackage> | null
  if (!value || value.format !== SCENE_PACKAGE_FORMAT) throw new Error('Not a PGMaps forest scene package.')
  if (value.version !== SCENE_PACKAGE_VERSION)
    throw new Error(`Scene package version ${String(value.version)}; this reader knows ${SCENE_PACKAGE_VERSION}.`)
  const terrain = value.terrain
  if (!terrain || terrain.heights?.length !== terrain.columns * terrain.rows)
    throw new Error('The scene package terrain grid does not match its size.')
  const trees = value.trees
  if (
    !trees ||
    !Array.isArray(trees.fields) ||
    trees.fields.length < 7 ||
    !['x', 'y', 'z', 'species', 'height', 'crownWidth', 'tone'].every((field, i) => trees.fields[i] === field) ||
    trees.data?.length !== trees.count * trees.fields.length ||
    (trees.ids !== undefined &&
      (!Array.isArray(trees.ids) || trees.ids.length !== trees.count || trees.ids.some((id) => typeof id !== 'string')))
  )
    throw new Error('The scene package tree list does not match its count.')
  for (const grid of [value.terrain, value.farTerrain, value.skylineTerrain]) {
    if (!grid?.stand) continue
    if (!validStandGrid(grid.stand, grid.columns * grid.rows))
      throw new Error('The scene package stand grid does not match its palette.')
  }
  if (!value.camera || value.camera.position?.length !== 3) throw new Error('The scene package has no camera.')
  checkSceneCamera(value.camera)
  return value as ScenePackage
}

/** A package's terrain height at a local position, bilinear; NaN outside the grid or on a gap. */
export function packageHeightAt(scene: Pick<ScenePackage, 'terrain'>, x: number, y: number): number {
  const { west, south, spacing, columns, rows, heights } = scene.terrain
  const gx = (x - west) / spacing
  const gy = (y - south) / spacing
  if (gx < 0 || gy < 0 || gx > columns - 1 || gy > rows - 1) return NaN
  const x0 = Math.min(columns - 2, Math.floor(gx))
  const y0 = Math.min(rows - 2, Math.floor(gy))
  const fx = gx - x0
  const fy = gy - y0
  const at = (cx: number, cy: number) => heights[cy * columns + cx] ?? NaN
  return (
    at(x0, y0) * (1 - fx) * (1 - fy) +
    at(x0 + 1, y0) * fx * (1 - fy) +
    at(x0, y0 + 1) * (1 - fx) * fy +
    at(x0 + 1, y0 + 1) * fx * fy
  )
}
