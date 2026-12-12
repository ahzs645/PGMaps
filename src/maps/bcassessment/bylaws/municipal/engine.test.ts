import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { evaluate, amendmentsAt } from './engine'
import {
  observation,
  projectSchema,
  savedInputs,
  verifyCatalogue,
  vancouverDay,
  type Catalogue,
  type Site,
  type Project,
  type History,
} from './model'
import { usesFor, baseZone } from './zoning'

const c: Catalogue = JSON.parse(readFileSync('src/maps/bcassessment/bylaws/municipal/catalogue.json', 'utf8'))
const history: History = {
  amendments: JSON.parse(readFileSync('packages/legal-rules/spatial/prince-george-zoning-amendments.json', 'utf8')),
  exhibits: JSON.parse(readFileSync('packages/legal-rules/spatial/prince-george-zoning-exhibits.json', 'utf8')),
}
const date = observation.observed
function site(code = 'RS2', extra: string[] = []): Site {
  return {
    address: 'Test',
    pid: '000000001',
    outsideCity: false,
    notes: [],
    parcelArea: 500,
    overlays: [
      {
        id: 'zoning',
        status: 'mapped',
        labels: code.split('/').map((name) => ({ name, squareMetres: 500 })),
        squareMetres: 500,
        notes: [],
      },
      ...extra.map((id) => ({ id, status: 'mapped' as const, labels: [], squareMetres: 50, notes: [] })),
    ],
  }
}
const run = (code: string, p: Partial<Project> = {}, extra: string[] = []) =>
  evaluate(c, site(code, extra), { date, work: ['principal'], ...p }, history).findings
const answers = { schedule: true, protected2023: false, water: true, sewer: true }
const find = (items: ReturnType<typeof run>, id: string) => items.find((f) => f.id === id)
const field = (items: ReturnType<typeof run>, id: string) => items.find((f) => f.id.endsWith('.' + id))
describe('public edition and date controls', () => {
  it('rejects invalid facts and preserves zero and unknown', () => {
    for (const numbers of [
      { area: 0 },
      { coverage: 101 },
      { height: Infinity },
      { height: -1 },
      { units: 1.2 },
      { front: '' },
      { height: null },
      { typo: 1 },
      { interior: 3, wideSide: 1 },
    ]) {
      expect(projectSchema.safeParse({ date, work: [], numbers }).success).toBe(false)
    }
    expect(projectSchema.safeParse({ date: '2026-02-29', work: [] }).success).toBe(false)
    expect(field(run('RS2', { numbers: { height: 0 } }), 'height.max')?.status).toBe('within')
    expect(field(run('RS2', { numbers: { height: undefined } }), 'height.max')?.status).toBe('missing')
    expect(vancouverDay(new Date('2026-12-11T06:00:00Z'))).toBe('2026-12-10')
  })
  it('requires a consistent edition and verified jurisdiction', () => {
    expect(() => verifyCatalogue({ ...c, sources: {} })).toThrow()
    expect(
      evaluate(c, { ...site(), outsideCity: true }, { date, work: ['principal'] }, history).findings.map((f) => f.id),
    ).toEqual(['jurisdiction'])
    for (const day of ['2008-01-01', '2100-01-01'])
      expect(run('RS2', { date: day }).map((f) => f.id)).toEqual(['edition'])
  })
  it('reconstructs amendment evidence without projecting current zoning backwards at Giscome', () => {
    const s = { ...site('M2'), pid: '009887288' }
    expect(amendmentsAt(history, s, '2024-07-07').some((h) => h.number === '9443')).toBe(false)
    expect(amendmentsAt(history, s, '2024-07-08')[0]).toMatchObject({ number: '9443', targets: ['Z16'] })
    expect(amendmentsAt(history, s, '2025-10-05')[0].number).toBe('9443')
    expect(amendmentsAt(history, s, '2025-10-06')[0]).toMatchObject({ number: '9546', targets: ['M2'] })
    expect(evaluate(c, s, { date: '2025-10-06', work: ['principal'] }, history).evidence).toBeUndefined()
  })
  it('flags adopted map conflicts independently of the cadastral label', () => {
    for (const [number, expected, actual] of [
      ['9435', 'RM2', 'RT1'],
      ['9446', 'RM5', 'RS2'],
    ]) {
      const s = site(actual, ['zoning-exhibit-' + number + '-' + expected])
      Object.assign(s.overlays[1], { status: 'review', zoneDiscrepancy: [actual] })
      const result = evaluate(c, s, { date, work: ['principal'] }, history)
      expect(result.history.find((v) => v.number === number)?.targets).toContain(expected)
      expect(result.findings.some((v) => v.status === 'conflict')).toBe(true)
    }
  })
})
describe('zoning', () => {
  it('covers every zone and keeps stable cited checks', () => {
    expect(Object.keys(c.zones)).toHaveLength(68)
    for (const [code, z] of Object.entries(c.zones)) {
      expect(z.uses.length).toBeGreaterThan(0)
      for (const scope of ['principal', 'subdivision', 'secondary', 'accessory'] as const) {
        const items = run(code, { work: [scope], form: 'two' })
        expect(new Set(items.map((f) => f.id)).size, code).toBe(items.length)
        for (const f of items) {
          expect(c.sources[f.bylaw]?.sha256).toMatch(/^[a-f0-9]{64}$/)
          expect(f.page).toBeGreaterThan(0)
        }
      }
    }
  })
  it('compares both zones, does not accept an unknown suffix, and checks use qualifications', () => {
    const both = run('RS2/RS4', { numbers: { coverage: 44, width: 8 }, answers: { lane: true } })
    expect(find(both, 'zone')?.status).toBe('review')
    expect(both.filter((f) => f.id.endsWith('.coverage.max')).map((f) => f.status)).toEqual(['outside', 'within'])
    expect(find(run('RS2q'), 'RS2q.unknown')?.status).toBe('missing')
    expect(baseZone('C4lc')).toBe('C4')
    expect(find(run('RS2', { use: 'housing, manufactured' }), 'RS2.use')?.detail).toContain('differs')
    expect(find(run('RS2m', { use: 'housing, manufactured' }), 'RS2m.use')?.status).toBe('review')
    expect(usesFor(c, ['RS2'], 'secondaryUse').find((v) => v.value === 'secondary suite')?.label).toContain(
      'In zone list',
    )
    expect(find(run('RS2', { use: 'hotel' }), 'RS2.use')?.status).toBe('outside')
  })
  it.each([
    [280, 4, 'outside'],
    [280, 3, 'within'],
    [280.01, 4, 'within'],
    [3999, 5, 'outside'],
    [4050, 3, 'outside'],
  ] as const)('handles housing boundaries for %s m² and %s units', (area, units, status) => {
    expect(find(run('RS2', { answers, numbers: { area, units } }), 'RS2.units')?.status).toBe(status)
  })
  it('does not assume eligibility or silently resolve discrepant hectares', () => {
    expect(find(run('RS2', { numbers: { area: 510, units: 3 } }), 'RS2.units')).toBeUndefined()
    for (const [code, area] of [
      ['AR3', 1000],
      ['RS2', 4000],
    ] as const)
      expect(find(run(code, { answers, numbers: { area } }), code + '.eligibility')?.status).toBe('conflict')
    expect(
      find(run('RS2', { answers: { ...answers, sewer: false }, numbers: { area: 300, units: 2 } }), 'RS2.units')
        ?.status,
    ).toBe('missing')
  })
  it('checks paired bounds, abutting yards, hotel and agricultural exceptions', () => {
    expect(field(run('Z11', { numbers: { height: 16 } }), 'height.max')?.status).toBe('outside')
    expect(field(run('Z11', { numbers: { height: 7 } }), 'height.min')?.status).toBe('outside')
    expect(field(run('AG', { numbers: { exterior: 2.9 } }), 'exterior.min')?.status).toBe('outside')
    expect(field(run('M2', { answers: { rearAbuts: true }, numbers: { rear: 1.2 } }), 'rear.min')?.status).toBe(
      'within',
    )
    expect(field(run('C5', { use: 'hotel', numbers: { height: 29 } }), 'height.max')?.status).toBe('within')
    expect(field(run('AR1', { numbers: { height: 10.1, front: 6 } }), 'front.min')?.status).toBe('outside')
    expect(
      field(run('RM3', { form: 'single', work: ['subdivision'], numbers: { width: 15 } }), 'width.min')?.status,
    ).toBe('within')
  })
  it('checks conditional limits, side access, multi-family density, table columns and structures', () => {
    expect(
      field(run('RS2', { answers: { rearAccess: false }, numbers: { wideSide: 4.49 } }), 'wideSide.min')?.status,
    ).toBe('outside')
    expect(
      field(run('RS4', { answers: { lane: true }, numbers: { width: 9, coverage: 46 } }), 'coverage.max')?.status,
    ).toBe('outside')
    expect(field(run('RM1', { numbers: { area: 2000, units: 6 } }), 'units.max')?.status).toBe('within')
    expect(field(run('RM2', { numbers: { area: 500, units: 4 } }), 'units.max')?.status).toBe('within')
    expect(field(run('RM3', { numbers: { area: 280, units: 4 } }), 'units.max')?.status).toBe('outside')
    expect(field(run('Z19', { form: 'apartment', numbers: { rear: 5.99 } }), 'rear.min')?.status).toBe('outside')
    expect(field(run('Z9', { form: 'other', numbers: { height: 7.99 } }), 'height.min')?.status).toBe('outside')
    expect(field(run('Z9', { form: 'two', work: ['subdivision'], numbers: { area: 845 } }), 'area.max')?.status).toBe(
      'within',
    )
    expect(field(run('Z22', { form: 'commercial', numbers: { height: 12.1 } }), 'height.max')?.status).toBe('outside')
    expect(field(run('RS2', { work: ['secondary'], numbers: { floor: 101 } }), 'floor.max')?.status).toBe('outside')
    expect(
      field(run('RS4', { work: ['accessory'], numbers: { accessoryArea: 61, width: 8 } }), 'accessoryArea.max')?.status,
    ).toBe('outside')
    expect(find(run('RT1', { work: ['subdivision'] }), 'RT1.width')?.status).toBe('conflict')
  })
})
describe('municipal permit referrals', () => {
  it('distinguishes missing and absent mapping, groundwater activities and hazard exemptions', () => {
    expect(find(run('RS2'), 'dp.flood')?.status).toBe('missing')
    const s = site('RS2', ['riparian'])
    s.overlays[1].status = 'no-overlap'
    expect(find(evaluate(c, s, { date, work: ['land'] }, history).findings, 'dp.riparian')?.status).toBe('inactive')
    const f = run('C4lc', { work: ['subdivision'], answers: { boundary: true, groundwaterUse: false } }, [
      'groundwater',
      'slopes',
    ])
    expect(find(f, 'dp.groundwater')?.status).toBe('inactive')
    expect(find(f, 'dp.slopes')?.detail).toContain('Potential exemption')
    expect(find(f, 'servicing')?.detail).toContain('Urban override')
    expect(find(run('C9'), 'servicing')?.detail).not.toContain('Urban override')
  })
  it('uses Z22 parking coefficients, preserves visitor fractions and never hides accessible parking', () => {
    const proposal = {
      use: 'housing, apartment',
      numbers: { studio: 4, oneBed: 0, twoBed: 0, threeBed: 0, units: 4, stalls: 4 },
    }
    expect(find(run('Z22', proposal), 'parking')?.detail).toContain('4 baseline')
    expect(find(run('RM1', proposal), 'parking')?.detail).toContain('5 baseline')
    const transit = run('RM1', proposal, ['schedule-j'])
    expect(find(transit, 'parking')).toBeUndefined()
    expect(find(transit, 'parking.accessible')).toBeDefined()
  })
  it('retains strict annual, inclusive volume, area and duration boundaries', () => {
    const soil = (netSoil: number, totalSoil = 25000, months = 36) =>
      run('AG', { work: ['soil'], numbers: { area: 10000, netSoil, totalSoil, months } })
    expect(find(soil(99.99), 'soil.short')).toBeUndefined()
    expect(find(soil(100), 'soil.short')?.status).toBe('review')
    expect(find(soil(100, 25001), 'soil.short')?.status).toBe('outside')
    expect(find(soil(100, 25000, 37), 'soil.short')?.status).toBe('outside')
  })
  it('keeps riparian controls even with a driveway permit', () => {
    const f = run(
      'AG',
      {
        work: ['trees'],
        bank: 'river',
        numbers: { treeDistance: 30, driveWidth: 7 },
        answers: { agAccess: true, drivePermit: true },
      },
      ['riparian'],
    )
    expect(find(f, 'trees.bank')?.detail).toContain('Tree within distance')
    expect(find(f, 'trees.access')?.status).toBe('review')
  })
  it('checks simultaneous activities, retaining, flood, charge and heritage questions', () => {
    const f = run('RS1', {
      form: 'two',
      work: ['sign', 'wall', 'highway', 'demolition'],
      answers: { bluff: true, majorRiver: false, floodFill: true },
      numbers: { bluffHeight: 6, floodDistance: 17, wallHeight: 1.2, parcelDensity: 20, avgWidth: 14 },
    })
    expect(find(f, 'wall')?.status).toBe('inactive')
    expect(find(f, 'flood.setback')?.status).toBe('outside')
    expect(find(f, 'dcc.reduction')?.status).toBe('inactive')
    for (const id of ['sign', 'building', 'highway', 'heritage']) expect(find(f, id)).toBeDefined()
    expect(find(run('RS1', { work: ['wall'], numbers: { wallHeight: 1.201 } }), 'wall')?.status).toBe('review')
  })
})

describe('portable municipal replay', () => {
  it('recomputes rather than copying saved outputs', () => {
    const result = evaluate(c, site(), { work: ['principal'], date, numbers: { height: 12 } }, history)
    const saved = JSON.parse(JSON.stringify({ ...result, findings: [], sources: {} }))
    const facts = savedInputs(saved)
    expect(evaluate(c, facts.site, facts.project, history).findings).toEqual(result.findings)
    expect(() => savedInputs({ ...saved, observation: { ...observation, catalogue: 'changed' } })).toThrow()
    saved.evidence.layers.push(saved.evidence.layers[0])
    expect(() => savedInputs(saved)).toThrow()
  })
  it('ignores inactive zoning and does not fabricate history from an unscoped file', () => {
    const parcel = site()
    parcel.overlays[0].status = 'unavailable'
    const result = evaluate(c, parcel, { date, work: ['principal'] }, history)
    expect(result.zones).toEqual([])
    expect(() => savedInputs(result)).toThrow()
    expect(() => savedInputs(evaluate(c, site(), { date: '2010-01-01', work: [] }, history))).toThrow()
  })
})
