/**
 * What a tree is to the pages that draw one: its species and drawings, its shape numbers, the unit cone and one drawn
 * stem. Shared by the tree layer (`treeLayer.ts`), the drawings (`impostor.ts`) and every page that places trees. Free
 * of DOM and network access.
 */

import type { CrownProfile } from '../forestry/crownGeometry'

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

/** How a stand's cards and solids are shaded (`TreeLayerOptions.look`): the drawing's own colours, or lit as crowns. */
export type TreeLook = 'flat' | 'lit'

/** The most a stem's tint can carry: past it, it would read as a treatment colour (`treeLayer.ts`). */
export const MOST_LIFT = 1.75

/** Weathered dead wood, 0–1 RGB: what a bare snag, and a burnt tree, is drawn in. */
export const DEAD_WOOD = [119 / 255, 103 / 255, 88 / 255] as const

/** One stem as the tree layer draws it (`treeLayer.ts`): where it stands, its size and how it looks. */
export type TreeStem = {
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
  /**
   * A regional TreeGen model (`src/lib/forestry/treegen.json`), or `snag` for a bare dead tree, drawn in place of the
   * species' own drawing. The species stays what the source says it is.
   */
  drawing?: string
  /** A measured crown shape (`src/lib/forestry/crownProfile.ts`), drawn by a layer made with `profiles`. */
  profile?: CrownProfile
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

/** Crown colour, from a dull blue-green to a warm one. */
export function crownColor(tone: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, tone))
  return [Math.round(28 + t * 46), Math.round(68 + t * 54), Math.round(44 + t * 28)]
}
