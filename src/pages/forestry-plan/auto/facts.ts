/**
 * What PGMaps reads on its own for one block's footprint, as the project keeps it: public records,
 * and measurements of the block against them. No finding and no summary is kept here. `answers.ts`
 * and `notes.ts` work those out every time from these facts and the plan as it stands.
 *
 * DOM- and network-free.
 */
import type { HazardFacts } from '@/lib/forestry/fireHazard/form'
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { Shape } from '@/lib/geo/albersOverlay'
import type { AccessFacts } from './access'
import type { ReliefFacts } from './relief'
import type { WaterFacts } from './water'
import { reference } from '@/lib/legal/watershedOrders'

/** Bump when the shape changes. Older records are read again rather than repaired. */
export const FACTS_VERSION = 1

export interface Place {
  region?: string
  district?: string
  tsa?: string
  /** BC Timber Sales operating area, and the timber sales office that holds it. */
  operatingArea?: string
  office?: string
}

/** One year's disturbance in a basin: hectares there, and the part of them under the block. */
export interface BasinYear {
  year: number
  fire: boolean
  ha: number
  under: number
}
export interface BasinFacts {
  name: string
  /** The watershed order's own reference, when an order names this boundary. */
  ref?: string
  ha: number
  blockHa: number
  history: BasinYear[]
}

export interface Neighbour {
  year: number
  ha: number
  /** Gap to the block, in metres. */
  metres: number
  /** For one that touches the block: how much of it is inside, and where. */
  insideHa?: number
  inside?: Shape
  /** From the opening's own surveys. Absent where they say too little, and then its age stands in. */
  trees?: SurveyedTrees
}
/** The height the rule on neighbouring openings asks for, and the share of the opening it is asked on (FPPR s. 65). */
export const GROWN_M = 3
export const GROWN_SHARE = 0.75
export interface SurveyedTrees {
  /** The latest survey year, and the average height it found, in metres. */
  surveyed: number
  height: number
  /** The first year three quarters of the opening has trees `GROWN_M` tall. */
  from: number
  /** The survey found shorter trees, so `from` carries their growth forward. */
  projected?: true
}
/** The first year an opening counts as grown up: by its surveys, or `greenUp` years after the cut. */
export const grownFrom = (o: Pick<Neighbour, 'year' | 'trees'>, greenUp: number) => o.trees?.from ?? o.year + greenUp
export const isYoung = (o: Pick<Neighbour, 'year' | 'trees'>, at: number, greenUp: number) =>
  o.year <= at && at < grownFrom(o, greenUp)

/** A cutblock on a Forest Operations Map, proposed for comment or final, or one under an issued cutting permit. */
export interface PublishedBlock {
  /** Known only from a published map: the permit record may name a person, so its holder is not read. */
  company?: string
  name: string
  final: boolean
  /** The licence and cutting permit it may be cut under, once issued. */
  permit?: string
  /** The year its holder plans to start. */
  year?: number
  ha: number
  metres: number
  /** Hectares of this block it covers. */
  overlapHa: number
  /** Its outline, thinned to draw. */
  outline: GeoJSON.Polygon | GeoJSON.MultiPolygon
}
/** A stand the province paid to treat, and asks to be left until the treatment has paid off. */
export interface TreatedStand {
  what: string
  done?: number
  /** The date to leave it until. Kept only for fertilized stands. */
  until?: string
  /** What is asked before harvest, where there is no date. */
  asks?: string
  overlapHa: number
}
/** The last year any treated stand on the block is asked to be left, and the hectares asked for. */
export function leaveUntil(treated: readonly TreatedStand[] | undefined) {
  const dated = (treated ?? []).filter((t) => t.until)
  if (!dated.length) return
  return {
    year: Math.max(...dated.map((t) => Number(t.until!.slice(0, 4)))),
    ha: dated.reduce((sum, t) => sum + t.overlapHa, 0),
  }
}

export interface Viewpoint {
  name: string
  kind: string
  lng: number
  lat: number
  metres: number
  /** Share of the block in line of sight over bare ground, in percent. Absent when not tested. */
  seen?: number
}

export interface LandFacts {
  /** Hectares the inventory puts in the forest management land base. */
  forestHa: number
  /** Hectares the inventory maps at all. */
  mappedHa: number
}

/** The parts of a read, each of which can fail on its own. */
export const PARTS = {
  place: 'Region and timber supply area',
  ground: 'Legal orders and stewardship plans',
  neighbours: 'Neighbouring cutblocks',
  published: 'Other companies’ blocks',
  treated: 'Treated stands',
  inventory: 'Forest inventory',
  basins: 'Watersheds',
  views: 'Viewpoints',
  access: 'Nearby roads and mills',
  water: 'Streams, wetlands and lakes',
  deferrals: 'Proposed old growth deferrals',
  hazard: 'Fire hazard after logging',
  relief: 'Slope and gullies',
} as const
export type Part = keyof typeof PARTS

/** Ground on the block that was proposed for old growth deferral. */
export interface Deferrals {
  ha: number
  /** The part a field check has confirmed as old growth. */
  checkedHa: number
  kinds: { what: string; ha: number }[]
}

/** Stands on the block a planner often draws out: broadleaf leading, or wet ground. From the forest inventory. */
export interface StandFacts {
  leafyHa: number
  leafy?: GeoJSON.Polygon | GeoJSON.MultiPolygon
  wetHa: number
  wet?: GeoJSON.Polygon | GeoJSON.MultiPolygon
}

export interface BlockFacts {
  version: number
  blockId: string
  /** The footprint read, by its signature. A new boundary needs a new read. */
  footprint: string
  readOn: string
  hectares: number
  place?: Place
  ground?: GroundRead
  neighbours?: Neighbour[]
  published?: PublishedBlock[]
  treated?: TreatedStand[]
  land?: LandFacts
  /** Absent from records read before stands were kept. */
  stands?: StandFacts
  volumeM3?: number
  volumeText?: string
  fuelText?: string
  basins?: BasinFacts[]
  viewpoints?: Viewpoint[]
  /** The way in and the haul out. Absent from records read before it was looked up. */
  access?: AccessFacts
  water?: WaterFacts
  deferrals?: Deferrals
  hazard?: HazardFacts
  relief?: ReliefFacts
  /** What could not be read, in plain words. */
  missing: { part: Part; why: string }[]
}

/** How far past the block neighbouring cutblocks are read. */
export const NEIGHBOUR_METRES = 500
const LARGE = ['Cariboo', 'Northeast', 'Omineca', 'Skeena']
const SMALL = ['Kootenay Boundary', 'South Coast', 'Thompson Okanagan', 'West Coast']
/** The largest net area a cutblock can have in a region (FPPR s. 64). */
export function sizeLimit(region?: string) {
  const name = region?.replace(/-/g, ' ')
  return name && LARGE.includes(name) ? 60 : name && SMALL.includes(name) ? 40 : undefined
}
/** Provincial viewpoints further than this are left out. */
export const VIEW_METRES = 10_000
export const MAX_VIEWPOINTS = 6

export const factsFor = (facts: readonly BlockFacts[], blockId: string, footprint: string) =>
  facts.find((f) => f.version === FACTS_VERSION && f.blockId === blockId && f.footprint === footprint)

/** The parts a record kept by an earlier version of PGMaps never asked for. What failed is not among them. */
export function neverRead(facts: BlockFacts): Part[] {
  const failed = (part: Part) => facts.missing.some((m) => m.part === part)
  const never = (part: 'published' | 'access' | 'water' | 'deferrals' | 'hazard' | 'relief') =>
    !facts[part] && !failed(part)
  const newer: Part[] = (['deferrals', 'hazard', 'relief'] as const).filter(never)
  // How streams split a block, and its aspen and wet stands, came later than the parts they are in.
  if (never('water') || (facts.water && (!facts.water.split || !facts.water.drawnM))) newer.unshift('water')
  if (facts.land && !facts.stands) newer.push('inventory')
  // An opening on the block itself was once only said to be beside it.
  if (facts.neighbours?.some((n) => n.metres === 0 && n.insideHa === undefined)) newer.push('neighbours')
  // Surveyed heights and bridges came with the published blocks, inside parts that were read before.
  if (never('published')) return [...new Set<Part>(['neighbours', 'published', 'treated', 'access', ...newer])]
  return never('access') ? ['access', ...newer] : newer
}

/** Keep one read for each footprint a plan still has. */
export const withFacts = (facts: readonly BlockFacts[], next: BlockFacts) => [
  next,
  ...facts.filter((f) => f.blockId !== next.blockId || f.footprint !== next.footprint),
]

/** What is left of a cut or fire after some years: straight-line back to nothing over `recovery` years. */
const left = (age: number, recovery: number) => (age < 0 ? 0 : Math.max(0, 1 - age / recovery))

export interface BasinCut {
  year: number
  basin: BasinFacts
}

/** What one cut adds to a basin's equivalent clearcut area in a year, in percent of the basin. */
export function cutPercent({ year: cutYear, basin }: BasinCut, year: number, recovery: number) {
  if (cutYear > year) return 0
  // A cut replaces what was left of older disturbance on its own ground.
  const older = basin.history.reduce((sum, h) => sum + h.under * left(year - h.year, recovery), 0)
  return (100 * (basin.blockHa * left(year - cutYear, recovery) - older)) / basin.ha
}

/**
 * Equivalent clearcut area in a basin in one year, in percent, with the cuts made by then. `cuts`
 * are the same basin as each block measured it, and `recovery` the years ground takes to recover.
 */
export function ecaPercent(basin: BasinFacts, year: number, cuts: readonly BasinCut[], recovery: number) {
  const history = basin.history.reduce((sum, h) => sum + h.ha * left(year - h.year, recovery), 0)
  return Math.max(0, (100 * history) / basin.ha + cuts.reduce((sum, cut) => sum + cutPercent(cut, year, recovery), 0))
}

/** The limit an order puts on this basin, unless it counts forest land only, which is not measured here. */
export function basinLimit(basin: BasinFacts) {
  const limit = reference(basin.ref)
  return limit && { ...limit, comparable: !basin.ref?.startsWith('horsefly') }
}
export const overLimit = ({ limit, strict }: { limit: number; strict?: boolean }, percent: number) =>
  strict ? percent >= limit : percent > limit
/** The same basin, whichever block it was measured for. */
export const sameBasin = (a: BasinFacts, b: BasinFacts) =>
  a.ref || b.ref ? a.ref === b.ref : a.name === b.name && Math.abs(a.ha - b.ha) < 1
