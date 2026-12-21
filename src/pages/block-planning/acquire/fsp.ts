/**
 * The forest stewardship plan a block's permit relied on, as far as public data names it, for the
 * review step's FSP panel. Every read is on the reviewer's click and kept for the session only.
 *
 * - **Units over the block**: the ground catalogue's `fsp-fdu` layer, read by the block's own
 *   parts through the ground screen's reader (`readGroundLayer`) with the catalogue's own
 *   instruments, or taken from a ground read already kept for the block.
 * - **Amendments**: the same layer and fields, asked by `FSP_ID` for every status (approved,
 *   previous, submitted), so each plan's amendment history shows as the layer holds it. The layer
 *   misses amendments: the first held is printed, a skipped number is flagged, and the amendment
 *   approved by a stated permit issue date is a candidate, never the answer.
 * - **Stocking standards**: the opening's `STANDARDS_REGIME_ID`s from RESULTS, to find in the
 *   plan's stocking standards, which names the plan; never its amendment.
 *
 * No holder's or plan's name is requested or kept: every record is cut to the catalogue's fields
 * on arrival (`keepFields`). DOM- and network-free: `fetch` is passed in.
 */
import { groundLayer, groundInstrument } from '@/lib/legal/groundInstruments'
import { isArea, readGroundLayer, valueText } from '@/lib/legal/groundLayerRead'
import { keepFields, wfsRead, type Fetch, type Shape } from '@/lib/forestry/wfsReads'
import { MIN_GROUND_OVERLAP_HA, type GroundOverlay } from '../ground/groundRead'
import { STANDARDS_UNIT_LAYER } from '../ground/precedent'
import { SLIVER_HA } from '../ground/record'
import { dedupeUnits, FSP_INSTRUMENTS, FSP_LAYER, rankUnits, type FspUnit } from '@/lib/legal/ground/fspUnits'

export * from '@/lib/legal/ground/fspUnits'
export { fspHistory, type FspHistory, type FspAmendment } from './fspHistory'

export const MAX_FSP_ROWS = 2000
export const STANDARDS_FIELDS = ['OPENING_ID', 'STANDARDS_UNIT_ID', 'STANDARDS_REGIME_ID', 'VARIANCE_IND'] as const

/**
 * Reads the plans' units over the footprint through the ground screen's reader. With `measure`
 * (the ground read's overlay) each unit carries its overlap and share of the block, and a unit the
 * reader returns that shares less than `MIN_GROUND_OVERLAP_HA` is left out, as the ground read does.
 */
export async function readFspUnits({
  footprint,
  fetch,
  signal,
  measure,
}: {
  footprint: Shape
  fetch: Fetch
  signal?: AbortSignal
  measure?: GroundOverlay['measure']
}): Promise<{ units: FspUnit[]; truncated: boolean }> {
  const layer = groundLayer(FSP_LAYER)
  const instruments = FSP_INSTRUMENTS.map((id) => groundInstrument(id)).filter((x) => x !== undefined)
  if (!layer || instruments.length !== FSP_INSTRUMENTS.length) throw Error('The ground catalogue has no FSP layer.')
  const answer = await readGroundLayer({ layer, instruments, footprint, fetch, signal, cap: MAX_FSP_ROWS })
  const areas = answer.rows.map((r) => r.geometry).filter(isArea)
  const measured = measure && areas.length === answer.rows.length && areas.length ? measure(footprint, areas) : null
  const units = answer.rows.flatMap((row, i): FspUnit[] => {
    const fspId = valueText(row.properties.FSP_ID)
    if (!fspId) return []
    const overlapHa = measured?.eachHa[i]
    if (overlapHa !== undefined && overlapHa < MIN_GROUND_OVERLAP_HA) return []
    return [
      {
        fspId,
        fduId: valueText(row.properties.FDU_ID) ?? undefined,
        amendment: valueText(row.properties.FSP_AMENDMENT_NUMBER) ?? undefined,
        status: valueText(row.properties.LIFE_CYCLE_STATUS_CODE) ?? undefined,
        ...(overlapHa === undefined
          ? {}
          : {
              overlapHa,
              sharePercent: measured!.footprintHa > 0 ? Math.min(100, (overlapHa / measured!.footprintHa) * 100) : 0,
              ...(overlapHa < SLIVER_HA ? { sliver: true } : {}),
            }),
      },
    ]
  })
  return { units: rankUnits(dedupeUnits(units)), truncated: answer.status === 'truncated' }
}

/** Reads every status of the plans' rows by id, cut to the catalogue's fields (no names). */
export async function readFspAmendments({
  fspIds,
  fetch,
  signal,
}: {
  fspIds: readonly string[]
  fetch: Fetch
  signal?: AbortSignal
}): Promise<{ rows: Record<string, unknown>[]; truncated: boolean }> {
  const layer = groundLayer(FSP_LAYER)
  if (!layer) throw Error('The ground catalogue has no FSP layer.')
  const ids = [...new Set(fspIds)].filter((id) => /^\d{1,7}$/.test(id))
  if (!ids.length) return { rows: [], truncated: false }
  const fields = layer.fields.filter((f) => !/^LICENCE|MORE_LICENCE/.test(f))
  const answer = await wfsRead({
    fetch,
    signal,
    layer: layer.typeName,
    filter: `FSP_ID IN (${ids.join(',')})`,
    propertyName: fields.join(','),
    sortBy: layer.key,
    cap: MAX_FSP_ROWS,
  })
  return { rows: answer.features.map((f) => keepFields(f.properties, fields)), truncated: answer.truncated }
}

export interface StandardsRegime {
  unit: string
  regime: string
  variance: boolean
}

/** The opening's standards units and their regime ids, from RESULTS, cut to those fields. */
export async function readStandardsRegimes({
  opening,
  fetch,
  signal,
}: {
  opening: string
  fetch: Fetch
  signal?: AbortSignal
}): Promise<StandardsRegime[]> {
  if (!/^\d{1,10}$/.test(opening)) throw Error('A RESULTS opening id is a number.')
  const answer = await wfsRead({
    fetch,
    signal,
    layer: STANDARDS_UNIT_LAYER,
    filter: `OPENING_ID = ${opening}`,
    propertyName: STANDARDS_FIELDS.join(','),
    sortBy: 'STANDARDS_UNIT_ID',
    cap: 200,
  })
  return answer.features.flatMap((f) => {
    const p = keepFields(f.properties, STANDARDS_FIELDS)
    const regime = valueText(p.STANDARDS_REGIME_ID)
    return regime
      ? [{ unit: valueText(p.STANDARDS_UNIT_ID) ?? '?', regime, variance: valueText(p.VARIANCE_IND) === 'Y' }]
      : []
  })
}
