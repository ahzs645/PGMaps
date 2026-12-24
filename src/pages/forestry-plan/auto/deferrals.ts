/**
 * The proposed old growth deferral areas on a block. The province's map shows what was proposed and
 * what has been checked in the field since. It is not a list of the deferrals in force, so nothing here
 * closes ground to harvest.
 *
 * DOM- and network-free: `fetch` is passed in.
 */
import { area, intersection, manyUnion, SQ_M_PER_HA, toAlbers, type Shape } from '@/lib/geo/albersOverlay'
import { wfsPages, type Fetch } from '@/lib/forestry/wfsReads'
import { boxFilter, isShape } from './boxes'
import type { Deferrals } from './facts'

/** Stands for them where ground to take out of a block is named (`Answer.closed`). */
export const DEFERRALS = 'old-growth-deferrals'
/** The same without big-treed old growth, which many districts still harvest. */
export const RAREST = 'ancient-and-remnant-deferrals'
export const BIG_TREED = 'big-treed old growth'

async function readRecords(block: Shape, fetch: Fetch, signal?: AbortSignal) {
  const own = toAlbers(block)
  const features = await wfsPages({
    fetch,
    signal,
    layer: 'pub:WHSE_FOREST_VEGETATION.OGSR_PRIORITY_DEF_AREA_CUR_SP',
    filter: boxFilter('SHAPE', [block], 0),
    propertyName: 'SHAPE,ANCIENT_FOREST_IND,REMNANT_OLD_ECOSYS_IND,FIELD_VERIFIED_IND,REPLACEMENT_AREA_IND,OBJECTID',
    sortBy: 'OBJECTID',
    cap: 2000,
  })
  return features.flatMap(({ geometry, properties: p }) => {
    if (!isShape(geometry)) return []
    const overlap = intersection(own, toAlbers(geometry))
    if (!overlap) return []
    const what =
      p.REPLACEMENT_AREA_IND === 'Y'
        ? 'a replacement area'
        : p.ANCIENT_FOREST_IND === 'Y'
          ? 'ancient forest'
          : p.REMNANT_OLD_ECOSYS_IND === 'Y'
            ? 'a remnant of old forest'
            : BIG_TREED
    return [{ geometry, overlap, what, checked: p.FIELD_VERIFIED_IND === 'Y' }]
  })
}
export async function readDeferrals(block: Shape, fetch: Fetch, signal?: AbortSignal): Promise<Deferrals> {
  const records = await readRecords(block, fetch, signal)
  const hectares = (rows: typeof records) => area(manyUnion(rows.map((r) => r.overlap))) / SQ_M_PER_HA
  const kinds = [...new Set(records.map((r) => r.what))]
    .map((what) => ({ what, ha: hectares(records.filter((r) => r.what === what)) }))
    .sort((a, b) => b.ha - a.ha)
  return { ha: hectares(records), checkedHa: hectares(records.filter((r) => r.checked)), kinds }
}
/** Their shapes, for taking out of the block. */
export const readDeferralShapes = async (block: Shape, fetch: Fetch, signal?: AbortSignal) =>
  (await readRecords(block, fetch, signal)).map((r) => r.geometry)
export const readRarestShapes = async (block: Shape, fetch: Fetch, signal?: AbortSignal) =>
  (await readRecords(block, fetch, signal)).flatMap((r) => (r.what === BIG_TREED ? [] : [r.geometry]))
