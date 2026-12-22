/**
 * What PGMaps reads on its own for one block's footprint, as the project keeps it: public records,
 * and measurements of the block against them. No finding and no summary is kept here. `answers.ts`
 * and `notes.ts` work those out every time from these facts and the plan as it stands.
 *
 * DOM- and network-free.
 */
import type { GroundRead } from '@/lib/legal/ground/groundRecord'
import type { AccessFacts } from './access'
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
  inventory: 'Forest inventory',
  basins: 'Watersheds',
  views: 'Viewpoints',
  access: 'Nearby roads and mills',
} as const
export type Part = keyof typeof PARTS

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
  land?: LandFacts
  volumeM3?: number
  volumeText?: string
  fuelText?: string
  basins?: BasinFacts[]
  viewpoints?: Viewpoint[]
  /** The way in and the haul out. Absent from records read before it was looked up. */
  access?: AccessFacts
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

/** A record kept before the way in was looked up, which needs only that. */
export const lacksAccess = (facts: BlockFacts) => !facts.access && !facts.missing.some((m) => m.part === 'access')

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
