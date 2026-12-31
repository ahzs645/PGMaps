/**
 * Streams, wetlands and lakes on and beside a block: the class each one likely has, and how wide a
 * strip of trees that class keeps (Forest Planning and Practices Regulation, ss. 47 to 49).
 *
 * A class here is an estimate. Every stream is taken to have fish, so none is suggested as S5 or S6,
 * and a width near the edge of its class says which other classes it could be. A field visit settles it.
 *
 * DOM- and network-free.
 */
import { classEdgesNear, FISH_STREAM_EDGES_M } from '@/lib/watershed/modelledWidth'
import { RIPARIAN_WIDTHS, suggestRiparianClass, type RiparianClass } from '@/lib/watershed/streamClass'

export type WetlandClass = 'W1' | 'W2' | 'W3' | 'W4' | 'W5'
export type LakeClass = 'L1-A' | 'L1-B' | 'L2' | 'L3' | 'L4'
export type WaterClass = RiparianClass | WetlandClass | LakeClass

/** Least widths of the reserve and management zones on each side, in metres of slope distance. */
export const ZONES: Record<WaterClass, { reserveM: number; managementM: number }> = {
  ...RIPARIAN_WIDTHS,
  W1: { reserveM: 10, managementM: 40 },
  W2: { reserveM: 10, managementM: 20 },
  W3: { reserveM: 0, managementM: 30 },
  W4: { reserveM: 0, managementM: 30 },
  W5: { reserveM: 10, managementM: 40 },
  'L1-A': { reserveM: 0, managementM: 0 },
  'L1-B': { reserveM: 10, managementM: 0 },
  L2: { reserveM: 10, managementM: 20 },
  L3: { reserveM: 0, managementM: 30 },
  L4: { reserveM: 0, managementM: 30 },
}
/** The widest strip any class keeps, reserve and management zone together. */
export const WIDEST_M = Math.max(...Object.values(ZONES).map((z) => z.reserveM + z.managementM))

/** One stream, river, wetland or lake whose zones reach the block. A stream is split where its class changes. */
export interface WaterBody {
  kind: 'stream' | 'river' | 'wetland' | 'lake'
  name?: string
  /** Absent where its width is not known, or where it is too small to have a class. */
  class?: WaterClass
  /** Other classes it could be, because its width is unknown or close to an edge. */
  could?: WaterClass[]
  widthM?: number
  /** A crew measured the width. Otherwise it is worked out from the ground upstream. */
  field?: true
  /** Its whole size, for a wetland or lake. */
  ha?: number
  /** Metres of stream inside the block, or hectares of water. */
  insideM?: number
  insideHa?: number
  /** Gap to the block. */
  metres: number
}
/** Ground left in a strip narrower than this is hard to log on its own. PGMaps' own figure. */
export const NARROW_M = 100
export interface StreamSplit {
  /** Hectares of each piece the streams divide the block into, largest first. */
  pieces: number[]
  /** Hectares of those pieces in strips narrower than `NARROW_M`. */
  narrowHa: number
}
export interface WaterFacts {
  bodies: WaterBody[]
  /** Hectares of the block under water and its reserve: as classed, and the least and most the widths allow. */
  reserveHa: number
  leastHa: number
  mostHa: number
  /** Hectares in management zones beyond the reserve, as classed. */
  managementHa: number
  /** What the sketch draws: the reserve inside the block, wetlands and lakes, and the stream lines. */
  reserve?: GeoJSON.Polygon | GeoJSON.MultiPolygon
  ponds?: GeoJSON.Polygon | GeoJSON.MultiPolygon
  /** How far past the block `ponds` reaches. Absent on a record that kept only what is inside. */
  drawnM?: number
  lines: GeoJSON.Position[][]
  /** What the streams and the likely reserves leave to log. Absent from records read before it was measured. */
  split?: StreamSplit
  /** The stream widths could not be read, so no stream has a class. */
  noWidths?: true
}

/** Stands for the likely reserve where ground to take out of a block is named (`Answer.closed`). */
export const RESERVES = 'riparian-reserves'

const BY_WIDTH: RiparianClass[] = ['S4', 'S3', 'S2', 'S1-B']

/** The class a fish stream of some width has, and the others it could be. */
export function streamClasses(
  widthM: number | undefined,
  order: number | undefined,
  { field = false, river = false }: { field?: boolean; river?: boolean } = {},
): Pick<WaterBody, 'class' | 'could'> {
  // Small headwaters are rarely 5 m wide. A larger stream of unknown width may be.
  if (widthM === undefined) return { could: BY_WIDTH.slice(0, order !== undefined && order <= 2 ? 2 : 3) }
  const own = suggestRiparianClass({
    channelWidthM: widthM,
    fish: 'presumed',
    communityWatershed: 'unresolved',
    // The 100 m of S1-A is an average over a kilometre, which only a mapped river's own width comes near.
    ...(river ? { oneKmAverageWidthM: widthM } : {}),
  } as Parameters<typeof suggestRiparianClass>[0]).riparianClass!
  const near = field ? [] : classEdgesNear(widthM).filter((e) => (FISH_STREAM_EDGES_M as readonly number[]).includes(e))
  const could = near.map((edge) => {
    const above = FISH_STREAM_EDGES_M.indexOf(edge as (typeof FISH_STREAM_EDGES_M)[number]) + 1
    return BY_WIDTH[widthM < edge ? above : above - 1]
  })
  return { class: own, ...(could.length ? { could } : {}) }
}

/** Dry zones where a wetland or lake of 1 to 5 ha keeps a reserve, and a smaller one still has a class. */
const DRY = { any: ['PP', 'BG'], IDF: ['xh', 'xw', 'xm'], CWH: ['xm', 'dm', 'ds'] }
/** The least size with a class in the zone, or null where the zone is not one of the dry ones. */
function dryFloor(zone?: { zone: string; subzone: string }) {
  if (!zone) return null
  if (DRY.any.includes(zone.zone) || (zone.zone === 'IDF' && DRY.IDF.includes(zone.subzone))) return 0.25
  return zone.zone === 'CDF' || (zone.zone === 'CWH' && DRY.CWH.includes(zone.subzone)) ? 0.5 : null
}
export function wetlandClass(ha: number, zone?: { zone: string; subzone: string }): WetlandClass | undefined {
  const floor = dryFloor(zone)
  if (ha > 5) return 'W1'
  if (ha >= 1) return floor === null ? 'W3' : 'W2'
  return floor !== null && ha >= floor ? 'W4' : undefined
}
export function lakeClass(ha: number, zone?: { zone: string; subzone: string }): LakeClass | undefined {
  const floor = dryFloor(zone)
  if (ha >= 1000) return 'L1-A'
  if (ha > 5) return 'L1-B'
  if (ha >= 1) return floor === null ? 'L3' : 'L2'
  return floor !== null && ha >= floor ? 'L4' : undefined
}

/** How close two wetlands lie to count as one (s. 48(2)): both over 5 ha, one of them, or neither. */
const togetherM = (a: number, b: number) => (a > 5 && b > 5 ? 100 : a > 5 || b > 5 ? 80 : 60)
/** The wetlands that count together as one W5: near each other, and 5 ha or more between them. */
export function wetlandComplexes(sizes: readonly number[], gap: (a: number, b: number) => number): Set<number> {
  const group = sizes.map((_, i) => i)
  const root = (i: number): number => (group[i] === i ? i : root(group[i]))
  for (let a = 0; a < sizes.length; a++)
    for (let b = a + 1; b < sizes.length; b++)
      if (root(a) !== root(b) && gap(a, b) <= togetherM(sizes[a], sizes[b])) group[root(b)] = root(a)
  const members = new Map<number, number[]>()
  sizes.forEach((_, i) => members.set(root(i), [...(members.get(root(i)) ?? []), i]))
  return new Set(
    [...members.values()].filter((m) => m.length > 1 && m.reduce((sum, i) => sum + sizes[i], 0) >= 5).flat(),
  )
}

/** The reserve widths to try for a body: as classed, the least and the most it could be. */
export function reserveWidths(body: Pick<WaterBody, 'class' | 'could'>) {
  const all = [...(body.class ? [body.class] : []), ...(body.could ?? [])].map((c) => ZONES[c].reserveM)
  return {
    likely: body.class ? ZONES[body.class].reserveM : 0,
    least: all.length ? Math.min(...all) : 0,
    most: all.length ? Math.max(...all) : 0,
  }
}
