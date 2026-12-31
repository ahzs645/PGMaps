import { watershedRows } from '@/lib/legal/ground/watershedReview'
import { checkPlanInput, planUnit, worksheetAnswers } from '@/lib/legal/ground/watershedPlans'
import { watershedEntries } from '@/lib/legal/ground/watershedKit'
import { horseflyUnits } from '@/lib/legal/horsefly'
import pgIndex from '../../../../packages/legal-rules/catalogue/fsp/bc.fsp.24.json'
import { encodeFindingsReport, decodeFindingsReport, FINDINGS_REPORT_FORMAT } from '@ahzs645/legalkit/rules'
import { expect, it } from 'vitest'
import { samplePlan } from '../plan'
import { analyzePlan } from '../planAnalysis'
import { assessmentRecord, summaryHtml } from '../exports'
import { groundFootprint, type GroundRead, type GroundFeature } from './record'
import { watershedReview } from './watershedReview'
import { orders, sourceOf, reference, watershedChecks } from '@/lib/legal/watershedOrders'
import { loadOrder } from '@/lib/legal/lawLibrary'

const plan = samplePlan()
const block = plan.blocks[0]
const { shape, signature } = groundFootprint(plan, block, plan.reviewSchedule)
function feature(fields: Record<string, string>): GroundFeature {
  return {
    id: 'a',
    name: 'Example',
    details: ['Legislation: FRPA'],
    identifiers: Object.entries(fields).map(([label, value]) => ({ label, value })),
    overlapHa: 1,
    sharePercent: 10,
  }
}
function read(...features: GroundFeature[]): GroundRead {
  return {
    block: block.id,
    schedule: plan.reviewSchedule,
    shape: shape.id,
    footprint: signature,
    readOn: '2026-11-17',
    footprintHa: 10,
    catalogue: 'test',
    instruments: [{ instrument: 'fisheries-sensitive-watershed', status: 'read', coveredHa: 1, features }],
  }
}

it('opens a catalogued provision for each mapped watershed and retains the signed comparators', async () => {
  expect(new Set(orders.map((o) => o.sourceId)).size).toBe(6)
  expect(new Set(orders.map((o) => o.id)).size).toBe(22)
  for (const o of orders) {
    const doc = await loadOrder(o.sourceId)
    expect(doc?.url).toBe(sourceOf(o).url)
    expect(doc?.provisions.some((p) => p.id === o.provision)).toBe(true)
    expect(sourceOf(o).effectiveOn).toBe(o.strict ? '2013-04-19' : '2018-03-22')
  }
  expect(reference('019')).toEqual({ limit: 13, strict: false })
  expect(reference('002-11')).toEqual({ limit: 25, strict: true })
  for (const key of ['002', '002-12', '003', '004-27', '020-8', '010-1', '010-2', '009-group', '009', '001-2-3'])
    expect(reference(key)).toBeUndefined()
  expect(reference('010-group')).toEqual({ limit: 30, strict: false })
  expect(reference('012-group')?.limit).toBe(17)
  expect(reference('023-group')?.limit).toBe(23)
})
it('keeps three reporting areas separate in the review and both exports', () => {
  const r = read(feature({ FSW: 'f-7-023', Unit: '7' }))
  const checks = watershedReview(plan, r)
  expect(checks[0].limits).toEqual(['Entire watershed ≤ 27%', 'Units 6, 7, 8 combined ≤ 23%', 'Unit 7 ≤ 19%'])
  const withRead = { ...plan, groundReads: [r] }
  const result = analyzePlan(withRead, { schedule: plan.reviewSchedule, year: 2026 })
  expect(assessmentRecord(withRead, result, [], '2026-11-17').groundReads[0].watershedChecks).toEqual(checks)
  expect(summaryHtml(withRead, result, [], '2026-11-17')).toContain('Unit 7 ≤ 19%')
})
it('distinguishes a sensitive site from an ECA unit and flags a specific exclusion', () => {
  const [site, unit, woodlot] = watershedReview(
    plan,
    read(
      feature({ FSW: 'F-7-004', Unit: '6' }),
      feature({ FSW: 'F-7-004', Unit: '7' }),
      feature({ FSW: 'F-7-005', Unit: '1' }),
    ),
  )
  expect(site.limits).toEqual([])
  expect(site.reminders.join(' ')).toContain('90%')
  expect(unit.limits).toEqual(['Unit 7 < 25%'])
  expect(woodlot.reminders.join(' ')).toContain('W1724')
})
it('restricts Unit 1 warnings to the first table and flags uncertain identifiers', () => {
  const check = (id: string, n: number) => watershedChecks(orders.find((o) => o.id === id)!, n).reminders.join(' ')
  expect(check('006', 1)).toContain('prohibits')
  expect(check('006', 2)).not.toContain('prohibits')
  expect(check('016', 1)).not.toContain('prohibits')
  expect(check('010', 1)).toContain('F-7-009')
})
it('avoids applying a limit to stale, incomplete, undated designations or unknown units', () => {
  const f = feature({ FSW: 'f-7-001', Unit: '2' })
  const r = read(f)
  expect(watershedReview(plan, { ...r, footprint: 'moved' })).toEqual([])
  expect(watershedReview(plan, { ...r, asOf: { date: '2000-01-01', layers: [] } })).toEqual([])
  for (const status of ['truncated', 'failed'] as const)
    expect(watershedReview(plan, { ...r, instruments: [{ ...r.instruments[0], status }] })).toEqual([])
  for (const hit of [
    { ...f, details: [] },
    { ...f, details: ['Legislation: OGAA'] },
    feature({ FSW: 'f-7-001' }),
    feature({ FSW: 'f-7-001', Unit: '50' }),
    feature({ FSW: 'f-5-001', Unit: '22a' }),
  ])
    expect(watershedReview(plan, read(hit))[0].limits).toEqual([])
  const earlier = { ...plan, reviews: { [block.id]: { date: '2013-04-18', sets: {}, selected: [] } } }
  expect(watershedReview(earlier, { ...r, asOf: { date: '2013-04-18', layers: [] } })).toEqual([])
})
it('shows an FSP reporting-unit trigger only as a reading lead and keeps drinking water distinct', () => {
  const r = read()
  r.instruments.push({ instrument: 'community-watershed', status: 'read', coveredHa: 1, features: [feature({})] })
  expect(watershedReview(plan, r)).toHaveLength(1)
  r.instruments.push({
    instrument: 'fsp-forest-development-unit',
    status: 'read',
    coveredHa: 1,
    features: [fdu()],
  })
  const [, lead] = watershedReview(plan, r)
  expect(lead.limits).toEqual([])
  expect(lead.reminders.join(' ')).toContain('≥25% triggers')
  expect(lead.reminders.join(' ')).toContain('five years')
})

it('recognizes the Cariboo–Chilcotin Map 4 record independently of FSW, FSP and federal habitat', async () => {
  const r = read()
  const habitat = {
    ...feature({ Plan: 'Cariboo Chilcotin Land Use Plan' }),
    name: 'Critical Habitat for Fish',
    id: 'Legal feature CAR_27_5764',
    effective: '2010-06-25',
  }
  r.instruments.push({
    instrument: 'legal-objective',
    status: 'read',
    coveredHa: 1,
    features: [habitat, { ...habitat, name: 'Other' }],
  })
  const rows = watershedReview(plan, r)
  expect(rows).toHaveLength(1)
  expect(rows[0].title).toContain('CAR_27_5764')
  expect(rows[0].limits).toEqual([])
  const citation = rows[0].citation!
  expect((await loadOrder(citation.sourceId))?.provisions[0].id).toBe(citation.provision)
  r.instruments[1].instrument = 'federal-critical-habitat'
  expect(watershedReview(plan, r)).toEqual([])
})

function fdu(id = '828', amendment = '4', key = '22051') {
  const pg = id === '24'
  return {
    ...feature({ FSP: id, Amendment: amendment, FDU: key }),
    details: [
      'Status: ' + (pg && amendment === '26' ? 'PREVIOUS' : 'APPROVED'),
      'Term starts: ' + (pg ? '2025-02-24' : '2025-05-23'),
      'Term ends: ' + (pg ? '2028-02-02' : '2030-05-31'),
      'Amendment approved: ' + (pg ? (amendment === '26' ? '2025-03-14' : '2025-04-28') : '2025-05-23'),
    ],
  }
}
function mapped(f = fdu(), ...water: GroundFeature[]) {
  const r = read(...water)
  r.instruments.push({ instrument: 'fsp-forest-development-unit', status: 'read', coveredHa: 1, features: [f] })
  return r
}
const horse = (unit: string, name: string) => ({
  ...feature({ FSW: 'F-5-001', Unit: unit }),
  details: ['Legislation: FRPA', 'Local name: ' + name],
})
it('links the signed Horsefly table and screens each mapped level separately', async () => {
  const rows = watershedReview(
    plan,
    read(
      horse('1', 'Horsefly River'),
      horse('12', 'McKinley Creek'),
      horse('15', 'Molybdenite Creek'),
      horse('22a', 'Upper Tisdall Creek'),
      horse('22b', 'Lower Tisdall Creek'),
      horse('22a', 'Lower Tisdall Creek'),
    ),
  )
  expect(rows.map((x) => x.limits)).toEqual([
    [],
    ['Unit 12 ≤ 20%'],
    ['Unit 15 ≤ 20%'],
    ['Unit 22a ≤ 30%'],
    ['Unit 22b ≤ 20%'],
    [],
  ])
  expect(rows[2].reminders.join(' ')).toContain('no further forest cover loss')
  expect(rows[3].reminders.join(' ')).toContain('outlet')
  const c = rows[0].citation!
  expect((await loadOrder(c.sourceId))?.provisions[0].id).toBe(c.provision)
  const r = read(horse('2', 'Moffat Creek'))
  const dated = (date: string) => watershedRows({ ...r, asOf: { date, layers: [] } }, date)
  expect(dated('2018-06-20')).toEqual([])
  expect(dated('2018-06-21')[0].limits).toEqual(['Unit 2 ≤ 20%'])
  expect(Object.keys(horseflyUnits)).toHaveLength(34)
  expect(reference('horsefly-1')).toBeUndefined()
  expect(reference('horsefly-22')).toBeUndefined()
  expect(reference('horsefly-22b')).toEqual({ limit: 20, strict: false })
})
it('checks both identifiers for Bivouac and rejects a sliver', () => {
  const hit = feature({ FSW: 'F-7-010', Unit: '1' })
  const rows = watershedReview(plan, read(hit, feature({ FSW: 'F-7-009', Unit: '1' }), { ...hit, overlapHa: 0.009 }))
  expect(rows.map((x) => x.limits)).toEqual([['Units 1, 2 combined ≤ 30%'], []])
  expect(rows[0].reminders.join(' ')).toMatch(/F-7-009.*prohibits/)
})
it('exports approval evidence for amendment 27 without attaching amendment 26 or its worksheet', () => {
  const date = '2026-12-20'
  const r = mapped(fdu('24', '27', '25016'))
  const rows = watershedRows(r, date)
  expect(rows[0].gate).toMatchObject({ amendment: '27', state: 'check-source', checks: [] })
  const entries = watershedEntries(rows, r, date, 'Prince George')
  const { finding } = decodeFindingsReport(
    encodeFindingsReport({ format: FINDINGS_REPORT_FORMAT, title: 'Plans', producer: 'pgmaps', entries }),
  ).entries[0]
  expect(finding.status).toBe('reference')
  expect(finding.summary).toContain('approved 2025-04-28')
  expect(finding.summary).toContain('consolidated amendment 27')
  expect(finding.citations[0].publisherUrl).toContain('/fsp/prince-george')
  expect(finding.citations[1].publisherUrl).toContain('FSP_FDU_POLY_SPG')
  expect(JSON.stringify(finding.citations)).not.toContain('amd26')
})

it('withholds unverified amendments, FDU numbers, conflicting permits and partial exclusions', () => {
  const date = '2026-11-17'
  for (const f of [
    fdu('24', '27', '25016'),
    fdu('24', '26', '25016'),
    fdu('828', '4', '1'),
    fdu('828', '5'),
    { ...fdu(), details: [] },
  ]) {
    expect(watershedRows(mapped(f), date)[0].gate?.state).toBe('check-source')
  }
  for (const ctx of [{ fsp: { id: '24', amendment: '27' } }, { fsp: { id: '828' } }, { permitIssued: '2025-05-28' }]) {
    expect(watershedRows(mapped(), date, ctx)[0].gate?.state).toBe('check-source')
  }
  const r = mapped()
  r.instruments[0].status = 'failed'
  expect(watershedRows(r, date)[0].gate?.checks).toEqual([])
  const rows = watershedRows(mapped(fdu(), horse('22a', 'Upper Tisdall Creek')), date)
  expect(rows[1].gate?.checks).toEqual([])
  expect(rows[1].reminders.join(' ')).toContain('§5.9')
  const other = mapped(fdu(), { ...feature({ FSW: 'F-5-001' }), details: [] })
  expect(watershedRows(other, date)[1].gate?.checks).toEqual([])
})
it('uses the Prince George index and the dated monitoring strategy only in the checked window', () => {
  for (const u of pgIndex.units)
    for (const a of u.amendments) expect(planUnit('24', String(a), String(u.fduId))).toBe(u.unit)
  const r = mapped(fdu('24', '26', '25016'), feature({ FSW: 'F-7-023', Unit: '7' }))
  const gate = (date: string) => watershedRows({ ...r, asOf: { date, layers: [] } }, date)[1].gate!
  expect(gate('2025-03-13').checks).toEqual([])
  expect(gate('2025-04-28').checks).toEqual([])
  expect(checkPlanInput(gate('2025-04-27'), { reference: 'record', monitor: '2024-12-30' })[0]).toContain(
    'request the review-year',
  )
  expect(checkPlanInput(gate('2025-04-27'), { reference: 'record', monitor: '2025-03-30' })[0]).toContain(
    'record supplied',
  )
})
it('checks inclusive 25%, assessment age, and transports evidence as LegalKit references', () => {
  const r = mapped()
  r.instruments.push({ instrument: 'community-watershed', status: 'read', coveredHa: 1, features: [feature({})] })
  const date = '2026-11-17'
  const rows = watershedRows(r, date)
  const gate = rows[1].gate!
  const facts = { reference: 'Assessment 12', keyUnit: 'Confirmed reporting area', eca: '25', assessment: '2021-11-17' }
  expect(checkPlanInput(gate, { eca: '25' })).toEqual([])
  expect(checkPlanInput(gate, facts).join(' ')).toMatch(/assessment triggered.*within five years/)
  expect(checkPlanInput(gate, { ...facts, eca: '24.99', assessment: '2021-11-16' }).join(' ')).toMatch(
    /below the 25%.*over five years/,
  )
  expect(checkPlanInput(gate, { ...facts, eca: '101', assessment: 'absent' }).join(' ')).toMatch(
    /Confirm the Appendix.*No assessment/,
  )
  expect(checkPlanInput(gate, { ...facts, assessment: '2021-02-29' })[1]).toContain('Confirm the date')
  const entries = watershedEntries(rows, r, date, 'Example', { 1: facts })
  const decoded = decodeFindingsReport(
    encodeFindingsReport({ format: FINDINGS_REPORT_FORMAT, title: 'Review', producer: 'pgmaps', entries }),
  )
  expect(decoded.entries.map((e) => e.finding.status)).toEqual(['reference', 'reference'])
  expect(decoded.entries[1].finding.summary).toContain('25% ECA')
  expect(JSON.stringify(decoded.entries[1].finding.evidence)).toContain('Assessment 12')
})

it('compares only a documented cumulative ECA, never inferring clearing permission', () => {
  const [basin, combined] = watershedReview(
    plan,
    read(horse('15', 'Molybdenite Creek'), feature({ FSW: 'F-7-010', Unit: '1' })),
  )
  expect(worksheetAnswers(basin, { eca: '35' })).toEqual([])
  expect(worksheetAnswers(basin, { reference: 'QRP calculation', eca: '20' })[0]).toContain('at the 20%')
  expect(worksheetAnswers(combined, { reference: 'QRP calculation', eca: '30.1' })[0]).toContain('above the 30%')
  expect(combined.reminders.join(' ')).toContain('prohibits')
})
