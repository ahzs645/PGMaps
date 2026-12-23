/**
 * Reads what surrounds a block beyond the cuts already made: how tall the trees in neighbouring
 * openings were when last surveyed, the blocks other companies have published on Forest Operations
 * Maps or hold a cutting permit for, and stands the province paid to treat. Only boxes and the block's outline are sent.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js'
import DistanceOp from 'jsts/org/locationtech/jts/operation/distance/DistanceOp.js'
import TopologyPreservingSimplifier from 'jsts/org/locationtech/jts/simplify/TopologyPreservingSimplifier.js'
import {
  area,
  intersection,
  intersects,
  manyUnion,
  SQ_M_PER_HA,
  toAlbers,
  toLngLat,
  type Shape,
} from '@/lib/geo/albersOverlay'
import { wfsRead, wfsPages, type Fetch, type RawFeature } from '@/lib/forestry/wfsReads'
import {
  GROWN_M,
  GROWN_SHARE,
  NEIGHBOUR_METRES,
  type Neighbour,
  type PublishedBlock,
  type SurveyedTrees,
  type TreatedStand,
} from './facts'
import { companyName, LEAST_OVERLAP_HA } from './published'

const hectares = (g: Geometry | null) => area(g) / SQ_M_PER_HA
const isShape = (g: RawFeature['geometry']): g is Shape => g?.type === 'Polygon' || g?.type === 'MultiPolygon'
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const yearOf = (value: unknown) => Number(text(value)?.slice(0, 4)) || undefined

/** A box round some shapes, grown by some metres, as DataBC's filter takes it. */
function boxFilter(field: string, shapes: readonly Shape[], metres: number) {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const shape of shapes)
    for (const rings of shape.type === 'Polygon' ? [shape.coordinates] : shape.coordinates)
      for (const [lng, lat] of rings[0]) {
        west = Math.min(west, lng)
        east = Math.max(east, lng)
        south = Math.min(south, lat)
        north = Math.max(north, lat)
      }
  const dy = metres / 111_000
  const dx = dy / Math.cos((north * Math.PI) / 180)
  const box = [west - dx, south - dy, east + dx, north + dy].map((n) => n.toFixed(5))
  return `BBOX(${field},${box.join(',')},'EPSG:4326')`
}

/** One surveyed piece of an opening. */
export interface Surveyed {
  ha: number
  year: number
  /** Average height of the leading species, in metres, and its age then. */
  height?: number
  age?: number
}
/** Shorter than this, trees have not found their pace, so nothing is carried forward from them. */
const LEAST_M = 1.3
/** Surveys of less of an opening than this say too little about it. */
const LEAST_SURVEYED = 0.5

/** When a surveyed piece reaches the height asked for. Growth so far is carried on, which is slow for young trees. */
function tallFrom({ year, height, age }: Surveyed) {
  if (height === undefined) return Infinity
  if (height >= GROWN_M) return year
  return age && height >= LEAST_M ? year + Math.ceil(((GROWN_M - height) * age) / height) : Infinity
}
/** What the surveys of one opening say about its trees, or nothing when they say too little. */
export function treesOf(openingHa: number, cut: number, pieces: readonly Surveyed[]): SurveyedTrees | undefined {
  const since = pieces.filter((p) => p.year > cut && p.ha > 0)
  const net = since.reduce((sum, p) => sum + p.ha, 0)
  if (net < openingHa * LEAST_SURVEYED) return
  const when = since.map((p) => ({ ha: p.ha, from: tallFrom(p) })).sort((a, b) => a.from - b.from)
  let tall = 0
  const from = when.find((p) => (tall += p.ha) >= net * GROWN_SHARE - 1e-9)?.from
  if (from === undefined || !Number.isFinite(from)) return
  const measured = since.filter((p) => p.height !== undefined)
  const surveyed = Math.max(...measured.map((p) => p.year))
  return {
    surveyed,
    height: measured.reduce((sum, p) => sum + p.ha * p.height!, 0) / measured.reduce((sum, p) => sum + p.ha, 0),
    from,
    ...(from > surveyed ? { projected: true as const } : {}),
  }
}

/** Ground in an opening that is not to be reforested: roads and rock, brush, and trees left standing. */
const NOT_REFORESTED = ['NP', 'NC', 'MAT']
export async function readTrees(
  openings: readonly (Pick<Neighbour, 'year' | 'ha'> & { geometry: Shape })[],
  fetch: Fetch,
  signal?: AbortSignal,
): Promise<(SurveyedTrees | undefined)[]> {
  if (!openings.length) return []
  const features = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_VEGETATION.RSLT_FOREST_COVER_SILV_SVW',
    filter: boxFilter(
      'GEOMETRY',
      openings.map((o) => o.geometry),
      0,
    ),
    propertyName:
      'GEOMETRY,FOREST_COVER_ID,STOCKING_STATUS_CODE,SILV_RESERVE_CODE,REFERENCE_YEAR,S_SPECIES_AGE_1,S_SPECIES_HEIGHT_1',
    sortBy: 'FOREST_COVER_ID',
    cap: 5000,
  })
  const surveys = features.flatMap(({ geometry, properties: p }) => {
    const year = number(p.REFERENCE_YEAR)
    if (!isShape(geometry) || !year || NOT_REFORESTED.includes(String(p.STOCKING_STATUS_CODE))) return []
    return [
      {
        shape: toAlbers(geometry),
        year,
        height: number(p.S_SPECIES_HEIGHT_1),
        age: number(p.S_SPECIES_AGE_1),
      },
    ]
  })
  return openings.map((opening) => {
    const shape = toAlbers(opening.geometry)
    const pieces = surveys.flatMap(({ shape: piece, ...survey }) =>
      intersects(shape, piece) ? [{ ...survey, ha: hectares(intersection(shape, piece)) }] : [],
    )
    return treesOf(opening.ha, opening.year, pieces)
  })
}

/** Most published blocks kept, those on the block first. */
const MOST_KEPT = 12

/** A block someone else has published or holds a permit for, with its full shape. */
export interface TheirBlock extends Omit<PublishedBlock, 'outline' | 'ha' | 'overlapHa'> {
  shape: Geometry
  overlap: Geometry | null
}
/** Permits last a few years, so one that has stood longer than this has most likely lapsed unrecorded. */
const PERMIT_YEARS = 5
/** Occupant and master licences to cut clear ground for other uses, often over a whole project area. */
const CLEARING = /^[LM]\d/

/** Blocks under an issued cutting permit with no logging recorded yet. */
async function readPermitted(block: Shape, fetch: Fetch, signal?: AbortSignal) {
  const features = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_TENURE.FTEN_CUT_BLOCK_POLY_SVW',
    // HB is a block approved for harvesting, HI an issued authority. The holder may be a person, so is not asked for.
    filter: `${boxFilter('GEOMETRY', [block], NEIGHBOUR_METRES)} AND BLOCK_STATUS_CODE='HB' AND HARVEST_AUTH_STATUS_CODE='HI'`,
    propertyName:
      'GEOMETRY,CUT_BLOCK_FOREST_FILE_ID,HARVEST_AUTH_CUTTING_PERMIT_ID,CUT_BLOCK_ID,BLOCK_STATUS_DATE,PLANNED_HARVEST_DATE,DISTURBANCE_START_DATE,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 2000,
  })
  const since = new Date().getFullYear() - PERMIT_YEARS
  return features.flatMap(({ geometry, properties: p }) => {
    const licence = text(p.CUT_BLOCK_FOREST_FILE_ID)
    if (!isShape(geometry) || !licence || CLEARING.test(licence) || text(p.DISTURBANCE_START_DATE)) return []
    if ((yearOf(p.BLOCK_STATUS_DATE) ?? 0) < since) return []
    const permit = text(p.HARVEST_AUTH_CUTTING_PERMIT_ID)
    return [
      {
        permit: permit ? `${licence} cutting permit ${permit}` : `licence ${licence}`,
        name: text(p.CUT_BLOCK_ID) ?? 'with no name',
        year: yearOf(p.PLANNED_HARVEST_DATE),
        shape: toAlbers(geometry),
      },
    ]
  })
}

/** Blocks on Forest Operations Maps. A block stays on the map as proposed once it is final, and again when it
 * is published anew, so a record counts only where no later one of its holder covers it. */
async function readMapped(block: Shape, fetch: Fetch, signal?: AbortSignal) {
  const features = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_TENURE.FOM_CUTBLOCK_SP',
    filter: boxFilter('SHAPE', [block], NEIGHBOUR_METRES),
    propertyName:
      'SHAPE,FOM_ID,CUT_BLOCK_ID,NAME,FSP_HOLDER_NAME,LIFECYCLE_STATUS,PLANNED_DEVELOPMENT_DATE,CREATE_DATE,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 2000,
  })
  const newest = ({ properties: p }: RawFeature) => String(p.CREATE_DATE) + (p.LIFECYCLE_STATUS === 'Final' ? 2 : 1)
  const kept: { properties: RawFeature['properties']; shape: Geometry }[] = []
  for (const { geometry, properties } of [...features].sort((a, b) => newest(b).localeCompare(newest(a)))) {
    if (!isShape(geometry)) continue
    const shape = toAlbers(geometry)
    const covered = kept
      .filter((k) => k.properties.FSP_HOLDER_NAME === properties.FSP_HOLDER_NAME && intersects(k.shape, shape))
      .reduce((sum, k) => sum + area(intersection(k.shape, shape)), 0)
    if (covered < area(shape) / 2) kept.push({ properties, shape })
  }
  // Records of one name are the parts of one block.
  const blocks = new Map<string, typeof kept>()
  for (const record of kept) {
    const { FSP_HOLDER_NAME: holder, NAME: name, CUT_BLOCK_ID: id } = record.properties
    const key = [holder, text(name) ?? 'record ' + id].join('\n')
    blocks.set(key, [...(blocks.get(key) ?? []), record])
  }
  return [...blocks.values()].flatMap((parts) => {
    const shape = manyUnion(parts.map((p) => p.shape))
    const { properties: p } = parts[0]
    return shape
      ? [
          {
            company: companyName(text(p.FSP_HOLDER_NAME) ?? 'Another company'),
            name: text(p.NAME) ?? 'with no name',
            final: p.LIFECYCLE_STATUS === 'Final',
            year: yearOf(p.PLANNED_DEVELOPMENT_DATE),
            shape,
          },
        ]
      : []
  })
}

/** Everything others have published or been permitted to cut, on or near the block. A block on both maps counts once. */
export async function readTheirBlocks(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<TheirBlock[]> {
  const [mapped, permitted] = await Promise.all([readMapped(block, fetch, signal), readPermitted(block, fetch, signal)])
  const all: Omit<TheirBlock, 'metres' | 'overlap'>[] = mapped
  for (const { permit, name, year, shape } of permitted) {
    const same = mapped.filter(
      (m) => intersects(m.shape, shape) && area(intersection(m.shape, shape)) > area(shape) / 2,
    )
    const published = same.find((m) => m.name === name) ?? same[0]
    if (published) Object.assign(published, { permit, final: true, year: year ?? published.year })
    else all.push({ name, final: true, permit, year, shape })
  }
  const own = toAlbers(block)
  return all.flatMap((b) => {
    const metres = DistanceOp.distance(own, b.shape)
    return metres > NEIGHBOUR_METRES ? [] : [{ ...b, metres, overlap: intersection(own, b.shape) }]
  })
}
export async function readPublished(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<PublishedBlock[]> {
  return (await readTheirBlocks(block, fetch, signal))
    .map(
      ({ shape, overlap, ...b }): PublishedBlock => ({
        ...b,
        ha: hectares(shape),
        overlapHa: hectares(overlap),
        outline: toLngLat(TopologyPreservingSimplifier.simplify(shape, 5)),
      }),
    )
    .sort((a, b) => b.overlapHa - a.overlapHa || a.metres - b.metres)
    .slice(0, MOST_KEPT)
}

const TREATMENTS: Record<string, string> = {
  Fertilization: 'fertilized',
  'Commercial thin': 'thinned',
  'Juvenile Spacing': 'spaced',
  Pruning: 'pruned',
}
export async function readTreated(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<TreatedStand[]> {
  const { features, truncated } = await wfsRead({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_VEGETATION.RSLT_SILV_INVESTMENT_SP',
    filter: boxFilter('SHAPE', [block], 0),
    propertyName:
      'SHAPE,ACTIVITY_DESCRIPTION,ATU_COMPLETION_DATE,PROTECT_UNTIL_DATE,HARVEST_PROTECTION_CRITERIA,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 500,
  })
  if (truncated) throw Error('More treated stands are mapped here than can be read at once.')
  const own = toAlbers(block)
  return features
    .flatMap(({ geometry, properties: p }): TreatedStand[] => {
      if (!isShape(geometry)) return []
      const overlapHa = hectares(intersection(own, toAlbers(geometry)))
      if (overlapHa < LEAST_OVERLAP_HA) return []
      const what = text(p.ACTIVITY_DESCRIPTION) ?? 'Treatment'
      const done = yearOf(p.ATU_COMPLETION_DATE)
      const until = text(p.PROTECT_UNTIL_DATE)?.slice(0, 10)
      const asks = text(p.HARVEST_PROTECTION_CRITERIA)
      return [
        {
          what: TREATMENTS[what] ?? what.toLowerCase(),
          ...(done ? { done } : {}),
          ...(until ? { until } : asks ? { asks } : {}),
          overlapHa,
        },
      ]
    })
    .sort((a, b) => (b.until ?? '').localeCompare(a.until ?? '') || b.overlapHa - a.overlapHa)
}
