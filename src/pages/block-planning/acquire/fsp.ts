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
import { SLIVER_HA, type GroundRead } from '../ground/record'

export const FSP_LAYER = 'fsp-fdu'
/** The catalogue's instruments read from the FDU layer: approved plans' units and those submitted. */
const FSP_INSTRUMENTS = ['fsp-forest-development-unit', 'fsp-forest-development-unit-submitted']
export const MAX_FSP_ROWS = 2000
export const STANDARDS_FIELDS = ['OPENING_ID', 'STANDARDS_UNIT_ID', 'STANDARDS_REGIME_ID', 'VARIANCE_IND'] as const

export interface FspUnit {
  fspId: string
  fduId?: string
  amendment?: string
  status?: string
  /** The area the unit shares with the block, in hectares; absent where the read did not measure it. */
  overlapHa?: number
  /** That area as a share of the block, in percent. */
  sharePercent?: number
  /** The unit touches the block by less than `SLIVER_HA`: the two boundaries meeting, not the block inside it. */
  sliver?: boolean
}

export interface FspAmendment {
  number: number
  status: string
  approved?: string
  decided?: string
  starts?: string
  ends?: string
}

export interface FspHistory {
  fspId: string
  amendments: FspAmendment[]
  /** Numbers between the first and last held that the layer skips. */
  skipped: number[]
  /** The first amendment the layer holds, when it is not the original plan. */
  firstHeld?: number
  /** The latest amendment approved on or before the stated permit issue date, as the layer holds them. */
  atIssue?: FspAmendment
}

const date = (v: unknown) => {
  const t = valueText(v)
  return t ? t.replace(/Z$/, '').slice(0, 10) : undefined
}

/** The plans' units a ground read already holds for the block, one per plan and unit. */
export function unitsFromGroundRead(read: GroundRead | undefined): FspUnit[] | null {
  if (!read) return null
  const rows = read.instruments.filter((r) => FSP_INSTRUMENTS.includes(r.instrument) && r.status !== 'failed')
  if (rows.length < FSP_INSTRUMENTS.length) return null
  const out: FspUnit[] = []
  for (const r of rows) {
    const status = r.instrument.endsWith('submitted') ? 'SUBMITTED' : 'APPROVED'
    for (const f of r.features) {
      const get = (label: string) => f.identifiers.find((i) => i.label === label)?.value
      const fspId = get('FSP')
      if (!fspId) continue
      out.push({
        fspId,
        fduId: get('FDU'),
        amendment: get('Amendment'),
        status,
        overlapHa: f.overlapHa,
        sharePercent: f.sharePercent,
      })
    }
    for (const s of r.slivers ?? []) {
      const ids = sliverIds(s.id)
      if (ids) out.push({ ...ids, status, overlapHa: s.overlapM2 / 10_000, sliver: true })
    }
  }
  return rankUnits(dedupe(out))
}

/** A share of the block, with as many decimals as it takes to show a small share as more than nothing. */
export function shareText(percent: number): string {
  if (percent >= 99.95 && percent < 100) return `${percent.toFixed(3)}%`
  if (percent >= 1 || percent === 0) return `${percent.toFixed(1)}%`
  return percent >= 0.1 ? `${percent.toFixed(2)}%` : `${percent.toFixed(3)}%`
}

/** A sliver keeps only its printed id, "<label> <FSP_ID> <FDU_ID>" (`describeFeature`); read the ids back. */
function sliverIds(id: string): { fspId: string; fduId?: string } | null {
  const label = groundLayer(FSP_LAYER)?.feature.id.label
  if (!label || !id.startsWith(label + ' ')) return null
  const [fspId, fduId] = id.slice(label.length + 1).split(' ')
  return fspId ? { fspId, ...(fduId ? { fduId } : {}) } : null
}

/** One entry per plan, unit and status; where the layer holds several amendments of a unit, the largest overlap. */
const dedupe = (units: FspUnit[]) => {
  const byKey = new Map<string, FspUnit>()
  for (const u of units) {
    const key = `${u.fspId}|${u.fduId ?? ''}|${u.status ?? ''}`
    const held = byKey.get(key)
    if (!held || (u.overlapHa ?? -1) > (held.overlapHa ?? -1)) byKey.set(key, u)
  }
  return [...byKey.values()]
}

/**
 * Plans in order of the most of the block one of their units covers, then each plan's units by
 * their share; unmeasured units after measured ones. The order is for reading only: a map overlap
 * says where a plan's units lie, never which plan the permit relied on.
 */
export function rankUnits(units: FspUnit[]): FspUnit[] {
  const best = new Map<string, number>()
  for (const u of units) best.set(u.fspId, Math.max(best.get(u.fspId) ?? -1, u.overlapHa ?? -1))
  return [...units].sort(
    (a, b) =>
      best.get(b.fspId)! - best.get(a.fspId)! ||
      a.fspId.localeCompare(b.fspId, undefined, { numeric: true }) ||
      (b.overlapHa ?? -1) - (a.overlapHa ?? -1) ||
      (a.fduId ?? '').localeCompare(b.fduId ?? '', undefined, { numeric: true }),
  )
}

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
  return { units: rankUnits(dedupe(units)), truncated: answer.status === 'truncated' }
}

/** Each plan's amendments as the layer's rows hold them; `permitIssued` picks the candidate in force then. */
export function fspHistory(fspId: string, rows: readonly Record<string, unknown>[], permitIssued?: string): FspHistory {
  const byNumber = new Map<number, FspAmendment>()
  for (const p of rows) {
    if (valueText(p.FSP_ID) !== fspId) continue
    const n = Number(valueText(p.FSP_AMENDMENT_NUMBER))
    if (!Number.isInteger(n) || n < 0) continue
    const status = valueText(p.LIFE_CYCLE_STATUS_CODE) ?? 'UNKNOWN'
    const previous = byNumber.get(n)
    // An amendment's rows can differ by unit; the approved row's dates win over another status's.
    if (previous && previous.status === 'APPROVED') continue
    byNumber.set(n, {
      number: n,
      status,
      approved: date(p.AMENDMENT_APPROVAL_DATE),
      decided: date(p.PLAN_DECISION_DATE),
      starts: date(p.PLAN_START_DATE),
      ends: date(p.PLAN_END_DATE),
    })
  }
  const amendments = [...byNumber.values()].sort((a, b) => a.number - b.number)
  const numbers = amendments.map((a) => a.number)
  const skipped: number[] = []
  for (let n = numbers[0]; n < numbers[numbers.length - 1]; n++) if (!numbers.includes(n)) skipped.push(n)
  const first = numbers[0]
  const atIssue = permitIssued
    ? amendments
        .filter(
          (a) => a.status !== 'SUBMITTED' && (a.approved ?? a.decided) && (a.approved ?? a.decided)! <= permitIssued,
        )
        .at(-1)
    : undefined
  return {
    fspId,
    amendments,
    skipped,
    ...(first !== undefined && first > 0 ? { firstHeld: first } : {}),
    ...(atIssue ? { atIssue } : {}),
  }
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
