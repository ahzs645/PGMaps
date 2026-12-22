/**
 * Standing timber, as geometry.
 *
 * The map answers the question in percentages; this answers it the way a person
 * checks it, by standing on the road and looking. A cutblock read as a coloured
 * polygon on a hillside is an abstraction — a cutblock read as the gap where the
 * trees stop is the thing the objective is actually about.
 *
 * So the trees are not decoration. They are placed on the ground the stand
 * covers and removed from the ground the block takes, which makes the opening
 * visible as an opening. Where the province has surveyed the ground, they are
 * the species and height it recorded; elsewhere they fall back to a regional
 * mix, and the page says which. Everything here is our own geometry, drawn over
 * MapLibre's terrain.
 */

import { distanceToPolygon } from './landformCandidates'
import { pointInPolygon, preparePolygons, type PolygonGeometry } from './visibility'
import type { TargetPolygon } from './types'

/**
 * The species a BC interior stand is actually made of. Western hemlock, black spruce and black
 * cottonwood were added on 15 November 2026 from a VRI tally of both sample scenes (rank 1, by
 * area): hemlock is 16% of the treed cover round Purden Lake and leads 17% of its stands, black
 * spruce 4% and cottonwood 1–3%; until then they drew as subalpine fir, interior spruce and aspen.
 */
export type TreeSpeciesId =
  | 'pine'
  | 'spruce'
  | 'fir'
  | 'douglasFir'
  | 'aspen'
  | 'birch'
  | 'hemlock'
  | 'blackSpruce'
  | 'cottonwood'
  | 'westernRedcedar'
  | 'westernLarch'
  | 'ponderosaPine'
  | 'sitkaSpruce'
  | 'yellowCedar'
  | 'redAlder'
  | 'bigleafMaple'
  | 'garryOak'

/**
 * In the order they were added: each drawing's seed is keyed to its place here, so a new species
 * goes on the end or every drawing after it changes.
 */
export const TREE_SPECIES_IDS: TreeSpeciesId[] = [
  'pine',
  'spruce',
  'fir',
  'douglasFir',
  'aspen',
  'birch',
  'hemlock',
  'blackSpruce',
  'cottonwood',
  'westernRedcedar',
  'westernLarch',
  'ponderosaPine',
  'sitkaSpruce',
  'yellowCedar',
  'redAlder',
  'bigleafMaple',
  'garryOak',
]

/** Broadleaves draw as a rounded crown on a pale stem rather than as tiers. */
export const isBroadleaf = (species: TreeSpeciesId) =>
  species === 'aspen' ||
  species === 'birch' ||
  species === 'cottonwood' ||
  species === 'redAlder' ||
  species === 'bigleafMaple' ||
  species === 'garryOak'

/** Species order is stable across native drawings and component-aware scene consumers. */
export type PackageSpeciesId = TreeSpeciesId
export const PACKAGE_SPECIES_IDS: PackageSpeciesId[] = [...TREE_SPECIES_IDS]
export function packageSpecies(species: TreeSpeciesId): PackageSpeciesId {
  return species
}

/**
 * How a stem is drawn where its species' mature drawing is the wrong shape. Display only.
 *
 * - `young`: a conifer in a stand shorter than `CANOPY_CLOSES_AT_METERS`. Before the canopy
 *   closes nothing has shaded the lower branches out, so the crown runs to the ground; the
 *   mature drawing shrunk to 5 m stood a regenerating opening on bare stems.
 * - `shrub`: a tall-shrub thicket's stem (alder, willow): several stems from the ground under one
 *   rounded mass, not a small tree with a bole.
 */
export type TreeForm = 'young' | 'shrub'

/** A row of the tree atlases and one detailed mesh: a species, its young form, or the shrub. */
export type ConiferSpeciesId = Exclude<
  TreeSpeciesId,
  'aspen' | 'birch' | 'cottonwood' | 'redAlder' | 'bigleafMaple' | 'garryOak'
>
export type TreeDrawingId = TreeSpeciesId | `${ConiferSpeciesId}Young` | 'shrub'

/** Every drawing, species first in `TREE_SPECIES_IDS` order so their rows and seeds do not move. */
export const TREE_DRAWING_IDS: TreeDrawingId[] = [
  ...TREE_SPECIES_IDS,
  ...TREE_SPECIES_IDS.filter((species): species is ConiferSpeciesId => !isBroadleaf(species)).map(
    (species): TreeDrawingId => `${species}Young`,
  ),
  'shrub',
]

/**
 * Original 16 drawing seed slots, preserved so adding new species never moves an existing
 * drawing's silhouette, mesh or baked-card random stream.
 */
const PINNED_DRAWING_SEEDS: Partial<Record<TreeDrawingId, number>> = {
  pine: 0,
  spruce: 1,
  fir: 2,
  douglasFir: 3,
  aspen: 4,
  birch: 5,
  hemlock: 6,
  blackSpruce: 7,
  cottonwood: 8,
  pineYoung: 9,
  spruceYoung: 10,
  firYoung: 11,
  douglasFirYoung: 12,
  hemlockYoung: 13,
  blackSpruceYoung: 14,
  shrub: 15,
}

/** Stable seed index per drawing: original 16 stay 0–15, newer drawings follow deterministically. */
export function drawingSeedIndex(drawing: TreeDrawingId): number {
  const pinned = PINNED_DRAWING_SEEDS[drawing]
  if (pinned !== undefined) return pinned
  const extra = TREE_DRAWING_IDS.filter((id) => PINNED_DRAWING_SEEDS[id] === undefined)
  const offset = extra.indexOf(drawing)
  return 16 + (offset >= 0 ? offset : TREE_DRAWING_IDS.indexOf(drawing))
}

/** The drawing a stem takes. A broadleaf has no young form: its crown is rounded at any height. */
export function treeDrawing(species: TreeSpeciesId, form?: TreeForm | null): TreeDrawingId {
  if (form === 'shrub') return 'shrub'
  if (form === 'young' && !isBroadleaf(species)) return `${species as ConiferSpeciesId}Young`
  return species
}

/** The species a drawing is of (`shrub` is drawn in aspen's place, as the thicket was before). */
export function drawingSpecies(drawing: TreeDrawingId): TreeSpeciesId {
  if (drawing === 'shrub') return 'aspen'
  return (drawing.endsWith('Young') ? drawing.slice(0, -5) : drawing) as TreeSpeciesId
}

/** Drawn silhouettes per species, so a stand is not one tree repeated. */
export const VARIANTS_PER_SPECIES = 4

/**
 * Leading species of mature stands around Prince George, by area, from the
 * province's VRI (rank 1, treed, 60+ years and 15+ m, a 0.6° × 0.35° box on
 * the city, queried September 2026): interior spruce 37%, trembling aspen 19%
 * and cottonwood 4%, subalpine fir 17% and Douglas-fir 6%, paper birch 13%.
 * Lodgepole pine barely leads a mature stand here any more — the beetle took
 * it — so it is kept only as a trace. A drawn mix, not a cruise: it changes how
 * the stand reads, not any number.
 */
export const DEFAULT_SPECIES_MIX: ReadonlyArray<{ species: TreeSpeciesId; share: number }> = [
  { species: 'spruce', share: 0.37 },
  { species: 'fir', share: 0.17 },
  { species: 'douglasFir', share: 0.06 },
  { species: 'aspen', share: 0.21 },
  { species: 'birch', share: 0.13 },
  { species: 'pine', share: 0.06 },
]

/**
 * A mature stand around Prince George when the inventory says nothing about
 * the ground under a stem. Medians of the same VRI query: 426 live stems/ha
 * region-wide, 548 beside the sample valley road and 664 on Tabor Mountain's
 * west face; crown closure 45–50%; height 21–26 m. 550 stems/ha, 45% and 25 m
 * sit inside all three.
 */
export const REGIONAL_STAND = { stemsPerHa: 550, crownClosurePercent: 45, heightMeters: 25 } as const

/**
 * Crown width over tree height, by species, as drawn in a silhouette. A stem's
 * actual crown width is set by its stand's crown closure (see `placeTrees`);
 * these say how the species differ from each other within it, and are drawn
 * near what that closure gives — 45% at 550 stems/ha is a 3.7 m crown on a
 * 25 m stand, 0.15 — so a near card is not squeezed into a column.
 */
export const SPECIES_CROWN_RATIO: Record<TreeSpeciesId, number> = {
  pine: 0.14,
  spruce: 0.17,
  fir: 0.12,
  // Interior Douglas-fir carries long, level limbs on an open, irregular crown:
  // the broadest conifer of the five from a road.
  douglasFir: 0.2,
  aspen: 0.22,
  birch: 0.2,
  // Western hemlock: a little broader and softer than a spruce, on fine drooping sprays.
  hemlock: 0.19,
  // Black spruce: a thin column, the narrowest tree here.
  blackSpruce: 0.09,
  // Black cottonwood: the broadest, an open crown on heavy rising limbs.
  cottonwood: 0.24,
  // Western redcedar: wide buttressed coastal/wet-belt cone on sweeping boughs.
  westernRedcedar: 0.21,
  // Western larch: tall, straight, airy conifer with a high clear bole.
  westernLarch: 0.14,
  // Ponderosa pine: broader, flatter-topped dry-interior pine on thick orange-red bark.
  ponderosaPine: 0.18,
  // Sitka spruce: massive coastal spire, broader and stiffer than interior spruce.
  sitkaSpruce: 0.21,
  // Yellow-cedar: narrow subalpine/coastal spire with weeping vertical foliage curtains.
  yellowCedar: 0.15,
  // Red alder: slender coastal deciduous along roadsides and riparian edges.
  redAlder: 0.22,
  // Bigleaf maple: broad, heavy, wide-spreading coastal broadleaf dome.
  bigleafMaple: 0.27,
  // Garry oak: stout, crooked, billowing crown of southern Vancouver Island and the Gulf Islands.
  garryOak: 0.26,
}

/** The share-weighted mean crown ratio of a mix, so its species' widths average to the stand's. */
function meanCrownRatio(mix: ReadonlyArray<{ species: TreeSpeciesId; share: number }>): number {
  const total = mix.reduce((sum, entry) => sum + Math.max(0, entry.share), 0)
  if (!(total > 0)) return SPECIES_CROWN_RATIO.spruce
  return mix.reduce((sum, entry) => sum + Math.max(0, entry.share) * SPECIES_CROWN_RATIO[entry.species], 0) / total
}

/**
 * Stems are drawn at `standHeight × U(0.55, 1.3)` and a crown scales with its
 * stem, so crown area averages E[(0.55 + 0.75U)²] = 0.9025 of the stand-height
 * crown's. Widening by 1/√0.9025 puts the mean area back where closure wants it.
 */
const HEIGHT_SPREAD_WIDTH = 1 / Math.sqrt(0.9025)

/**
 * `crownWidthForClosure` assumes crowns fall at random. Drawn stems sit on a
 * jittered grid and overlap less, so the same crowns close more of the ground:
 * measured on a 0.5 m raster, 45% asked for drew as 53%. This shrinks crown
 * area until the drawn closure is the one asked for (see the raster test in
 * `forest.test.ts`).
 */
export const GRID_CROWN_AREA = 0.8

/**
 * A stand closes its canopy as it grows. Regeneration the inventory gives no
 * closure for is not drawn at a mature stand's, which would give 1.5 m
 * seedlings 3.6 m crowns: closure is taken to rise with height to the
 * regional value at this height.
 */
export const CANOPY_CLOSES_AT_METERS = 12

/**
 * A drawn crown is at most this many times its tree's height wide. Past it a
 * card stops reading as vegetation: without the cap, a coarse far band of
 * young stems drew 100 m strips a metre tall.
 */
const MAX_CROWN_TO_HEIGHT = 4

/**
 * Crown diameter that gives a stand its recorded crown closure, drawn at a
 * given stem density. Crowns placed at random overlap, so closure follows
 * 1 − exp(−N·a) (N stems per m², a one crown's area) rather than N·a: 45%
 * closure at 550 stems/ha is a 3.7 m crown, which is what a 25 m interior
 * spruce carries. At a coarse far spacing the same closure needs a crown far
 * wider than a tree — one drawn stem there stands for a clump.
 */
export function crownWidthForClosure(crownClosurePercent: number, stemsPerSquareMeter: number): number {
  const closure = Math.min(0.9, Math.max(0.05, crownClosurePercent / 100))
  if (!(stemsPerSquareMeter > 0)) return 0
  return 2 * Math.sqrt(-Math.log(1 - closure) / (Math.PI * stemsPerSquareMeter))
}

export type TreeInstance = {
  /** Regional preview model when the inventory identifies a more specific taxon. */
  inventoryModel?: string
  /** Stable geographic or imported source identity; independent of array order and harvest. */
  id?: string
  /** Supplied diameter, centimetres, where known; absent is not a measured zero. */
  dbhCm?: number
  /** Recorded stems represented by this drawn stem (one for an individual imported tree). */
  expansion?: number
  /** Provenance of the drawing record, not a claim that its generated shape was measured. */
  source?: 'regional' | 'inventory' | 'imported'
  lng: number
  lat: number
  /** Ground elevation at the stem, in metres. Filled by the caller from the terrain. */
  elevationMeters: number
  heightMeters: number
  /** Crown width relative to height — a fir is narrow, an aspen broad. */
  slenderness: number
  /** 0–1, varies the crown colour so a stand does not read as one flat green. */
  tone: number
  species: TreeSpeciesId
  /** Which drawn silhouette of that species this stem uses. */
  variant: number
  /** Display only: the young or shrub drawing in place of the species' mature one (`TreeForm`). */
  form?: TreeForm
  /**
   * Display only, far bands: the ground's rise per metre to the east and to the north under the
   * stem, so a distant card is lit by the hill it stands on and its canopy tile lies along it.
   */
  slope?: readonly [number, number]
  /**
   * Display only, far bands: the canopy tile the stem lays over its own patch of ground
   * (`canopyTileMeters`). `reach` is how much of the tile's half-side it may use before it would
   * hang over a clearing, a block, water or open ground (0 lays none); `cover` is its stand's crown
   * closure, 0–1, which the tile is cut out to.
   */
  canopy?: { reach: number; cover: number }
  /**
   * Display only: a colour (0–1 RGB) the stem is drawn in place of its own, for the road view's
   * *Tree colours: by treatment*. A colour, never a shape: it changes no pixel a tree covers.
   */
  tint?: readonly [number, number, number]
  /** Display only: how much brighter than its drawing the foliage is drawn (`treeTones.ts`); absent, as drawn. */
  lift?: number
  /**
   * Display only: standing dead, where something says so (`burntStands.ts`). Absent is not known, which is drawn
   * alive. It changes no pixel a tree covers and no figure.
   */
  state?: 'dead'
  /** Display only: which way a felled stem or log lies, degrees clockwise from north. */
  headingDegrees?: number
  /**
   * Display only (trial: TASS): height to the live crown's base over the tree's height. The near
   * layers draw the crown from there (`TreeLayerOptions.crownBaseOf`); absent, the species' own.
   */
  crownBase?: number
}

/**
 * BC inventory species codes, onto the nine the page draws.
 *
 * The inventory records dozens of species and this draws nine silhouettes, so
 * each code maps to the one it most resembles from a road: the true firs read
 * as subalpine fir's spire; hemlock has its own drawing and cedar takes it;
 * Douglas-fir has its own broad, open crown (it leads or shares about a
 * quarter of the stands around Prince George); black spruce is its own thin
 * column; broadleaves read as aspen, birch or cottonwood. A drawing decision,
 * not a taxonomy.
 */
const SPECIES_CODE_MAP: Record<string, TreeSpeciesId> = {
  // Pines
  PL: 'pine',
  PLI: 'pine',
  P: 'pine',
  PY: 'ponderosaPine',
  PW: 'pine',
  PA: 'pine',
  // Spruces
  S: 'spruce',
  SX: 'spruce',
  SE: 'spruce',
  SW: 'spruce',
  SB: 'blackSpruce',
  SS: 'sitkaSpruce',
  // Firs, true and Douglas
  BL: 'fir',
  B: 'fir',
  BA: 'fir',
  BG: 'fir',
  FD: 'douglasFir',
  FDI: 'douglasFir',
  FDC: 'douglasFir',
  F: 'douglasFir',
  // Hemlock, cedars and larch
  HW: 'hemlock',
  HM: 'hemlock',
  H: 'hemlock',
  CW: 'westernRedcedar',
  C: 'westernRedcedar',
  YC: 'yellowCedar',
  Y: 'yellowCedar',
  LW: 'westernLarch',
  LT: 'westernLarch',
  L: 'westernLarch',
  // Broadleaves
  AT: 'aspen',
  AC: 'cottonwood',
  ACT: 'cottonwood',
  ACB: 'cottonwood',
  A: 'aspen',
  EP: 'birch',
  EA: 'birch',
  E: 'birch',
  MB: 'bigleafMaple',
  DR: 'redAlder',
  D: 'redAlder',
  QG: 'garryOak',
  Q: 'garryOak',
  W: 'aspen',
}

/** The drawn species for an inventory code, or null where it is not one we draw. */
export function speciesFromCode(code: string | null | undefined): TreeSpeciesId | null {
  if (!code) return null
  const key = code.trim().toUpperCase()
  // Codes carry a leading-species suffix in places (`PLI`, `FDI`); try the full
  // code, then the two-letter stem, then the genus letter.
  return SPECIES_CODE_MAP[key] ?? SPECIES_CODE_MAP[key.slice(0, 2)] ?? SPECIES_CODE_MAP[key.slice(0, 1)] ?? null
}

/** Which entry of a mix a value in [0, 1) lands on. */
function speciesIndexFromMix(value: number, mix: ReadonlyArray<{ share: number }>): number {
  const total = mix.reduce((sum, entry) => sum + Math.max(0, entry.share), 0)
  if (!(total > 0)) return 0
  let running = 0
  const target = Math.max(0, Math.min(0.999999, value)) * total
  for (let index = 0; index < mix.length; index += 1) {
    running += Math.max(0, mix[index].share)
    if (target < running) return index
  }
  return mix.length - 1
}

/** Picks a species from a mix, given a value in [0, 1). */
export function speciesFromMix(
  value: number,
  mix: ReadonlyArray<{ species: TreeSpeciesId; share: number }> = DEFAULT_SPECIES_MIX,
): TreeSpeciesId {
  const total = mix.reduce((sum, entry) => sum + Math.max(0, entry.share), 0)
  if (total <= 0) return 'pine'
  let running = 0
  const target = Math.max(0, Math.min(0.999999, value)) * total
  for (const entry of mix) {
    running += Math.max(0, entry.share)
    if (target < running) return entry.species
  }
  return mix[mix.length - 1].species
}

/** Deck.gl's plain-object mesh form, which carries indices through. */
export type ForestMesh = {
  attributes: {
    positions: { size: 3; value: Float32Array }
    normals: { size: 3; value: Float32Array }
    bark?: { size: 1; value: Float32Array }
    /** Into the spray sheet (`treeSprays.ts`) where a triangle is a foliage card; below 0 where it is not. */
    uvs?: { size: 2; value: Float32Array }
  }
  indices: { size: 1; value: Uint16Array }
}

/** Deterministic noise, so a stand does not shimmer as the camera moves. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A stable seed for a position, so the same ground grows the same trees. */
export function seedForCell(x: number, y: number, seed: number): number {
  return (Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ seed) >>> 0
}

/**
 * The lowest the trees' light is taken from, degrees above the horizon. A November afternoon at
 * 54° north puts the sun under 10°, and a stand lit from there is black against its sky: the trees
 * keep the sun's bearing and are lit from at least this high.
 */
export const LOWEST_TREE_SUN_DEGREES = 12

/**
 * Where the trees' light comes from for a sun position, as a unit vector in the mercator frame the
 * tree layers work in (x east, y south, z up). Azimuth is clockwise from north.
 */
export function treeSunDirection(sun: { elevationDegrees: number; azimuthDegrees: number }): [number, number, number] {
  const elevation = (Math.max(LOWEST_TREE_SUN_DEGREES, Math.min(90, sun.elevationDegrees)) * Math.PI) / 180
  const azimuth = (sun.azimuthDegrees * Math.PI) / 180
  return [Math.sin(azimuth) * Math.cos(elevation), -Math.cos(azimuth) * Math.cos(elevation), Math.sin(elevation)]
}

/**
 * Which way a standing stem is turned about its own axis, radians counter-clockwise from east. Read
 * off where it stands, so every layer that draws the stem turns it the same way: its baked card
 * shows the side its detailed mesh would, and neither changes when the stand is uploaded again.
 */
export function stemTurn(lng: number, lat: number): number {
  return (seedForCell(Math.round(lng * 1e6), Math.round(lat * 1e6), 0x51ed) / 4294967296) * Math.PI * 2
}

/**
 * The unit cone's widest diameter: its lowest whorl has radius 0.5 + 0.06.
 * The tree layer divides by it so a solid crown is as wide as its stem's
 * `slenderness` says, the same as a billboard's.
 */
export const CONE_BASE_DIAMETER = 1.12

export type ConiferOptions = {
  /** Cones stacked up the stem. Three reads as a conifer; one reads as a traffic cone. */
  whorls?: number
  /** Sides per cone. Seven is enough at the distance a tree is ever seen from. */
  radialSegments?: number
}

/**
 * A unit conifer: 1 m tall, standing on z = 0, with +z up.
 *
 * Instances scale it to their own height, so the mesh is built once and drawn
 * tens of thousands of times.
 */
export function coniferMesh({ whorls = 3, radialSegments = 7 }: ConiferOptions = {}): ForestMesh {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    positions.push(x, y, z)
    normals.push(nx, ny, nz)
    return positions.length / 3 - 1
  }

  // Trunk: a short prism below the lowest branches. Bare stem is most of what
  // you see of a mature stand from underneath.
  const trunkRadius = 0.012
  const trunkTop = 0.22
  const trunkBase: number[] = []
  const trunkCap: number[] = []
  for (let segment = 0; segment < radialSegments; segment += 1) {
    const angle = (segment / radialSegments) * Math.PI * 2
    const nx = Math.cos(angle)
    const ny = Math.sin(angle)
    trunkBase.push(push(nx * trunkRadius, ny * trunkRadius, 0, nx, ny, 0))
    trunkCap.push(push(nx * trunkRadius, ny * trunkRadius, trunkTop, nx, ny, 0))
  }
  for (let segment = 0; segment < radialSegments; segment += 1) {
    const next = (segment + 1) % radialSegments
    indices.push(trunkBase[segment], trunkBase[next], trunkCap[segment])
    indices.push(trunkCap[segment], trunkBase[next], trunkCap[next])
  }

  // Crown: overlapping cones, each narrower and shorter than the one below, so
  // the silhouette tapers the way a conifer does rather than in one straight line.
  const crownBottom = 0.16
  const crownSpan = 1 - crownBottom
  for (let whorl = 0; whorl < whorls; whorl += 1) {
    const t = whorl / whorls
    const base = crownBottom + crownSpan * t
    // Each cone runs well past the start of the one above it, which is what
    // gives the stepped edge a conifer reads by.
    const apex = Math.min(1, base + (crownSpan / whorls) * 2.1)
    const radius = 0.5 * (1 - t) ** 1.25 + 0.06
    const height = apex - base

    for (let segment = 0; segment < radialSegments; segment += 1) {
      const angleFrom = (segment / radialSegments) * Math.PI * 2
      const angleTo = ((segment + 1) / radialSegments) * Math.PI * 2

      // A cone's outward normal leans back by the ratio of radius to height.
      const normalAt = (angle: number): [number, number, number] => {
        const length = Math.hypot(height, radius)
        return [(Math.cos(angle) * height) / length, (Math.sin(angle) * height) / length, radius / length]
      }
      const [ax, ay, az] = normalAt((angleFrom + angleTo) / 2)
      const [fx, fy, fz] = normalAt(angleFrom)
      const [tx, ty, tz] = normalAt(angleTo)

      indices.push(
        push(0, 0, apex, ax, ay, az),
        push(Math.cos(angleFrom) * radius, Math.sin(angleFrom) * radius, base, fx, fy, fz),
        push(Math.cos(angleTo) * radius, Math.sin(angleTo) * radius, base, tx, ty, tz),
      )
    }
  }

  return {
    attributes: {
      positions: { size: 3, value: new Float32Array(positions) },
      normals: { size: 3, value: new Float32Array(normals) },
    },
    indices: { size: 1, value: new Uint16Array(indices) },
  }
}

export type TreePlacementOptions = {
  /** Ground trees may stand on. Empty means the whole patch is forested. */
  stands: PolygonGeometry[]
  /** Ground with no trees on it — the block, and anything already harvested. */
  clearings: PolygonGeometry[]
  /** Centre of the patch to grow, usually where the camera is. */
  centre: { lng: number; lat: number }
  radiusMeters: number
  /**
   * Leaves the middle empty, so a coarse far patch can be laid around a fine
   * near one without the two overlapping.
   */
  innerRadiusMeters?: number
  /** Mean distance between stems. About 3 m is a stocked interior stand. */
  spacingMeters?: number
  /** Mean height of the stand, in metres. */
  heightMeters?: number
  /** Live stems per hectare where no surveyed stand says otherwise. */
  stemsPerHa?: number
  /** Crown closure, percent, where no surveyed stand says otherwise. */
  crownClosurePercent?: number
  /** Hard ceiling, so a wide patch cannot stall the frame. */
  maxTrees?: number
  /** Species composition of the stand. Defaults to a BC interior mix. */
  speciesMix?: ReadonlyArray<{ species: TreeSpeciesId; share: number }>
  /**
   * Stands the inventory actually recorded. Where one covers a stem, its
   * species and height are used in place of the mix and the default height —
   * so the drawn stand is the stand on the ground wherever the province has
   * surveyed it, and a regional guess only where it has not.
   */
  inventory?: ReadonlyArray<InventoryStand>
  /**
   * Blocks cut but not cleared: dispersed retention and partial cuts. A stem
   * in one survives with probability `keepFraction`, and a partial cut's
   * residual trees stand at the height recorded for them.
   */
  thinnings?: ReadonlyArray<Thinning>
  seed?: number
  /** Fixed for a preview, including when it crosses a latitude band. */
  anchorLatitude?: number
  /**
   * Only grow stems inside this [west, south, east, north] box (west and south
   * inclusive), as a square patch wants. Cells are seeded by their own
   * coordinates, so the stems kept are exactly the ones a full patch would
   * grow there; the rest are never placed or tested.
   */
  bounds?: [number, number, number, number]
  /**
   * Far bands: the side of the canopy tile each stem lays, metres. Where set, every stem is given
   * its `canopy` (how far the tile may reach, and its stand's closure). Nothing else changes: no
   * stem moves, and none is added or taken away.
   */
  canopyTileMeters?: number
  /**
   * Where the ground is known at all (it has a height to stand a stem on). A canopy tile stops short of ground
   * this answers false for, as it does of open ground; absent, all ground is known. The background band's ground
   * (`driveForestTerrain.ts`) passes it, so a stem beside unread ground does not roof that ground.
   */
  canopyKnownAt?: (lng: number, lat: number) => boolean
  /**
   * Inside the inventory's open ground, let the first stand that holds a point decide whether a canopy tile may roof
   * it, as a stem reads it: open only where that stand is open ground or is not above `CANOPY_CLOSES_AT_METERS` (a
   * regrowth stand inside its regeneration lag, a young stand). The background band (`growForestPatch`) sets it: its
   * inventory lists the core read before its own, and the core's answer wins there. Absent, any open polygon holding
   * the point keeps a tile off it, whatever is listed before it: a regrowth stand listed before the open ground of a
   * fresh block must not let the canopy over that block.
   */
  canopyOpenByFirstStand?: boolean
}

/**
 * How close together a canopy tile's ground is sampled for open ground: 16 m, or a quarter of the
 * tile where that is more. A road's cleared corridor is about 20 m wide, so in the 24 m band, out
 * to 3 km, nothing that wide passes between two samples; past it, where a stem stands for 80 m of
 * ground and a road is a few pixels, the samples are 25 m apart and a block is still far wider.
 */
const CANOPY_SAMPLE_METERS = 16

export type Thinning = {
  geometry: PolygonGeometry
  keepFraction: number
  heightMeters?: number | null
  /**
   * A stand prescription's own choice of stems (`stand/prescribedCells.ts`). Where set it decides
   * which stems stand, in place of `keepFraction`'s random draw: on its own grid stem for stem,
   * so a retained tree is the stem drawn there before harvest, and in coarser bands by the share
   * of stems it keeps around each one. Its trees keep their own heights.
   */
  prescribed?: PrescribedCells | null
}

/**
 * The stems a stand prescription keeps, keyed to the grid `placeTrees` grows them on. Built by
 * `prescribedCells` (`stand/prescribedCells.ts`); read here only.
 */
export type PrescribedCells = {
  spacingMeters: number
  seed: number
  anchorLatitude: number
  /** `stemCellKey` of every stem the prescription takes out. */
  removed: ReadonlySet<number>
  /** Share of stems kept within `radiusMeters` of a point, 0–1, for bands drawn coarser than the stand's grid. */
  shareAt: (lng: number, lat: number, radiusMeters: number) => number
  /**
   * Before harvest: the prescription only marks its trees, nothing is taken anywhere, and `tints`
   * colours the marked ones (WinSVS's marking view).
   */
  markOnly?: boolean
  /** Display only: colours for stems on the stand's grid, by `stemCellKey` (*Tree colours: by treatment*). */
  tints?: ReadonlyMap<number, readonly [number, number, number]>
  /**
   * An imported stand: on the stand's own grid its trees are drawn as they are, in place of every grid
   * stem in the block; coarser bands thin their grid stems by `shareAt` as for a drawn stand.
   */
  replace?: ReadonlyArray<TreeInstance>
}

/** The grid a placement of this spacing lays its stems on, degrees per cell. */
export function stemGridSteps(spacingMeters: number, anchorLatitude: number): { lng: number; lat: number } {
  const latScale = Math.max(0.05, Math.cos((anchorLatitude * Math.PI) / 180))
  return { lng: spacingMeters / (METERS_PER_DEGREE_LAT * latScale), lat: spacingMeters / METERS_PER_DEGREE_LAT }
}

/**
 * One number naming a grid cell, so a stem keeps its identity from before harvest to after.
 * Exact for cells within ±2²⁴ of the origin: about 67,000 km at 4 m.
 */
export function stemCellKey(cellX: number, cellY: number): number {
  return (cellX + 16_777_216) * 33_554_432 + (cellY + 16_777_216)
}

/** The cell a stem placed on this grid stands in: its jitter never leaves it (±0.425 of a cell). */
export function stemCell(lng: number, lat: number, steps: { lng: number; lat: number }): [number, number] {
  return [Math.floor(lng / steps.lng), Math.floor(lat / steps.lat)]
}

/** Share of a partial cut drawn standing when its volume removed is not recorded yet. */
const UNRECORDED_PARTIAL_KEEP = 0.5

/**
 * How a block's harvest is drawn, or null for a clearcut. Retention keeps its
 * recorded share of stems at the stand's own height. A partial cut keeps the
 * volume it did not remove, drawn as that share of stems (volume and stem
 * count are not the same thing, but the view cannot tell them apart), at the
 * residual height the reviewer entered.
 */
export function blockThinning(
  block: Pick<
    TargetPolygon,
    'geometry' | 'harvestSystem' | 'retentionPercent' | 'volumeRemovedPercent' | 'residualHeightMeters'
  >,
): Thinning | null {
  if (block.harvestSystem === 'retention') {
    const keep = (block.retentionPercent ?? 0) / 100
    return keep > 0 ? { geometry: block.geometry, keepFraction: Math.min(1, keep) } : null
  }
  if (block.harvestSystem === 'partial') {
    const keep = block.volumeRemovedPercent != null ? 1 - block.volumeRemovedPercent / 100 : UNRECORDED_PARTIAL_KEEP
    return {
      geometry: block.geometry,
      keepFraction: Math.max(0, Math.min(1, keep)),
      heightMeters: block.residualHeightMeters ?? null,
    }
  }
  return null
}

/** A surveyed stand, reduced to what the drawing needs. */
export type InventoryStand = {
  inventoryModel?: string
  geometry: PolygonGeometry
  species: TreeSpeciesId | null
  heightMeters: number | null
  /** Fraction regenerated in a partial harvest; remaining stems use the regional mature height. */
  regenerationFraction?: number
  /** VRI's live stems per hectare and crown closure, where it recorded them. */
  stemsPerHa?: number | null
  crownClosurePercent?: number | null
  /**
   * VRI's quadratic mean diameter (cm, stems 12.5 cm and over) and basal area (m²/ha), where it
   * recorded them. Drawing ignores them; a stand prescription sizes its trees' diameters to them.
   */
  quadMeanDiameterCm?: number | null
  basalAreaM2PerHa?: number | null
  /**
   * Every species the inventory recorded in the stand, with its share and,
   * where recorded, its own height (VRI gives the leading two). Where present
   * it decides each stem's species in place of `species`, so a stand recorded
   * as 30% cottonwood, 25% spruce, 25% birch and 20% fir is drawn as that and
   * not as cottonwood throughout.
   */
  speciesMix?: ReadonlyArray<StandSpeciesShare>
  /**
   * What covers ground the inventory does not call treed. Water, rock, herb
   * and low shrub grow no trees; tall shrub grows a low broadleaf thicket.
   * Absent on treed stands.
   */
  cover?: GroundCover | null
}

export type StandSpeciesShare = { species: TreeSpeciesId; share: number; heightMeters?: number | null }

/** Non-forest ground, from VRI's BC Land Cover Classification (levels 2–5). */
export type GroundCover = 'water' | 'wetland' | 'rock' | 'herb' | 'shrubLow' | 'shrubTall' | 'other'

/**
 * BCLCS onto the ground the road view draws. Level 2 is `T` treed, `N`
 * non-treed, `W` water; level 4 names the cover (`ST`/`SL` tall and low shrub,
 * `HE`/`HF`/`HG` herb, `BY`/`BM`/`BL` bryoid, `RO`/`EL` rock and exposed land);
 * level 5 names water and the exposed land kind (`LA` lake, `RI` river, `RE`
 * reservoir, `GL` glacier). Level 3 `W` is wetland.
 */
export function groundCoverFromBclcs(
  level2: string | null | undefined,
  level3: string | null | undefined,
  level4: string | null | undefined,
  level5: string | null | undefined,
): GroundCover | null {
  const l2 = level2?.trim().toUpperCase() ?? ''
  const l4 = level4?.trim().toUpperCase() ?? ''
  const l5 = level5?.trim().toUpperCase() ?? ''
  if (l2 === 'T') return null
  if (l2 === 'W' || ['LA', 'RI', 'RE', 'OC', 'LL', 'RS'].includes(l5)) return 'water'
  if (l4 === 'ST') return 'shrubTall'
  if (l4 === 'SL') return 'shrubLow'
  if (
    ['RO', 'EL', 'SI'].includes(l4) ||
    [
      'RO',
      'GL',
      'SN',
      'TA',
      'GB',
      'MZ',
      'LB',
      'RS',
      'ES',
      'LS',
      'RM',
      'BE',
      'BU',
      'RZ',
      'MU',
      'CB',
      'MN',
      'GP',
      'TZ',
      'UR',
      'AP',
      'MI',
      'OT',
    ].includes(l5)
  )
    return 'rock'
  if (level3?.trim().toUpperCase() === 'W') return 'wetland'
  if (['HE', 'HF', 'HG', 'BY', 'BL', 'BM'].includes(l4)) return 'herb'
  return l2 === 'N' ? 'other' : null
}

/** Ground covers that grow no drawn trees at all. */
const TREELESS_COVER: ReadonlySet<GroundCover> = new Set(['water', 'wetland', 'rock', 'herb', 'shrubLow', 'other'])

/** A tall-shrub thicket, drawn as low broadleaf stems: alder and willow, 3 m, dense. */
export const TALL_SHRUB_STAND = { heightMeters: 3, stemsPerHa: 1200, crownClosurePercent: 60 } as const

/**
 * A VRI stand's recorded species, up to six codes with percentages, merged
 * onto the drawn species. Codes the page does not draw are dropped and the
 * remaining shares renormalised; heights follow the code they were recorded
 * for (VRI records `PROJ_HEIGHT_1` and `PROJ_HEIGHT_2`).
 */
export function speciesMixFromInventory(
  entries: ReadonlyArray<{
    code: string | null | undefined
    percent: number | null | undefined
    heightMeters?: number | null
  }>,
): StandSpeciesShare[] {
  const merged = new Map<TreeSpeciesId, { share: number; heightWeighted: number; heightShare: number }>()
  for (const entry of entries) {
    const species = speciesFromCode(entry.code)
    const percent = typeof entry.percent === 'number' && Number.isFinite(entry.percent) ? entry.percent : 0
    if (!species || percent <= 0) continue
    const current = merged.get(species) ?? { share: 0, heightWeighted: 0, heightShare: 0 }
    current.share += percent
    if (typeof entry.heightMeters === 'number' && entry.heightMeters > 0) {
      current.heightWeighted += entry.heightMeters * percent
      current.heightShare += percent
    }
    merged.set(species, current)
  }
  const total = [...merged.values()].reduce((sum, entry) => sum + entry.share, 0)
  if (!(total > 0)) return []
  return [...merged.entries()]
    .map(([species, entry]) => ({
      species,
      share: entry.share / total,
      heightMeters: entry.heightShare > 0 ? entry.heightWeighted / entry.heightShare : null,
    }))
    .sort((a, b) => b.share - a.share)
}

const METERS_PER_DEGREE_LAT = 111_320

/**
 * Whether a stand that wins a point leaves it open to the sky for a canopy tile: open ground, or a stand whose recorded
 * height is not above `CANOPY_CLOSES_AT_METERS` (a block inside its regeneration lag stands at 0). A stand with no
 * recorded height is treed at the regional height. No stand at all is open: the point is inside open ground.
 */
function standIsOpen(stand: InventoryStand | null): boolean {
  if (!stand) return true
  if (stand.cover && TREELESS_COVER.has(stand.cover)) return true
  return stand.heightMeters !== null && stand.heightMeters <= CANOPY_CLOSES_AT_METERS
}

/**
 * Grows a patch of forest around a point.
 *
 * Stems sit on a jittered grid rather than at random: true randomness clumps,
 * and a clumped stand has holes you can see a cutblock through that are not
 * really there. Each cell's jitter is seeded from its own coordinates, so the
 * patch is identical every time it is regenerated and the forest does not
 * crawl as the camera moves through it.
 */
export function placeTrees({
  stands,
  clearings,
  centre,
  radiusMeters,
  innerRadiusMeters = 0,
  spacingMeters = 3.2,
  heightMeters = REGIONAL_STAND.heightMeters,
  stemsPerHa = REGIONAL_STAND.stemsPerHa,
  crownClosurePercent = REGIONAL_STAND.crownClosurePercent,
  maxTrees = 60_000,
  speciesMix = DEFAULT_SPECIES_MIX,
  inventory = [],
  thinnings = [],
  seed = 1,
  anchorLatitude,
  bounds,
  canopyTileMeters = 0,
  canopyKnownAt,
  canopyOpenByFirstStand = false,
}: TreePlacementOptions): TreeInstance[] {
  if (radiusMeters <= 0 || spacingMeters <= 0) return []
  const mixRatio = meanCrownRatio(speciesMix)

  // How many metres a degree of longitude is worth sets the grid spacing, and
  // it varies with latitude — so taken from the camera it would rescale the
  // whole grid every time the camera moved north, and the forest would crawl.
  // Quantising to a quarter degree pins it: about 28 km of driving on one grid,
  // for a spacing error under half a percent.
  const anchorLat = anchorLatitude ?? Math.round(centre.lat * 4) / 4
  const latScale = Math.max(0.05, Math.cos((anchorLat * Math.PI) / 180))
  const metersPerDegreeLng = METERS_PER_DEGREE_LAT * latScale

  // Widen the spacing rather than truncate the patch: a thinner forest over the
  // whole view reads better than a dense one that stops in mid-air.
  const cellsAcross = (radiusMeters * 2) / spacingMeters
  const spacing = cellsAcross * cellsAcross > maxTrees ? (radiusMeters * 2) / Math.sqrt(maxTrees) : spacingMeters

  const stepLat = spacing / METERS_PER_DEGREE_LAT
  const stepLng = spacing / metersPerDegreeLng
  const halfLat = radiusMeters / METERS_PER_DEGREE_LAT
  const halfLng = radiusMeters / metersPerDegreeLng

  // Anchor the grid to absolute coordinates, not to the centre, so a moving
  // camera regenerates the same stems in the ground it already covered.
  const firstCellX = Math.floor((centre.lng - halfLng) / stepLng)
  const lastCellX = Math.ceil((centre.lng + halfLng) / stepLng)
  const firstCellY = Math.floor((centre.lat - halfLat) / stepLat)
  const lastCellY = Math.ceil((centre.lat + halfLat) / stepLat)

  // A point-in-polygon test per stem per polygon is the one thing here that
  // gets expensive. Prepared once per patch: only the polygon parts that reach
  // the patch, each with its own box, long rings banded by latitude. Basemap
  // water arrives as tile-sized multipolygons, and tested whole it cost about
  // 870 ms a patch (a trace of the road view, November 2026).
  const ownBox: [number, number, number, number] = bounds ?? [
    centre.lng - halfLng,
    centre.lat - halfLat,
    centre.lng + halfLng,
    centre.lat + halfLat,
  ]
  // A canopy tile reaches half its side past its stem, so a clearing just outside the patch counts.
  const tileLat = canopyTileMeters / 2 / METERS_PER_DEGREE_LAT
  const tileLng = canopyTileMeters / 2 / metersPerDegreeLng
  const patchBox: [number, number, number, number] = [
    ownBox[0] - tileLng,
    ownBox[1] - tileLat,
    ownBox[2] + tileLng,
    ownBox[3] + tileLat,
  ]
  const standsAt = preparePolygons(stands, patchBox)
  const clearingsAt = preparePolygons(clearings, patchBox)
  const inventoryAt = preparePolygons(
    inventory.map((stand) => stand.geometry),
    patchBox,
  )
  const thinningsAt = preparePolygons(
    thinnings.map((thinning) => thinning.geometry),
    patchBox,
  )
  const thinnedAt = (lng: number, lat: number): Thinning | null => thinnings[thinningsAt.indexAt(lng, lat)] ?? null
  const surveyedAt = (lng: number, lat: number): InventoryStand | null =>
    inventory[inventoryAt.indexAt(lng, lat)] ?? null

  // Ground a canopy tile must not hang over: a clearing (a block, a road, water), ground outside
  // the stand, and ground the inventory says is not forest.
  // The inventory's open ground by itself, prepared only where tiles are laid: asking which of
  // several hundred stands a sample falls in, sixty-four times a stem, doubled a far patch's time.
  const treelessAt =
    canopyTileMeters > 0
      ? preparePolygons(
          inventory.filter((stand) => stand.cover && TREELESS_COVER.has(stand.cover)).map((stand) => stand.geometry),
          patchBox,
        )
      : null
  const openAt = (lng: number, lat: number) => {
    if (clearingsAt.contains(lng, lat)) return true
    if (stands.length > 0 && !standsAt.contains(lng, lat)) return true
    if (canopyKnownAt && !canopyKnownAt(lng, lat)) return true
    if (!treelessAt?.contains(lng, lat)) return false
    if (!canopyOpenByFirstStand) return true
    // The background band: open only where the stand that wins the point (the first that holds it, as a stem reads
    // it) is open ground or no closed canopy yet. A taller stand listed before the open polygon (the core read before
    // the background's) grows timber there, and its canopy is not held back. Asked only inside open ground, so the
    // fast path above stays fast.
    return standIsOpen(surveyedAt(lng, lat))
  }
  // A tile is the canopy over the ground its stem stands for, and a coarse band's stem stands for
  // up to 80 m of it: laid whole beside a block, half of it would roof the cut ground. Its ground is
  // sampled on a grid, and the tile stops one sample short of the nearest open ground, measured the
  // way a square is: along its sides.
  const canopySamples = Math.max(
    3,
    Math.ceil(canopyTileMeters / Math.max(CANOPY_SAMPLE_METERS, canopyTileMeters / 4)) + 1,
  )
  const canopyReachAt = (lng: number, lat: number) => {
    let nearest = Infinity
    for (let j = 0; j < canopySamples; j += 1) {
      const y = (j / (canopySamples - 1)) * 2 - 1
      for (let i = 0; i < canopySamples; i += 1) {
        const x = (i / (canopySamples - 1)) * 2 - 1
        const reach = Math.max(Math.abs(x), Math.abs(y))
        if (reach < nearest && openAt(lng + x * tileLng, lat + y * tileLat)) nearest = reach
      }
    }
    if (nearest === Infinity) return 1
    const reach = nearest - 2 / (canopySamples - 1)
    // Too small a tile to be worth laying: the stem's standing card is its whole canopy.
    return reach >= 0.2 ? reach : 0
  }

  const trees: TreeInstance[] = []
  const radiusLatSquared = halfLat * halfLat
  const innerLat = Math.max(0, innerRadiusMeters) / METERS_PER_DEGREE_LAT
  const innerLatSquared = innerLat * innerLat

  for (let cellY = firstCellY; cellY <= lastCellY; cellY += 1) {
    for (let cellX = firstCellX; cellX <= lastCellX; cellX += 1) {
      const random = mulberry32(seedForCell(cellX, cellY, seed))
      const lng = (cellX + 0.5 + (random() - 0.5) * 0.85) * stepLng
      const lat = (cellY + 0.5 + (random() - 0.5) * 0.85) * stepLat

      // Round rather than square, so the forest fades out at an even distance
      // instead of reaching further at the corners of the view.
      const deltaLat = lat - centre.lat
      const deltaLng = ((lng - centre.lng) * metersPerDegreeLng) / METERS_PER_DEGREE_LAT
      const distanceSquared = deltaLat * deltaLat + deltaLng * deltaLng
      if (distanceSquared > radiusLatSquared || distanceSquared < innerLatSquared) continue
      if (bounds && (lng < bounds[0] || lng >= bounds[2] || lat < bounds[1] || lat >= bounds[3])) continue

      if (stands.length > 0 && !standsAt.contains(lng, lat)) continue
      if (clearingsAt.contains(lng, lat)) continue

      // Where the province has surveyed this ground, draw what it recorded.
      const surveyed = inventory.length > 0 ? surveyedAt(lng, lat) : null
      // Ground the inventory says is not forest grows none (a lake, a rock
      // face, a meadow), or a low thicket where it is tall shrub.
      if (surveyed?.cover && TREELESS_COVER.has(surveyed.cover)) continue
      const thicket = surveyed?.cover === 'shrubTall'

      // Each cell holds a stem with the chance that gives the stand its stem
      // count at this spacing. A coarse band cannot hold them all, so it keeps
      // every cell but a few gaps (a blowdown, a wet spot) and widens the
      // crowns below to close the canopy the same amount.
      // A recorded 0 on ground the inventory calls treed is a gap in the
      // record, not a bare stand, so it falls back like a missing value.
      const standStems = thicket
        ? TALL_SHRUB_STAND.stemsPerHa
        : surveyed?.stemsPerHa && surveyed.stemsPerHa > 0
          ? surveyed.stemsPerHa
          : stemsPerHa
      const keep = Math.min(0.94, (standStems * spacing * spacing) / 10_000)
      if (random() >= keep) continue
      const recordedClosure = thicket
        ? TALL_SHRUB_STAND.crownClosurePercent
        : surveyed?.crownClosurePercent && surveyed.crownClosurePercent > 0
          ? surveyed.crownClosurePercent
          : null

      // Its own draw, so thinning one block leaves every other stem in place.
      const thinned = thinnings.length > 0 ? thinnedAt(lng, lat) : null
      const prescribed = thinned?.prescribed ?? null
      // The prescription's own grid: this stem is one of its trees, kept or taken by name.
      const prescribedKey =
        prescribed &&
        Math.abs(prescribed.spacingMeters - spacing) < 1e-9 &&
        prescribed.seed === seed &&
        prescribed.anchorLatitude === anchorLat
          ? stemCellKey(cellX, cellY)
          : null
      if (prescribed) {
        if (prescribed.replace && prescribedKey !== null) {
          // The block's measured trees stand here instead (added after the grid, below).
          continue
        } else if (prescribed.markOnly) {
          // Marked, not cut: every stem stands.
        } else if (prescribedKey !== null) {
          if (prescribed.removed.has(prescribedKey)) continue
        } else if (mulberry32(seedForCell(cellX, cellY, seed + 7919))() >= prescribed.shareAt(lng, lat, spacing / 2)) {
          continue
        }
      } else if (thinned && mulberry32(seedForCell(cellX, cellY, seed + 7919))() >= thinned.keepFraction) continue

      // A recorded mix wins over the leading species alone; the leading
      // species over the regional mix. Its own draw, so adding a species to a
      // stand does not reshuffle every other stem's jitter and height.
      const standMix = surveyed?.speciesMix && surveyed.speciesMix.length > 0 ? surveyed.speciesMix : null
      const speciesDraw = mulberry32(seedForCell(cellX, cellY, seed + 104_729))()
      const mixEntry = standMix ? standMix[speciesIndexFromMix(speciesDraw, standMix)] : null
      const species = thicket
        ? 'aspen'
        : (mixEntry?.species ?? surveyed?.species ?? speciesFromMix(random(), speciesMix))
      const fraction = surveyed?.regenerationFraction ?? 1
      const retained = fraction < 1 && random() >= fraction
      const surveyedHeight = thicket
        ? TALL_SHRUB_STAND.heightMeters
        : (mixEntry?.heightMeters ?? surveyed?.heightMeters ?? null)
      // A prescription's trees keep their own heights: it chose them, and they stood there before.
      const residualHeight = prescribed ? null : thinned?.heightMeters
      const standHeight = residualHeight ?? (retained ? heightMeters : (surveyedHeight ?? heightMeters))
      if (standHeight <= 0) continue
      // A partial cut's residuals are mature trees, only shorter: they keep the stand's closure.
      const standClosure =
        recordedClosure ??
        (residualHeight
          ? crownClosurePercent
          : crownClosurePercent * Math.min(1, standHeight / CANOPY_CLOSES_AT_METERS))
      // The crown the stand's closure calls for at the density drawn here —
      // before any thinning, which opens the canopy rather than shrinking it.
      const crownWidth =
        crownWidthForClosure(standClosure, keep / (spacing * spacing)) *
        HEIGHT_SPREAD_WIDTH *
        Math.sqrt(GRID_CROWN_AREA)
      // Species shares the stand's width out: relative to the mix's own mean
      // where the mix chose it, and not at all where a surveyed stand is one
      // species throughout — its crowns are the stand's crowns.
      const speciesShare = standMix
        ? SPECIES_CROWN_RATIO[species] / meanCrownRatio(standMix)
        : surveyed?.species || thicket
          ? 1
          : SPECIES_CROWN_RATIO[species] / mixRatio
      trees.push({
        id: `g:${Math.round(anchorLat * 1e6).toString(36)}:${seed.toString(36)}:${cellX.toString(36)}:${cellY.toString(36)}`,
        expansion: Math.max(1, standStems / ((keep * 10_000) / (spacing * spacing))),
        source: surveyed ? 'inventory' : 'regional',
        ...(!mixEntry && !thicket && surveyed?.inventoryModel ? { inventoryModel: surveyed.inventoryModel } : {}),
        lng,
        lat,
        elevationMeters: 0,
        heightMeters: standHeight * (0.55 + random() * 0.75),
        // Width over height, so a tall stem in the stand carries a wide crown.
        // Species shares it out, with a little spread — no two trees in a stand
        // are the same shape.
        slenderness: Math.min(MAX_CROWN_TO_HEIGHT, (crownWidth / standHeight) * speciesShare * (0.85 + random() * 0.3)),
        tone: random(),
        species,
        variant: Math.floor(random() * VARIANTS_PER_SPECIES) % VARIANTS_PER_SPECIES,
      })
      // Read off what is already decided, never a draw of its own: a new draw here would move
      // every later stem's height and crown.
      const form: TreeForm | null = thicket
        ? 'shrub'
        : !isBroadleaf(species) && !retained && !residualHeight && standHeight < CANOPY_CLOSES_AT_METERS
          ? 'young'
          : null
      if (form) trees[trees.length - 1].form = form
      if (canopyTileMeters > 0) {
        trees[trees.length - 1].canopy = { reach: canopyReachAt(lng, lat), cover: standClosure / 100 }
      }
      const tint = prescribedKey !== null ? prescribed?.tints?.get(prescribedKey) : undefined
      if (tint) trees[trees.length - 1].tint = tint
      if (trees.length >= maxTrees) return trees
    }
  }

  // Imported stands: their trees in place of the grid stems skipped above, on the stand's own grid only.
  for (const thinning of thinnings) {
    const prescribed = thinning.prescribed
    if (
      !prescribed?.replace ||
      Math.abs(prescribed.spacingMeters - spacing) >= 1e-9 ||
      prescribed.seed !== seed ||
      prescribed.anchorLatitude !== anchorLat
    )
      continue
    for (const tree of prescribed.replace) {
      if (bounds && (tree.lng < bounds[0] || tree.lng >= bounds[2] || tree.lat < bounds[1] || tree.lat >= bounds[3]))
        continue
      const deltaLat = tree.lat - centre.lat
      const deltaLng = ((tree.lng - centre.lng) * metersPerDegreeLng) / METERS_PER_DEGREE_LAT
      const distanceSquared = deltaLat * deltaLat + deltaLng * deltaLng
      if (distanceSquared > radiusLatSquared || distanceSquared < innerLatSquared) continue
      if (clearingsAt.contains(tree.lng, tree.lat)) continue
      trees.push({ ...tree })
      if (trees.length >= maxTrees) return trees
    }
  }

  return trees
}

export type ViewingGap = {
  /** Bearing from the eye to the middle of the block, degrees clockwise from north. */
  bearingDegrees: number
  /** Half the gap's angle: wide enough to take in the whole block, degrees. */
  halfAngleDegrees: number
  /** How far out from the eye the timber is left out, metres. */
  lengthMeters: number
}

/**
 * The wedge of drawn timber to leave out so a block can be seen from the eye:
 * from the eye toward the block, as wide as the block looks, stopping short
 * of it so the block's own edge trees still stand. Null when the eye is in or
 * right at the block. The trees are illustrative; a real viewpoint is a
 * pullout or a gap in the roadside timber, which this stands in for.
 */
export function viewingGapToward(
  eye: { lng: number; lat: number },
  block: PolygonGeometry,
  { maxLengthMeters = 1500, marginDegrees = 3, edgeMeters = 30 } = {},
): ViewingGap | null {
  // A long block can be beside the road even when its corners are distant.
  const nearest = distanceToPolygon(eye, block)
  if (!Number.isFinite(nearest) || nearest === 0 || nearest < edgeMeters * 2) return null
  const rings = block.type === 'Polygon' ? [block.coordinates[0]] : block.coordinates.map((polygon) => polygon[0])
  const latScale = Math.cos((eye.lat * Math.PI) / 180)
  // Each ring without its closing vertex, which would count its first point twice.
  const toEye = rings
    .flatMap((ring) => ring.slice(0, -1))
    .map(([lng, lat]) => {
      const east = (lng - eye.lng) * METERS_PER_DEGREE_LAT * latScale
      const north = (lat - eye.lat) * METERS_PER_DEGREE_LAT
      return { east, north }
    })
  if (!toEye.length) return null
  const east = toEye.reduce((sum, p) => sum + p.east, 0) / toEye.length
  const north = toEye.reduce((sum, p) => sum + p.north, 0) / toEye.length
  if (Math.hypot(east, north) < 1) return null
  const bearing = (Math.atan2(east, north) * 180) / Math.PI
  const spread = Math.max(
    ...toEye.map((p) =>
      Math.abs((((((Math.atan2(p.east, p.north) * 180) / Math.PI - bearing) % 360) + 540) % 360) - 180),
    ),
  )
  return {
    bearingDegrees: (bearing + 360) % 360,
    halfAngleDegrees: Math.min(35, Math.max(5, spread + marginDegrees)),
    lengthMeters: Math.min(maxLengthMeters, nearest - edgeMeters),
  }
}

/** What a viewing gap opens toward: a block it stops short of, or an inventory arrow it runs along. */
export type ViewingGapTarget = {
  kind: 'block' | 'arrow'
  geometry: PolygonGeometry
  /** Blocks an arrow's gap stops short of, so their standing timber stays drawn before harvest. */
  blocks?: PolygonGeometry[]
}

/**
 * The wedge of drawn timber to leave out so the view along an inventory arrow is open: from the eye toward the
 * arrow's tip, as wide as the arrow's far part looks, out to the tip. An arrow starts at its viewpoint (a median 8 m
 * from it), so its near vertices say nothing about which way it looks: only the vertices past `nearMeters` set the
 * gap's width. Read as a block (`viewingGapToward`), the arrow's tail beside the eye opened no gap at all. Null when
 * the whole arrow is within `nearMeters` of the eye.
 */
export function viewingGapAlong(
  eye: { lng: number; lat: number },
  arrow: PolygonGeometry,
  {
    maxLengthMeters = 1500,
    marginDegrees = 3,
    nearMeters = 60,
    blocks = [],
    edgeMeters = 30,
  }: {
    maxLengthMeters?: number
    marginDegrees?: number
    nearMeters?: number
    blocks?: PolygonGeometry[]
    edgeMeters?: number
  } = {},
): ViewingGap | null {
  const rings = arrow.type === 'Polygon' ? [arrow.coordinates[0]] : arrow.coordinates.map((polygon) => polygon[0])
  const latScale = Math.cos((eye.lat * Math.PI) / 180)
  const far = rings
    .flatMap((ring) => ring.slice(0, -1))
    .map(([lng, lat]) => {
      const east = (lng - eye.lng) * METERS_PER_DEGREE_LAT * latScale
      const north = (lat - eye.lat) * METERS_PER_DEGREE_LAT
      return { east, north, distance: Math.hypot(east, north) }
    })
    .filter((p) => p.distance >= nearMeters)
  if (!far.length) return null
  const tip = far.reduce((best, p) => (p.distance > best.distance ? p : best))
  const bearing = (Math.atan2(tip.east, tip.north) * 180) / Math.PI
  const spread = Math.max(
    ...far.map((p) =>
      Math.abs((((((Math.atan2(p.east, p.north) * 180) / Math.PI - bearing) % 360) + 540) % 360) - 180),
    ),
  )
  const halfAngleDegrees = Math.min(35, Math.max(5, spread + marginDegrees))
  const blockEdge = nearestBlockInWedge(eye, bearing, halfAngleDegrees, blocks)
  return {
    bearingDegrees: (bearing + 360) % 360,
    halfAngleDegrees,
    lengthMeters: Math.max(0, Math.min(maxLengthMeters, tip.distance, blockEdge - edgeMeters)),
  }
}

/**
 * How far from the eye the nearest block outline lies inside a wedge, its edges read every `stepMeters`; Infinity when
 * none does. A block the eye stands in is passed over: it has no edge to stop short of.
 */
function nearestBlockInWedge(
  eye: { lng: number; lat: number },
  bearingDegrees: number,
  halfAngleDegrees: number,
  blocks: PolygonGeometry[],
  stepMeters = 5,
): number {
  const latScale = Math.cos((eye.lat * Math.PI) / 180)
  let nearest = Infinity
  for (const block of blocks) {
    if (pointInPolygon(block, eye.lng, eye.lat)) continue
    const rings = block.type === 'Polygon' ? block.coordinates : block.coordinates.flat()
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i += 1) {
        const ax = (ring[i - 1][0] - eye.lng) * METERS_PER_DEGREE_LAT * latScale
        const ay = (ring[i - 1][1] - eye.lat) * METERS_PER_DEGREE_LAT
        const bx = (ring[i][0] - eye.lng) * METERS_PER_DEGREE_LAT * latScale
        const by = (ring[i][1] - eye.lat) * METERS_PER_DEGREE_LAT
        const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / stepMeters))
        for (let k = 0; k <= steps; k += 1) {
          const east = ax + ((bx - ax) * k) / steps
          const north = ay + ((by - ay) * k) / steps
          const distance = Math.hypot(east, north)
          if (distance >= nearest) continue
          const off = Math.abs(
            (((((Math.atan2(east, north) * 180) / Math.PI - bearingDegrees) % 360) + 540) % 360) - 180,
          )
          if (off <= halfAngleDegrees) nearest = distance
        }
      }
    }
  }
  return nearest
}

/** The viewing gap from the eye for what it opens toward (`viewingGapToward`, `viewingGapAlong`). */
export function viewingGapFor(eye: { lng: number; lat: number }, target: ViewingGapTarget): ViewingGap | null {
  return target.kind === 'arrow'
    ? viewingGapAlong(eye, target.geometry, { blocks: target.blocks })
    : viewingGapToward(eye, target.geometry)
}

/**
 * Whether a stem is left out by a viewing gap: the stem `eastMeters`, `northMeters` from the eye, its crown reaching
 * `reachMeters` either side of it. A stem counts when its crown, not only its foot, enters the wedge: near the eye a
 * 5° wedge is a metre wide, and stems just beside it stood their crowns across the view the gap was opened for. A crown
 * over the eye itself is left out too. Stems beyond the gap's length stand (a block's edge trees). The tree layers'
 * shaders (`inGap`, `treeLayer.ts`) apply the same rule.
 */
export function inViewingGap(gap: ViewingGap, eastMeters: number, northMeters: number, reachMeters: number): boolean {
  const metres = Math.hypot(eastMeters, northMeters)
  if (gap.lengthMeters <= 0 || metres > gap.lengthMeters) return false
  if (metres <= Math.max(0.5, reachMeters)) return true
  const bearing = (gap.bearingDegrees * Math.PI) / 180
  const cos = (eastMeters * Math.sin(bearing) + northMeters * Math.cos(bearing)) / metres
  const off = Math.acos(Math.max(-1, Math.min(1, cos)))
  return off - Math.asin(Math.min(1, reachMeters / metres)) < (gap.halfAngleDegrees * Math.PI) / 180
}

/**
 * A polygon the width of a road, along a road.
 *
 * Without it the camera stands inside the timber and the drive shows nothing but
 * the trunk in front of it — which is not what standing on a road looks like.
 * The offset is taken per vertex along the bisector of the two segments meeting
 * there, which is exact on a straight run and close enough on the curves a
 * forest road actually has.
 */
export function bufferLine(
  line: ReadonlyArray<readonly [number, number]>,
  halfWidthMeters: number,
): GeoJSON.Polygon | null {
  if (line.length < 2 || halfWidthMeters <= 0) return null

  const latScale = Math.max(0.05, Math.cos((line[0][1] * Math.PI) / 180))
  const halfLat = halfWidthMeters / METERS_PER_DEGREE_LAT
  const halfLng = halfLat / latScale

  const left: Array<[number, number]> = []
  const right: Array<[number, number]> = []

  for (let index = 0; index < line.length; index += 1) {
    const previous = line[Math.max(0, index - 1)]
    const next = line[Math.min(line.length - 1, index + 1)]
    // Work in a locally isotropic frame so the perpendicular is square to the
    // road on the ground rather than square in degrees.
    const dx = (next[0] - previous[0]) * latScale
    const dy = next[1] - previous[1]
    const length = Math.hypot(dx, dy)
    if (length === 0) continue

    const normalLng = (-dy / length) * halfLng
    const normalLat = (dx / length) * halfLat
    left.push([line[index][0] + normalLng, line[index][1] + normalLat])
    right.push([line[index][0] - normalLng, line[index][1] - normalLat])
  }
  if (left.length < 2) return null

  const ring = [...left, ...right.reverse()]
  ring.push([...ring[0]] as [number, number])
  return { type: 'Polygon', coordinates: [ring] }
}

/** Crown colour, from a dull blue-green to a warm one. */
export function crownColor(tone: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tone))
  return [Math.round(28 + t * 46), Math.round(68 + t * 54), Math.round(44 + t * 28)]
}
