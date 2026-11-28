/**
 * What the block's ground read (*On this ground*, `ground/groundRead.ts`) offers the questions that
 * ask whether an order covering only part of the region reaches the block: a candidate answer, with
 * the mapped records it rests on, for the Mackenzie landscape biodiversity order (`applies`, its
 * Wildlands units), the Obo River and Fox order, the Mugaha Marsh sensitive area and the Prince
 * George candidate old forest areas, and, through `oldGrowthCandidates.ts`, the old growth release's
 * district and TSA gates, the provincial order's listed unit and emphasis, and a legal OGMA's order. A candidate is never an answer: the reviewer's **Use** sets the
 * fact. A layer that was not read offers nothing and says so; nothing mapped is offered as "nothing
 * mapped", never as proof, because the layers are records of the orders, not the orders.
 *
 * The Mackenzie order "appl[ies] to all Crown land in the Mackenzie Forest District, except for lands
 * covered by woodlot licences, research forests or community forests licences that are 600 hectares or
 * smaller" (1.2), so its question asks about the part of the block on that ground: a block split
 * across Crown land, a woodlot and a community forest is offered Yes with the shares beside it.
 *
 * DOM- and network-free.
 */
import { MACKENZIE_UNITS, DROPPED_IN_2010 } from '../oldForest/mackenzieUnits'
import { SLIVER_HA, type GroundContextRead, type GroundFeature, type GroundRead } from '../ground/record'
import { WHOLE_SHARE_PERCENT } from './landCandidates'
import { oldGrowthCandidates } from './oldGrowthCandidates'

export const MACKENZIE_INSTRUMENT = 'bc.mackenzie.biodiversity'
export const OLD_GROWTH_INSTRUMENT = 'bc.omineca.old-growth'

/**
 * The Wildlands landscape units the Mackenzie order's Guidance 6 names, by DataBC's
 * `LANDSCAPE_UNIT_PROVID` (`RMP_LANDSCAPE_UNIT_SVW`, read 28 November 2026, one record each).
 */
export const WILDLANDS_UNITS: Readonly<Record<number, string>> = {
  1487: 'Bluff Creek',
  1491: 'Braid',
  1565: 'Frog',
  1667: 'McCusker',
  1700: 'North Firesteel',
  1764: 'South Firesteel',
  1800: 'Upper Akie River',
  1801: 'Upper Gataga',
  1805: 'Upper Pelly',
  1811: 'Wicked River',
}

/** The Obo River and Fox landscape units the 2002 order covers, by `LANDSCAPE_UNIT_PROVID`. */
export const OBO_FOX_UNITS: Readonly<Record<number, string>> = { 1703: 'Obo River', 1562: 'Fox' }

/** The Mugaha Marsh plan's name on DataBC's legal objectives layer (`RMP_PLAN_LEGAL_POLY_SVW`). */
export const MUGAHA_PLAN = 'Mugaha Marsh Sensitive Area Plan'

/** The landscape units the Mackenzie order's tables and lists name, all inside the Mackenzie district. */
const MACKENZIE_PROVIDS = new Set<number>([
  ...MACKENZIE_UNITS.flatMap((u) => [...u.landscapeUnits.map((l) => l.provid), ...(u.park ? [u.park.provid] : [])]),
  ...Object.keys(WILDLANDS_UNITS).map(Number),
])
/** The units the 2010 amendment dropped from Table 2: still in the district, named here by their printed names. */
const DROPPED_NAMES = new Set(DROPPED_IN_2010.flatMap((group) => group.split(',').map((n) => n.trim().toLowerCase())))

export interface AreaOffer {
  /** The instrument whose fact it answers. */
  instrument: string
  fact: string
  /** A yes or no, or a choice's text (`ogma-order`, `nsog-emphasis`). */
  value: boolean | string
  /** What the offer rests on, as the read holds it. */
  basis: string
}

export interface AreaCandidates {
  readOn: string
  offers: AreaOffer[]
  /** What the read could not settle, by `instrument:fact`. */
  notes: Record<string, string[]>
}

const pct = (share: number) => `${share >= 10 ? share.toFixed(0) : share.toFixed(1)}%`
/** A landscape unit's provincial id, from the identifiers the catalogue keeps (`landscape-units`). */
const provid = (f: GroundFeature) => Number(f.identifiers.find((i) => i.label === 'Provincial id')?.value ?? NaN)
/** The features that are on the block, not only touching it by a sliver. */
const onBlock = (features: GroundFeature[]) => features.filter((f) => f.overlapHa >= SLIVER_HA)
const unitList = (features: GroundFeature[]) => features.map((f) => `${f.name} (${pct(f.sharePercent)})`).join(', ')
const shareOf = (read: { coveredHa: number } | undefined, footprintHa: number) =>
  read && footprintHa > 0 && read.coveredHa >= SLIVER_HA ? Math.min(100, (read.coveredHa / footprintHa) * 100) : 0

/** The candidates a current ground read offers; `null` when there is no read to offer from. */
export function orderAreaCandidates(read: GroundRead | undefined): AreaCandidates | null {
  if (!read) return null
  const offers: AreaOffer[] = []
  const notes: Record<string, string[]> = {}
  const note = (instrument: string, fact: string, text: string) => (notes[`${instrument}:${fact}`] ??= []).push(text)
  const instrument = (id: string) => read.instruments.find((r) => r.instrument === id)
  const units: GroundContextRead | undefined = read.context?.find((c) => c.layer === 'landscape-units')

  // Landscape units: the Mackenzie order's own units and Wildlands, and the Obo River and Fox order.
  const unitFacts = [
    [MACKENZIE_INSTRUMENT, 'applies'],
    [MACKENZIE_INSTRUMENT, 'wildlands'],
    [OLD_GROWTH_INSTRUMENT, 'obo-fox'],
  ] as const
  if (!units || units.status === 'failed') {
    for (const [i, fact] of unitFacts)
      note(
        i,
        fact,
        `Not read: landscape units${units ? '' : ' (this read was made before they were read; read the ground again)'}. Nothing is offered until they are.`,
      )
  } else {
    const mapped = onBlock(units.features)
    if (units.status === 'truncated')
      for (const [i, fact] of unitFacts) note(i, fact, 'The layer holds more records here than were kept.')
    if (!mapped.length) {
      for (const [i, fact] of unitFacts)
        note(i, fact, 'No landscape unit is mapped on the block, so nothing is offered: check the unit on the map.')
    } else {
      const named = unitList(mapped)
      const inSet = (set: (f: GroundFeature) => boolean) => mapped.filter(set)
      // Wildlands.
      const wild = inSet((f) => provid(f) in WILDLANDS_UNITS)
      offers.push({
        instrument: MACKENZIE_INSTRUMENT,
        fact: 'wildlands',
        value: wild.length > 0,
        basis: wild.length
          ? `The block lies in the Wildlands landscape unit ${unitList(wild)}`
          : `The block lies in ${named}, none of them a Wildlands unit the order names`,
      })
      // Obo River and Fox.
      const oboFox = inSet((f) => provid(f) in OBO_FOX_UNITS)
      offers.push({
        instrument: OLD_GROWTH_INSTRUMENT,
        fact: 'obo-fox',
        value: oboFox.length > 0,
        basis: oboFox.length
          ? `The block lies in ${unitList(oboFox)}`
          : `The block lies in ${named}, neither the Obo River nor the Fox landscape unit`,
      })
      // The Mackenzie order: the district by its units, then the ground it leaves out.
      const mackenzie = inSet((f) => MACKENZIE_PROVIDS.has(provid(f)))
      const dropped = inSet((f) => DROPPED_NAMES.has(f.name.trim().toLowerCase()))
      if (mackenzie.length) mackenzieOffer(mackenzie)
      else if (dropped.length)
        note(
          MACKENZIE_INSTRUMENT,
          'applies',
          `${unitList(dropped)} carries the name of a unit the 2010 amendment dropped from Table 2, so the block may be in the Mackenzie Forest District: check the district on the map. Nothing is offered.`,
        )
      else
        offers.push({
          instrument: MACKENZIE_INSTRUMENT,
          fact: 'applies',
          value: false,
          basis: `The block lies in ${named}, none of them a unit the order's tables or its Wildlands list name; the order applies in the Mackenzie Forest District`,
        })
    }
  }

  function mackenzieOffer(units: GroundFeature[]) {
    // What the order leaves out, among what was read. Research forests have no public layer.
    const left = [
      ['private-land', 'Private parcels'],
      ['federal-land', 'Federal parcels'],
      ['woodlot-licence', 'A woodlot licence'],
    ] as const
    const reads = left.map(([id, what]) => ({ what, read: instrument(id) }))
    const forest = instrument('community-forest')
    const unread: string[] = reads.filter((r) => !r.read || r.read.status === 'failed').map((r) => r.what)
    if (!forest || forest.status === 'failed') unread.push('Community forests')
    if (unread.length) {
      note(
        MACKENZIE_INSTRUMENT,
        'applies',
        `The block is in the Mackenzie Forest District (${unitList(units)}), but ${unread.join(', ').toLowerCase()} ${unread.length === 1 ? 'was' : 'were'} not read: nothing is offered until ${unread.length === 1 ? 'it is' : 'they are'}.`,
      )
      return
    }
    const shares = reads.map((r) => ({ what: r.what, share: shareOf(r.read, read!.footprintHa) }))
    const forestShare = shareOf(forest, read!.footprintHa)
    const whole = shares.find((s) => s.share >= WHOLE_SHARE_PERCENT)
    const outside = [...shares, { what: 'A community forest', share: forestShare }].filter((s) => s.share > 0)
    const parts = outside.map((s) => `${s.what} ${pct(s.share)}`).join(', ')
    if (whole)
      offers.push({
        instrument: MACKENZIE_INSTRUMENT,
        fact: 'applies',
        value: false,
        basis: `${whole.what} covers the block, ground the order leaves out (1.2), though it lies in ${unitList(units)}`,
      })
    else if (forestShare >= WHOLE_SHARE_PERCENT)
      note(
        MACKENZIE_INSTRUMENT,
        'applies',
        `A community forest covers the block. The order leaves out one of 600 ha or smaller (1.2): Mackenzie old forest reads the licence's size. Nothing is offered.`,
      )
    else {
      offers.push({
        instrument: MACKENZIE_INSTRUMENT,
        fact: 'applies',
        value: true,
        basis: `The block lies in ${unitList(units)}, in the Mackenzie Forest District${outside.length ? `; ${parts} of it is ground the order may leave out` : ''}`,
      })
      if (outside.length)
        note(
          MACKENZIE_INSTRUMENT,
          'applies',
          `Answer for the part on the order's ground: ${parts} of the block is private or federal land, a woodlot, or a community forest (left out only if it is 600 ha or smaller). Research forests are not mapped here.`,
        )
    }
  }

  // The Mugaha Marsh sensitive area, from the legal objectives the ground read keeps under its catch-all row.
  const objectives = instrument('legal-objective')
  if (!objectives || objectives.status === 'failed')
    note(OLD_GROWTH_INSTRUMENT, 'mugaha', 'Not read: legal land use objectives. Nothing is offered until they are.')
  else {
    const mugaha = onBlock(objectives.features).filter((f) => f.details.includes(`Plan: ${MUGAHA_PLAN}`))
    offers.push({
      instrument: OLD_GROWTH_INSTRUMENT,
      fact: 'mugaha',
      value: mugaha.length > 0,
      basis: mugaha.length
        ? `The ${MUGAHA_PLAN}'s area covers ${pct(
            Math.min(
              100,
              mugaha.reduce((s, f) => s + f.sharePercent, 0),
            ),
          )} of the block`
        : `No part of the ${MUGAHA_PLAN}'s area is mapped on the block`,
    })
  }

  // The Prince George COFAs, from the letter's Appendix 5 layer.
  const cofa = instrument('pg-cofa')
  if (!cofa || cofa.status === 'failed')
    note(OLD_GROWTH_INSTRUMENT, 'cofa', 'Not read: candidate old forest areas. Nothing is offered until they are.')
  else {
    const on = onBlock(cofa.features)
    offers.push({
      instrument: OLD_GROWTH_INSTRUMENT,
      fact: 'cofa',
      value: on.length > 0,
      basis: on.length
        ? `${on.map((f) => f.id).join(', ')} ${on.length === 1 ? 'covers' : 'cover'} ${pct(shareOf(cofa, read.footprintHa))} of the block; its road was not read`
        : 'No candidate old forest area is mapped on the block; its road was not read',
    })
  }

  // The old growth release's district and TSA gates, the provincial order's unit, and a legal OGMA's order.
  const oldGrowth = oldGrowthCandidates(read)
  offers.push(...oldGrowth.offers.map((o) => ({ instrument: OLD_GROWTH_INSTRUMENT, ...o })))
  for (const [fact, texts] of Object.entries(oldGrowth.notes))
    for (const text of texts) note(OLD_GROWTH_INSTRUMENT, fact, text)
  return { readOn: read.readOn, offers, notes }
}
