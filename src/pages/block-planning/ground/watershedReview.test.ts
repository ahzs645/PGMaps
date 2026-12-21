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
  for (const key of ['002', '002-12', '003', '004-27', '020-8', '010-group', '009', '001-2-3'])
    expect(reference(key)).toBeUndefined()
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
    features: [feature({ FSP: '828', FDU: '1' })],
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
