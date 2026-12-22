/**
 * The forest stewardship plans whose units a ground read maps over a shape (the ground catalogue's
 * `fsp-fdu` layer, its approved and submitted units), shared by the block planner's plan panel and
 * the legal review tool. A map overlap says where a plan's units lie, never which plan a permit
 * relied on. DOM- and network-free.
 */
import { groundLayer } from '../groundInstruments'
import type { GroundRead } from './groundRecord'

/** The ground catalogue's layer of forest development units. */
export const FSP_LAYER = 'fsp-fdu'
/** The catalogue's instruments read from the FDU layer: approved plans' units and those submitted. */
export const FSP_INSTRUMENTS = ['fsp-forest-development-unit', 'fsp-forest-development-unit-submitted']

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

/** Only a dated read can supply PREVIOUS. Never resolve a conflict by overlap or draft number. */
export function mappedFspAmendment(units: readonly FspUnit[] | null, id: string) {
  const candidates = (units ?? []).filter(
    (u) => u.fspId === id && !u.sliver && (u.status === 'APPROVED' || u.status === 'PREVIOUS'),
  )
  const first = candidates[0]
  if (
    !first?.amendment ||
    !/^\d+$/.test(first.amendment) ||
    candidates.some((u) => u.amendment !== first.amendment || u.status !== first.status)
  )
    return
  return { number: first.amendment, previous: first.status === 'PREVIOUS' }
}

/** The units a complete ground read holds for the block. */
export function unitsFromGroundRead(read: GroundRead | undefined): FspUnit[] | null {
  if (!read) return null
  const required = read.asOf ? FSP_INSTRUMENTS.slice(0, 1) : FSP_INSTRUMENTS
  const rows = read.instruments.filter((r) => required.includes(r.instrument) && r.status === 'read')
  if (!required.every((id) => rows.some((r) => r.instrument === id))) return null
  const unresolved = read.asOf?.layers.find((l) => l.layer === FSP_LAYER)?.unmapped ?? []
  const out: FspUnit[] = []
  for (const r of rows) {
    const status = r.instrument.endsWith('submitted') ? 'SUBMITTED' : 'APPROVED'
    for (const f of r.features) {
      const get = (label: string) => f.identifiers.find((i) => i.label === label)?.value
      const fspId = get('FSP')
      if (!fspId) continue
      const recorded = f.details
        .find((d) => d.startsWith('Status: '))
        ?.slice(8)
        .trim()
      const conflict =
        (!read.asOf && recorded && recorded !== status) || unresolved.some((x) => x.startsWith('FSP ' + fspId + ':'))
      out.push({
        fspId,
        fduId: get('FDU'),
        amendment: get('Amendment'),
        status: conflict ? 'UNRESOLVED' : (recorded ?? (read.asOf ? 'UNKNOWN' : status)),
        overlapHa: f.overlapHa,
        sharePercent: f.sharePercent,
      })
    }
    for (const s of r.slivers ?? []) {
      const ids = sliverIds(s.id)
      if (ids) out.push({ ...ids, status, overlapHa: s.overlapM2 / 10_000, sliver: true })
    }
  }
  return rankUnits(dedupeUnits(out))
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

/** One entry per plan, unit, status and amendment, keeping the largest duplicate overlap. */
export const dedupeUnits = (units: FspUnit[]) => {
  const byKey = new Map<string, FspUnit>()
  for (const u of units) {
    const key = `${u.fspId}|${u.fduId ?? ''}|${u.status ?? ''}|${u.amendment ?? ''}`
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

/** Plans whose term has not ended on the day the ground was read. */
export function plansInForce(read: GroundRead | undefined): FspUnit[] | null {
  const units = unitsFromGroundRead(read)
  if (!units || !read) return null
  const ended = new Set(
    read.instruments
      .filter((r) => r.instrument === 'fsp-forest-development-unit')
      .flatMap((r) => r.features)
      .filter((f) => f.details.some((d) => d.startsWith('Term ends: ') && d.slice(11, 21) < read.readOn))
      .map((f) => ['FSP', 'FDU', 'Amendment'].map((l) => f.identifiers.find((i) => i.label === l)?.value).join('|')),
  )
  return units.filter(
    (u) => u.status === 'APPROVED' && !u.sliver && !ended.has([u.fspId, u.fduId, u.amendment].join('|')),
  )
}
