import { describe, expect, it } from 'vitest'
import { asOfLines, groundReadFor, groundReadServes } from '@/pages/block-planning/ground/record'
import { catalogueBefore } from '@/pages/block-planning/review/landCandidates'
import {
  asOfState,
  datedInstruments,
  dayOf,
  layerDating,
  planCheckFields,
  plansUnmappedAsOf,
  rowsAsOf,
} from './groundAsOf'
import { GROUND_CATALOGUE, groundLayer, layerCql, matches } from './groundInstruments'

const layer = (id: string) => groundLayer(id)!
const instruments = (id: string) => GROUND_CATALOGUE.instruments.filter((x) => x.layer === id)

describe('a layer read as the ground stood on a date', () => {
  it('reads DataBC dates as days', () => {
    expect(dayOf('2019-11-21Z')).toBe('2019-11-21')
    expect(dayOf('2019-11-21T00:00:00Z')).toBe('2019-11-21')
    expect(dayOf(null)).toBeNull()
    expect(dayOf('soon')).toBeNull()
  })

  it('leaves off a record begun after the date, keeps one begun by it, and counts a record with no start as undated', () => {
    const ogma = layer('ogma').asOf!
    expect(asOfState(ogma, { LEGALIZATION_FRPA_DATE: '2022-01-05Z' }, '2019-11-21')).toBe('later')
    expect(asOfState(ogma, { LEGALIZATION_FRPA_DATE: '2019-11-21Z' }, '2019-11-21')).toBe('held')
    expect(asOfState(ogma, { LEGALIZATION_FRPA_DATE: null }, '2019-11-21')).toBe('undated')
  })

  it('reads a retired record as it stood: held until its retirement day, undated when retired with no date', () => {
    const range = layer('range').asOf!
    const retired = (on: string | null) => ({ LIFE_CYCLE_STATUS_CODE: 'RETIRED', RETIREMENT_DATE: on })
    expect(asOfState(range, retired('2020-06-01Z'), '2019-11-21')).toBe('held')
    expect(asOfState(range, retired('2019-11-21Z'), '2019-11-21')).toBe('ended')
    expect(asOfState(range, retired(null), '2019-11-21')).toBe('undated')
    expect(asOfState(range, { LIFE_CYCLE_STATUS_CODE: 'ACTIVE', RETIREMENT_DATE: null }, '2019-11-21')).toBe('held')
  })

  it('holds a special purpose area through its expiry day and up to the day before its cancellation', () => {
    const spa = layer('special-purpose-areas').asOf!
    const area = (expiry: string | null, cancelled: string | null) => ({
      EFFECTIVE_DATE: '2010-01-01Z',
      EXPIRY_DATE: expiry,
      CANCELLATION_DATE: cancelled,
    })
    expect(asOfState(spa, area('2019-11-21Z', null), '2019-11-21')).toBe('held')
    expect(asOfState(spa, area('2019-11-20Z', null), '2019-11-21')).toBe('ended')
    expect(asOfState(spa, area(null, '2019-11-21Z'), '2019-11-21')).toBe('ended')
    expect(asOfState(spa, area(null, '2019-11-22Z'), '2019-11-21')).toBe('held')
  })

  it('widens a condition that holds only today’s records, and leaves a plan submitted today out of a dated read', () => {
    const range = datedInstruments(layer('range'), instruments('range'))
    expect(range[0].where).toEqual([{ field: 'LIFE_CYCLE_STATUS_CODE', in: ['ACTIVE', 'RETIRED'] }])
    expect(matches(range[0].where, { LIFE_CYCLE_STATUS_CODE: 'RETIRED' })).toBe(true)
    const plans = datedInstruments(layer('fsp-fdu'), instruments('fsp-fdu'))
    expect(plans.map((x) => x.id)).toEqual(['fsp-forest-development-unit'])
    expect(layerCql(plans)).toContain("'PREVIOUS'")
    const spa = datedInstruments(layer('special-purpose-areas'), instruments('special-purpose-areas'))
    expect(spa[0].where).toEqual([])
    // A layer that keeps only today's records reads as it always did.
    expect(datedInstruments(layer('ogma'), instruments('ogma'))).toEqual(instruments('ogma'))
  })

  it('reads a plan as its latest amendment in effect by the date, with that amendment’s units', () => {
    // Each amendment carries its own records of the plan's units, and a unit's id changes when its shape does.
    const unit = (fsp: number, fdu: number, n: number, start: string, status = 'PREVIOUS') => ({
      properties: {
        FSP_ID: fsp,
        FDU_ID: fdu,
        FSP_AMENDMENT_NUMBER: n,
        LIFE_CYCLE_STATUS_CODE: status,
        PLAN_START_DATE: start,
      },
    })
    const rows = [
      unit(11, 19360, 43, '2017-11-14Z'),
      unit(11, 19360, 44, '2018-04-13Z'),
      unit(11, 24606, 58, '2023-07-12Z'),
      unit(11, 25257, 61, '2025-12-17Z', 'APPROVED'),
      unit(611, 19366, 1, '2018-03-07Z', 'APPROVED'),
      unit(611, 19367, 1, '2018-03-07Z', 'APPROVED'),
      unit(1067, 25430, 0, '2026-03-12Z'),
    ]
    const { rows: kept, tally } = rowsAsOf(layer('fsp-fdu'), rows, '2018-03-07', (r) => String(r.properties.FDU_ID))
    expect(kept.map((r) => [r.properties.FSP_ID, r.properties.FDU_ID])).toEqual([
      [11, 19360],
      [611, 19366],
      [611, 19367],
    ])
    // Plan 11's later amendments are the plan amended since; plan 1067 was made since and is listed.
    expect(tally).toEqual({ later: ['25430'], ended: 0, superseded: 0, amendedSince: 3, undated: 0 })
    const later = rowsAsOf(layer('fsp-fdu'), rows, '2024-01-01', (r) => String(r.properties.FDU_ID))
    expect(later.rows.map((r) => r.properties.FSP_AMENDMENT_NUMBER)).toEqual([58, 1, 1])
    expect(later.tally.superseded).toBe(2)
  })

  it('reads a layer without dates as today’s map and keeps every record', () => {
    expect(layerDating(layer('alr'))).toBe('today')
    expect(layerDating(layer('ogma'))).toBe('today-dated')
    expect(layerDating(layer('range'))).toBe('as-it-stood')
    const rows = [{ properties: { STATUS: 'ALR' } }]
    expect(rowsAsOf(layer('alr'), rows, '2019-11-21', () => 'x')).toEqual({
      rows,
      tally: { later: [], ended: 0, superseded: 0, amendedSince: 0, undated: 0 },
    })
  })

  it('takes the higher amendment of a plan when two start on one day', () => {
    // FSP 69's amendments 26 and 34 both start on 2016-07-15, in either order on the layer.
    const unit = (n: number) => ({
      properties: { FSP_ID: 69, FDU_ID: 100 + n, FSP_AMENDMENT_NUMBER: n, PLAN_START_DATE: '2016-07-15Z' },
    })
    for (const rows of [
      [unit(34), unit(26)],
      [unit(26), unit(34)],
    ]) {
      const { rows: kept, tally } = rowsAsOf(layer('fsp-fdu'), rows, '2017-01-01', (r) => String(r.properties.FDU_ID))
      expect(kept.map((r) => r.properties.FSP_AMENDMENT_NUMBER)).toEqual([34])
      expect(tally.superseded).toBe(1)
    }
  })

  it('names a plan whose amendment in effect then, read across the whole plan, maps no unit on the block', () => {
    const p = (fsp: number, n: number, start: string | null) => ({
      FSP_ID: fsp,
      FSP_AMENDMENT_NUMBER: n,
      PLAN_START_DATE: start,
    })
    const held = [
      { properties: p(11, 44, '2018-04-13Z') },
      { properties: p(611, 1, '2018-03-07Z') },
      { properties: p(700, 3, null) },
    ]
    const plans = [
      p(11, 44, '2018-04-13Z'),
      p(11, 45, '2018-07-28Z'), // in effect by the date, no unit on the block
      p(11, 46, '2019-01-31Z'), // after the date
      p(611, 1, '2018-03-07Z'),
      p(611, 2, '2020-01-01Z'), // after the date
      p(700, 4, '2018-01-01Z'), // the block's record has no start day: not compared
    ]
    expect(plansUnmappedAsOf(layer('fsp-fdu'), held, plans, '2019-01-01')).toEqual([
      'FSP 11: amendment 45 from 2018-07-28',
    ])
    // On the day amendment 46 starts it is the one in effect.
    expect(plansUnmappedAsOf(layer('fsp-fdu'), held, plans, '2019-01-31')).toEqual([
      'FSP 11: amendment 46 from 2019-01-31',
    ])
    // A plan no later amendment replaced by the date is not named; a layer without `latest` names none.
    expect(plansUnmappedAsOf(layer('fsp-fdu'), held.slice(1, 2), plans, '2019-01-01')).toEqual([])
    expect(plansUnmappedAsOf(layer('range'), held, plans, '2019-01-01')).toEqual([])
    expect(planCheckFields(layer('fsp-fdu')).sort()).toEqual(
      ['FSP_AMENDMENT_NUMBER', 'FSP_ID', 'OBJECTID', 'PLAN_START_DATE'].sort(),
    )
    expect(planCheckFields(layer('range'))).toEqual([])
  })

  it('names only fields each layer reads, so the dates come back with every record', () => {
    for (const l of GROUND_CATALOGUE.layers) {
      const a = l.asOf
      if (!a) continue
      const named = [
        a.starts,
        ...(a.ends ?? []).map((e) => e.field),
        a.ended?.field,
        a.ended?.on,
        ...(a.latest ? [...a.latest.by, a.latest.date] : []),
      ].filter((f): f is string => Boolean(f))
      for (const f of named) expect(l.fields, `${l.id} ${f}`).toContain(f)
      // A swap that matches no instrument's condition would leave today's filter in a dated read.
      for (const s of a.status ?? [])
        expect(
          instruments(l.id).some((x) => x.where.some((c) => JSON.stringify(c) === JSON.stringify(s.current))),
          `${l.id} status swap`,
        ).toBe(true)
    }
  })
})

describe('which read speaks for a review’s date', () => {
  it('reads an earlier review date as the ground stood then, and today or later as today’s map', () => {
    expect(groundReadFor('2019-11-21', '2026-11-28')).toBe('2019-11-21')
    expect(groundReadFor('2026-11-28', '2026-11-28')).toBeUndefined()
    expect(groundReadFor('2027-01-01', '2026-11-28')).toBeUndefined()
  })

  it('lets a read serve only the date it was read for, and today’s map no earlier date', () => {
    const dated = { readOn: '2026-11-28', asOf: { date: '2019-11-21', layers: [] } }
    expect(groundReadServes(dated, '2019-11-21')).toBe(true)
    expect(groundReadServes(dated, '2021-03-01')).toBe(false)
    const today = { readOn: '2026-11-28' }
    expect(groundReadServes(today, '2026-11-28')).toBe(true)
    expect(groundReadServes(today, '2027-01-01')).toBe(true)
    expect(groundReadServes(today, '2019-11-21')).toBe(false)
  })

  it('prints how each layer was dated and what it left off', () => {
    const lines = asOfLines(
      {
        asOf: {
          date: '2019-11-21',
          layers: [
            { layer: 'range', dating: 'as-it-stood', later: [], ended: 2, superseded: 0, undated: 1 },
            { layer: 'ogma', dating: 'today-dated', later: ['OGMA PRG_1'], ended: 0, superseded: 0, undated: 0 },
            { layer: 'alr', dating: 'today', later: [], ended: 0, superseded: 0, undated: 0 },
          ],
        },
      },
      (id) => id,
    )
    expect(lines[0]).toBe("Read as the ground stood on 2019-11-21, where each layer's dates allow")
    expect(lines.some((l) => l.startsWith("Today's map, not dated") && l.endsWith('alr'))).toBe(true)
    expect(lines).toContain('range: 2 ended before it; 1 kept whose dates do not say whether it held then')
    expect(lines).toContain('ogma: left off the block, made or amended after 2019-11-21: OGMA PRG_1')
    expect(asOfLines({}, (id) => id)).toEqual([])
  })

  it('prints a plan an amendment in effect then does not map on the block, and says when plans were not checked', () => {
    const fsp = (unmapped?: string[]) => ({
      asOf: {
        date: '2019-06-01',
        layers: [
          {
            layer: 'fsp-fdu',
            dating: 'as-it-stood' as const,
            later: [],
            ended: 0,
            superseded: 0,
            undated: 0,
            ...(unmapped ? { unmapped } : {}),
          },
        ],
      },
    })
    expect(asOfLines(fsp(['FSP 10: amendment 21 from 2017-06-01']), (id) => id)).toContain(
      'fsp-fdu: kept, though an amendment in effect by then maps no unit here and may have taken the block out (the layer holds some amendments only in part, so the plan decides): FSP 10: amendment 21 from 2017-06-01',
    )
    expect(asOfLines(fsp([]), (id) => id).some((l) => l.startsWith('fsp-fdu:'))).toBe(false)
    expect(asOfLines(fsp(), (id) => id)).toContain(
      'fsp-fdu: later amendments of the plans not checked, so one in effect by then that maps no unit here is not shown',
    )
  })

  it('takes a read from catalogue 1.8.0 or later as reading parcel owner types apart', () => {
    expect(catalogueBefore('1.7.0', '1.8.0')).toBe(true)
    expect(catalogueBefore('1.8.0', '1.8.0')).toBe(false)
    expect(catalogueBefore('1.9.0', '1.8.0')).toBe(false)
    expect(catalogueBefore('1.10.0', '1.8.0')).toBe(false)
  })
})
