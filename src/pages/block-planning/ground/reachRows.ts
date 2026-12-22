/**
 * What a ground read found, as rows: one an instrument, or one an order and answer where a winter
 * range's or habitat area's order was read. Step 5's reach table and its summary read these, so both
 * say the same of the block. A screen, never a legal determination. DOM- and network-free.
 */
import { groundInstrument, type GroundInstrument } from '@/lib/legal/groundInstruments'
import { nearText, type GroundInstrumentRead, type GroundRead } from './record'
import { wildlifeRows } from './wildlifeMeasures'

export interface FoundInstrument {
  read: GroundInstrumentRead
  instrument: GroundInstrument
}

export interface ReachRow {
  key: string
  instrument: GroundInstrument
  title: string
  sub: string
  /** The part of the block it covers, 0 to 100; null for a line or point, which has no area. */
  share: number | null
  reach: GroundInstrument['reach']
  binds: GroundInstrument['binds']
}

export const ha = (v: number) => (v > 0 && v < 0.01 ? '<0.01' : v.toFixed(2))

/** The instruments a read found something of. */
export const foundInstruments = (read: GroundRead | undefined): FoundInstrument[] =>
  (read?.instruments ?? []).flatMap((r) => {
    const instrument = groundInstrument(r.instrument)
    return instrument && r.features.length ? [{ read: r, instrument }] : []
  })

export function reachRows(read: GroundRead | undefined): ReachRow[] {
  const share = (v: number) => (read && read.footprintHa > 0 ? (v / read.footprintHa) * 100 : 0)
  return foundInstruments(read).flatMap(({ read: r, instrument }): ReachRow[] => {
    const own = wildlifeRows(instrument, r)
    if (!own)
      return [
        {
          key: instrument.id,
          instrument,
          title: instrument.label,
          sub: r.near ? nearText(r.near) : `${ha(r.coveredHa)} ha · ${share(r.coveredHa).toFixed(1)}% of the block`,
          share: r.near ? null : share(r.coveredHa),
          reach: instrument.reach,
          binds: instrument.binds,
        },
      ]
    return own.map((w) => ({
      key: w.key,
      instrument,
      title: `${instrument.label} · ${w.label}`,
      sub: `${w.features.map((f) => f.id).join(', ')} · ${ha(w.overlapHa)} ha · ${share(w.overlapHa).toFixed(1)}% of the block${w.status === 'read' ? ' · order read' : ''}`,
      share: share(w.overlapHa),
      reach: w.reach,
      binds: w.binds,
    }))
  })
}

const WEIGHT = { governs: 0, conditions: 1, unknown: 2, 'no-reach': 3 } as const

/**
 * The rows that can reach a harvest, the strongest and widest first, and how many cannot. An answer
 * that turns on terms that are not public is kept as unknown, never dropped.
 */
export function harvestReach(rows: readonly ReachRow[]) {
  const bearing = rows
    .filter((r) => r.reach.harvest.state !== 'no-reach')
    .sort((a, b) => WEIGHT[a.reach.harvest.state] - WEIGHT[b.reach.harvest.state] || (b.share ?? 0) - (a.share ?? 0))
  return { bearing, others: rows.length - bearing.length }
}

/** What the read asks DataBC for and what its answer is worth: the section's (i). */
export const GROUND_READ_HELP =
  'Reads the legal instruments DataBC maps on this block shape: Land Act reserves, withdrawals, designated use ' +
  'areas, leases, licences, rights of way, notations of interest and applications; the Agricultural Land ' +
  'Reserve; legal land use objectives (the Omineca and Robson Valley ADA orders among them) and OGMAs; ungulate ' +
  'winter ranges and wildlife habitat areas; range tenures; parks, ecological reserves and protected areas; ' +
  'private parcels; community watersheds; mineral and placer tenures; water licences near the block; woodlots, ' +
  'community forests, First Nations woodland licences and tree farm licences; recreation sites and trails; ' +
  "scenic areas and visual quality objectives; federal critical habitat; and forest stewardship plans' " +
  'development units and identified areas. For each one found it shows what it can reach for harvest, ' +
  'replanting, roads and grazing, with the provision each answer rests on. This is a screen, never a legal ' +
  'determination: it decides no fact, and an instrument that is not mapped can still apply.'
