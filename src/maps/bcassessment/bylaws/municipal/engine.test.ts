import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cutoffFit, materialZones } from './comparison'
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
  it('returns dated contract evidence only for exact City lot, district lot and plan matches', () => {
    for (const [lot, districtLot, plan, number, adopted] of [
      ['A', '750', '23849', '8943', '2019-10-07'],
      ['75', '4028', '24401', '9227', '2022-06-13'],
    ]) {
      const parcel = { ...site(), legal: { lot, districtLot, plan } }
      const review = evaluate(c, parcel, { date, work: [] }, history)
      expect(review.contractLeads.map((x) => x.number)).toEqual([number])
      expect(savedInputs(review).site.legal).toEqual(parcel.legal)
      expect(evaluate(c, parcel, { date: adopted, work: [] }, history).contractLeads).toHaveLength(1)
      expect(evaluate(c, parcel, { date: '2019-10-06', work: [] }, history).contractLeads).toEqual([])
      expect(
        evaluate(c, { ...parcel, legal: { lot, districtLot, plan: 'other' } }, { date, work: [] }, history)
          .contractLeads,
      ).toEqual([])
    }
  })
  it('keeps the 9591 map conflict distinct from the animal-use exception', () => {
    const pid = history.amendments.find((row) => row.number === '9591')!.matches[0].pid
    const f = evaluate(
      c,
      { ...site('AR1'), pid },
      { date, work: ['subdivision'], numbers: { area: 500 } },
      history,
    ).findings
    expect(find(f, 'scope.9591')).toMatchObject({
      status: 'conflict',
      detail: expect.stringMatching(/Except Plan 30943.*Appendix A.*9.3.7/),
    })
    expect(field(f, 'area.min')?.status).toBe('review')
  })
  it('flags adopted map conflicts independently of the cadastral label', () => {
    for (const [number, expected, actual] of [
      ['9435', 'RM2', 'RT1'],
      ['9446', 'RM5', 'RS2'],
    ]) {
      const s = site(actual, ['zoning-exhibit-' + number + '-' + expected])
      Object.assign(s.overlays[1], { status: 'review', zoneDiscrepancy: [actual] })
      const result = evaluate(c, s, { date, work: ['principal'] }, history)
      expect(result.zones).toEqual([actual, expected])
      expect(result.zoneOptions[1].sources).toEqual(['Exhibit ' + number])
      expect(result.history.find((v) => v.number === number)?.targets).toContain(expected)
      expect(result.findings.some((v) => v.status === 'conflict')).toBe(true)
    }
  })
})
describe('zoning', () => {
  it('distinguishes a missing code, a tie and a smaller zone filtered out of the audit', () => {
    const areas = { AG: 5, RS2: 980, RS2m: 10 }
    expect(materialZones(areas, 1000)).toEqual(['RS2'])
    expect(materialZones(areas, 1000, 5, 0.005)).toEqual(['RS2', 'RS2m'])
    expect(cutoffFit(['AG', 'RS2'], areas)).toBe('order')
    expect(cutoffFit(['RS2'], { RS2: 20, RS1: 20 })).toBe('order')
    expect(cutoffFit(['AG', 'P1'], areas)).toBe('absent')
    expect(cutoffFit(['RS2', 'RS2m'], areas)).toBe('possible')
  })
  it.each([
    ['RS1', 845, 20],
    ['AR3', 4000, 35],
  ] as const)('checks both subdivision minima for %s', (code, area, width) => {
    for (const d of [-0.01, 0, 0.01]) {
      const f = run(code, { work: ['subdivision'], form: 'single', numbers: { area: area + d, width: width + d } })
      for (const id of ['area.min', 'width.min']) expect(field(f, id)?.status).toBe(d < 0 ? 'outside' : 'within')
    }
  })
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
    expect(both.filter((f) => f.id.endsWith('.coverage.max')).map((f) => f.status)).toEqual(['review', 'review'])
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
    expect(find(run('RT1', { work: ['subdivision'] }), 'RT1.width')?.status).toBe('review')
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
  it('retains conflicting field, map and conditional results through replay', () => {
    const input = { ...site('AR3'), cityZoning: { mapped: ['AR3'], attribute: ['RS1'], records: 1 } }
    const r = evaluate(
      c,
      input,
      { date, work: ['subdivision'], form: 'single', numbers: { area: 1000, width: 25 } },
      history,
    )
    expect(r.zones).toEqual(['AR3', 'RS1'])
    expect(find(r.findings, 'zone.cadastre')).toMatchObject({ status: 'conflict', evidenceLevel: 'unresolved' })
    for (const [code, result] of [
      ['AR3', 'outside'],
      ['RS1', 'within'],
    ]) {
      for (const field of ['area.min', 'width.min'])
        expect(r.findings.find((f) => f.id.startsWith(code + '.') && f.id.endsWith(field))).toMatchObject({
          status: 'review',
          conditionalStatus: result,
          evidenceLevel: 'unresolved',
        })
    }
    const facts = savedInputs(JSON.parse(JSON.stringify({ ...r, zoneOptions: [], findings: [] })))
    expect(evaluate(c, facts.site, facts.project, history).findings).toEqual(r.findings)
    expect(evaluate(c, input, { date: '2015-10-01', work: ['principal'] }, history).zoneOptions).toEqual([])
  })
  it('separates suffixes, unknown codes and zone-dependent permits', () => {
    const input = { ...site('RS2'), cityZoning: { mapped: ['RS2'], attribute: ['RS2m', 'AG', 'AF0-2'], records: 1 } }
    const r = evaluate(c, input, { date, work: ['trees', 'principal'], use: 'housing, manufactured' }, history)
    expect(r.zones).toEqual(['RS2', 'RS2m', 'AG', 'AF0-2'])
    expect(find(r.findings, 'AF0-2.unknown')?.status).toBe('missing')
    expect(find(r.findings, 'AG.permit.trees')?.status).toBe('review')
    expect(r.questions).toContain('agAccess')
    expect(new Set(r.findings.map((f) => f.id)).size).toBe(r.findings.length)
  })
  it('keeps both area readings unresolved only inside the gap', () => {
    for (const area of [3999.99, 4000, 4049.99, 4050]) {
      const f = run('RS2', { answers, numbers: { area, units: 3 } })
      if (area >= 4000 && area < 4050) {
        expect(find(f, 'RS2.areaReadings')?.detail).toMatch(/outside.*within/)
        expect(find(f, 'RS2.units')).toBeUndefined()
      } else expect(find(f, 'RS2.areaReadings')).toBeUndefined()
    }
  })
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

describe('municipal audit regressions', () => {
  it('holds inconsistent forms, including imported choices, and infers a defined housing column', () => {
    const use = 'housing, apartment'
    const numbers = { area: 510, units: 5, front: 3.5, rear: 3.5 }
    for (const form of ['commercial', 'other', 'two', 'mixed'] as const) {
      for (const code of ['Z19', 'RS2']) {
        const f = run(code, { use, form, numbers, answers })
        expect(find(f, 'form.conflict')?.status).toBe('conflict')
        expect(f.some((v) => v.id.startsWith(code + '.') && v.status === 'within')).toBe(false)
        expect(find(f, 'building')).toBeDefined()
      }
    }
    expect(find(run('RS2', { use, numbers, answers }), 'RS2.units')?.status).toBe('outside')
    expect(field(run('Z19', { use, numbers }), 'rear.min')?.status).toBe('outside')
    expect(
      field(run('Z19', { use, form: 'mixed', answers: { mixedConfirmed: true }, numbers }), 'front.min')?.status,
    ).toBe('outside')
  })
  it('never treats ground floor or accessory footprint as gross floor area', () => {
    const principal = { form: 'single' as const, numbers: { floor: 65 } }
    expect(field(run('Z9', principal), 'gross.min')?.status).toBe('missing')
    expect(field(run('Z9', { ...principal, numbers: { floor: 65, gross: 90 } }), 'gross.min')?.status).toBe('within')
    const accessory = {
      work: ['accessory'] as Project['work'],
      form: 'single' as const,
      numbers: { accessoryArea: 70 },
    }
    expect(field(run('Z9', accessory), 'accessoryGross.max')?.status).toBe('missing')
    expect(
      field(run('Z9', { ...accessory, numbers: { accessoryArea: 70, accessoryGross: 110 } }), 'accessoryGross.max')
        ?.status,
    ).toBe('outside')
    expect(field(run('RS2', accessory), 'accessoryArea.max')?.status).toBe('within')
  })
  it.each([
    ['Z9', 'principal', 'single', 'gross', 'min', 80],
    ['Z9', 'principal', 'two', 'gross', 'min', 120],
    ['Z9', 'accessory', 'single', 'accessoryGross', 'max', 90],
    ['Z14', 'accessory', 'single', 'accessoryGross', 'max', 90],
    ['Z14', 'subdivision', 'single', 'area', 'max', 845],
    ['RM9', 'accessory', 'other', 'spaceGross', 'max', 10],
    ['RM8', 'principal', 'mixed', 'commercialGross', 'max', 1680],
    ['Z8', 'principal', 'commercial', 'serviceGross', 'max', 500],
  ] as const)('checks %s %s %s %s %s at %d', (code, work, form, key, op, limit) => {
    const check = (value?: number) =>
      field(
        run(code, {
          form,
          work: [work],
          answers: { appendix8050: false, z8Exception: false },
          numbers: { [key]: value },
        }),
        key + '.' + op,
      )?.status
    expect(check()).toBe('missing')
    expect(check(limit)).toBe('within')
    expect(check(limit + (op === 'max' ? 0.01 : -0.01))).toBe('outside')
  })
  it('requires evidence for special lots, service uses and manufactured home boundaries', () => {
    expect(find(run('Z14', { work: ['subdivision'], numbers: { area: 900 } }), 'Z14.appendix8050')?.status).toBe(
      'missing',
    )
    expect(
      find(run('Z14', { work: ['subdivision'], answers: { appendix8050: true } }), 'Z14.appendix8050')?.status,
    ).toBe('review')
    expect(field(run('Z8', { numbers: { serviceGross: 501 } }), 'serviceGross.max')?.status).toBe('review')
    const park = run('RM9', {
      use: 'manufactured home park',
      numbers: { area: 10000, units: 23, parkSpaceWidth: 13, parkSpaceArea: 349, coverage: 46 },
    })
    for (const id of ['density.max', 'coverage.max', 'parkSpaceArea.min'])
      expect(field(park, id)?.status).toBe('outside')
    expect(field(park, 'parkSpaceWidth.min')?.status).toBe('within')
  })
  it('preserves the original observation and map provenance and rejects swapped engine versions', () => {
    const capturedAt = '2026-12-13T00:00:00.000Z'
    const r = evaluate(c, { ...site(), capturedAt }, { date: '2026-12-11', work: ['principal'] }, history)
    expect(r.current).toBe(true)
    expect(r.observation.observed).toBe('2026-12-11')
    expect(savedInputs(r).site.capturedAt).toBe(capturedAt)
    expect(() => savedInputs({ ...r, engineRevision: 'a'.repeat(64) })).toThrow()
    expect(() => savedInputs({ ...r, project: { ...r.project, date: '2020-01-01' } })).toThrow()
    expect(savedInputs({ ...r, format: 'pgmaps-municipal-1', engineRevision: undefined }).project.date).toBe(
      '2026-12-11',
    )
  })
})

describe('published Council variance measurements', () => {
  interface Motion {
    permit: string
    meeting: string
    approvalMotion: 'carried' | 'defeated'
    minutes: string
    pdfSha256: string
    zone: string
    work: Project['work'][number]
    checks: {
      field: string
      op: 'min' | 'max'
      clause: string
      baseline: number
      proposed: number
      conditional: boolean
    }[]
  }
  const motions: Motion[] = JSON.parse(
    readFileSync('docs/research/prince-george-bylaws/council-variances.json', 'utf8'),
  )
  it('includes carried and defeated main motions with distinct, dated source references', () => {
    expect(new Set(motions.map((v) => v.permit)).size).toBe(motions.length)
    expect(new Set(motions.map((v) => v.approvalMotion))).toEqual(new Set(['carried', 'defeated']))
    expect(motions.flatMap((v) => v.checks).length).toBeGreaterThanOrEqual(16)
    for (const row of motions) {
      expect(row.meeting <= date).toBe(true)
      expect(row.minutes).toMatch(
        /^https:\/\/pub-princegeorge\.escribemeetings\.com\/filestream\.ashx\?DocumentId=\d+#page=\d+$/,
      )
      expect(row.pdfSha256).toMatch(/^[a-f0-9]{64}$/)
    }
  })
  for (const row of motions) {
    it(row.permit + ' checks the printed baseline and each departure independently of the vote', () => {
      // Neither the requested outcome nor the vote is part of the evaluator input.
      for (const x of row.checks) {
        const check = (value: number) =>
          find(
            run(row.zone, {
              work: [row.work],
              answers: row.zone === 'Z8' ? { z8Exception: false } : {},
              numbers: { [x.field]: value },
            }),
            [row.zone, row.work, x.clause, x.field, x.op].join('.'),
          )
        const departure = check(x.proposed)
        expect(departure).toMatchObject({
          bylaw: '7850',
          clause: x.clause,
          status: x.conditional ? 'review' : 'outside',
        })
        expect(departure?.detail).toContain((x.op === 'min' ? 'minimum ' : 'maximum ') + x.baseline)
        if (x.conditional) expect(departure?.detail).toContain('Outside printed value')
        expect(check(x.baseline)?.status).toBe(x.conditional ? 'review' : 'within')
      }
    })
  }
})

describe('extracted scalar boundary regression', () => {
  it('does not supply missing measures and checks both sides of direct limits', () => {
    let tested = 0
    for (const [code, zone] of Object.entries(c.zones))
      for (const l of zone.limits) {
        if (l.conditional || l.field === 'density') continue
        if (['RT1', 'RT2', 'Z14'].includes(code) && l.scope === 'subdivision' && ['width', 'area'].includes(l.field))
          continue
        const id = [code, l.scope, l.clause, l.field, l.op].join('.')
        const step = ['units', 'buildings', 'perBuilding'].includes(l.field) ? 1 : 0.01
        for (const value of [undefined, l.value, l.value + (l.op === 'max' ? step : -step)]) {
          if (value !== undefined && (value < 0 || (l.field === 'coverage' && value > 100))) continue
          const f = run(code, { work: [l.scope], numbers: { [l.field]: value } })
          expect(find(f, id)?.status, id).toBe(
            value === undefined ? 'missing' : value === l.value ? 'within' : 'outside',
          )
          tested++
        }
      }
    expect(tested).toBeGreaterThanOrEqual(2004)
  })
})

describe('questions resolved from the printed zoning provisions', () => {
  const subdivision: Partial<Project> = { work: ['subdivision'], form: 'single', numbers: { area: 1000, width: 25 } }
  it('retains the City combined code without inferring permission for qualified uses', () => {
    expect(baseZone('C1lc')).toBe('C1')
    expect(find(run('C1lc', { use: 'retail, cannabis' }), 'C1lc.use')).toMatchObject({
      status: 'review',
      detail: expect.stringContaining('C1c'),
    })
    expect(find(run('AF0-1'), 'AF0-1.unknown')).toMatchObject({
      status: 'missing',
      page: 38,
      detail: expect.stringContaining('letter O'),
    })
    for (const code of ['AF0-1', 'AF0-2', 'AFO-1', 'AFO-2', 'Z18', 'C9r', 'RS5c']) expect(baseZone(code)).toBe(code)
    for (const zone of ['AR3', 'RS1', 'RS2']) {
      const use = 'housing, manufactured'
      expect(find(run(zone, { use }), zone + '.use')?.detail).toContain('Required designation ' + zone + 'm')
      expect(find(run(zone + 'm', { use }), zone + 'm.use')?.detail).not.toContain('differs')
    }
  })
  it('carries conflicting area sources into saved review without filling in a project measurement', () => {
    const input = {
      ...site(),
      parcelArea: 4001.60653,
      parcelMapArea: { status: 'found' as const, squareMetres: 276.3572, plan: null },
    }
    const out = evaluate(c, input, { date, work: ['principal'], answers }, history)
    expect(find(out.findings, 'identity.area')?.status).toBe('conflict')
    expect(out.project.numbers.area).toBeUndefined()
    const reloaded = savedInputs(out)
    const findings = evaluate(
      c,
      reloaded.site,
      { ...reloaded.project, numbers: { area: 500, units: 4 } },
      history,
    ).findings
    expect(find(findings, 'RS2.units')).toMatchObject({ status: 'review', conditionalStatus: 'within' })
    expect(
      find(
        evaluate(c, { ...input, parcelArea: 280 }, { date, work: ['principal'] }, history).findings,
        'identity.area',
      ),
    ).toBeUndefined()
  })
  it('tests the minimum independently of actual area and respects definite exclusions', () => {
    for (const area of [280, 281, 3999, 4000, 4049.99]) {
      const f = run('AR3', { answers, numbers: { area, units: 4 } })
      expect(find(f, 'AR3.eligibility')?.detail).toContain('subdivision minimum (§ 5.18.1(d))')
      expect(find(f, 'AR3.areaReadings')?.detail).toContain(
        area <= 280 ? '3 dwellings (outside)' : '4 dwellings (within)',
      )
      expect(find(f, 'AR3.units')).toBeUndefined()
    }
    for (const [area, water] of [
      [4050, true],
      [4025, false],
    ] as const) {
      const f = run('AR3', { answers: { ...answers, water }, numbers: { area, units: 4 } })
      expect(find(f, 'AR3.eligibility')?.status).toBe('review')
      expect(find(f, 'AR3.areaReadings')).toBeUndefined()
      expect(find(f, 'AR3.units')?.status).toBe('outside')
    }
  })
  it('checks a small positive Schedule K intersection separately from contact', () => {
    for (const overlap of ['small', 'edge'] as const) {
      const input = {
        ...site(),
        scheduleK: {
          assessment: { coverage: 'full', overlap, squareMetres: overlap === 'small' ? 1 : 0, pages: [1] },
          city: null,
        },
      } as Site
      const f = evaluate(
        c,
        input,
        { date, work: ['principal'], answers: { ...answers, schedule: false }, numbers: { area: 500, units: 4 } },
        history,
      ).findings
      expect(find(f, 'RS2.eligibility')?.status).toBe(overlap === 'small' ? 'conflict' : 'review')
      expect(find(f, 'RS2.units')?.status).toBe(overlap === 'small' ? undefined : 'outside')
    }
  })
  it('compares RT1 site minima separately from the lot maximum', () => {
    const f = run('RT1', { ...subdivision, numbers: { width: 15, lotWidth: 12 }, answers: { sameWidth: false } })
    expect(field(f, 'width.min')).toMatchObject({ status: 'review', detail: expect.stringContaining('minimum 15') })
    expect(field(f, 'lotWidth.max')).toMatchObject({ status: 'review', detail: expect.stringContaining('maximum 12') })
    expect(find(f, 'RT1.width')?.status).toBe('review')
    expect(find(run('RT1', { ...subdivision, answers: { sameWidth: true } }), 'RT1.width')?.status).toBe('conflict')
    const attached = run('RT1', {
      ...subdivision,
      form: 'two',
      numbers: { width: 9, lotWidth: 9 },
      answers: { sameWidth: true, attached: true },
    })
    expect(find(attached, 'RT1.width')?.status).toBe('review')
    expect(field(attached, 'width.min')?.detail).toContain('minimum 8.5')
  })
  it('holds only affected individual-lot comparisons for subdivision exceptions', () => {
    const check = (zone: string, a: Project['answers']) => run(zone, { ...subdivision, answers: a })
    for (const a of [
      { strataLot: true },
      { strataLot: true, planMeetsMinimums: true },
      { airSpaceParcel: true },
      { specialSubdivision: true },
    ]) {
      const f = check('Z11', a)
      expect(field(f, 'area.min')).toBeUndefined()
      expect(field(f, 'width.min')).toBeUndefined()
      expect(field(f, 'area.max')?.status).toBe('within')
      expect(find(f, 'Z11.subdivision.exceptions')?.status).toBe('review')
    }
    expect(field(check('Z11', { strataLot: true, planMeetsMinimums: false }), 'area.min')?.status).toBe('outside')
    expect(field(check('AR3', { strataLot: true, planMeetsMinimums: true }), 'area.min')?.status).toBe('outside')
    expect(field(check('RS1', { dedication: true }), 'area.max')?.status).toBe('within')
    for (const zone of ['RS1', 'Z14']) {
      const f = check(zone, { consolidation: true, appendix8050: false })
      expect(field(f, 'area.max')).toBeUndefined()
      expect(field(f, 'area.min')).toBeUndefined()
      expect(field(f, 'width.min')).toBeDefined()
    }
  })
  it('treats a possible strata plan as a prompt, without assuming the proposed lot type', () => {
    const input = { ...site('Z11'), legal: { lot: '1', plan: 'EPS1234', districtLot: '1' } }
    const screen = (a: Project['answers']) => evaluate(c, input, { date, ...subdivision, answers: a }, history).findings
    expect(field(screen({}), 'area.min')).toBeUndefined()
    expect(field(screen({ strataLot: false }), 'area.min')?.status).toBe('outside')
  })
  it('computes conditional area bounds only for an evidenced split with aligned sources', () => {
    const codes = ['RS1', 'RS2']
    const screen = (
      attribute = codes,
      evidence = 'Survey, test only',
      a: Project['answers'] = { splitApplies: true },
    ) =>
      evaluate(
        c,
        { ...site(codes.join('/')), cityZoning: { attribute, mapped: codes, records: 1 } },
        { date, ...subdivision, evidence, answers: a, numbers: { area: 800, width: 25 } },
        history,
      ).findings
    expect(find(screen(), 'zone.split.min')).toMatchObject({
      status: 'review',
      conditionalStatus: 'outside',
      detail: expect.stringContaining('845 m²'),
    })
    expect(find(screen(), 'zone.split.max')).toMatchObject({
      status: 'review',
      conditionalStatus: 'within',
      detail: expect.stringContaining('2000 m²'),
    })
    for (const f of [
      screen(['RS1']),
      screen(codes, ''),
      screen(codes, 'survey', {}),
      screen(codes, 'survey', { splitApplies: true, consolidation: true }),
    ])
      expect(find(f, 'zone.split.min')).toBeUndefined()
  })
})
