import { readFileSync } from 'node:fs'
import { beforeAll, expect, it } from 'vitest'
import { offsetPoint, siteRectangle } from '@pgmaps/geo-toolkit/planning'
import { decodeFindingsReport } from '@ahzs645/legalkit/rules'
import { toGeo, type CitySheet } from '@/lib/pgCity'
import type { Catalogue } from '@/maps/bcassessment/bylaws/municipal/model'
import { createStudy } from '../study'
import type { SiteBuilding } from '../types'
import { checkZoning } from './check'
import { builtZone, zonePortions } from './measure'

const origin: [number, number] = [-122.746, 53.916]
const centre: [number, number] = [-122.746, 53.916]
const site = siteRectangle(centre, 40, 40)
let catalogue: Catalogue
beforeAll(() => {
  catalogue = JSON.parse(readFileSync('src/maps/bcassessment/bylaws/municipal/catalogue.json', 'utf8'))
})

const block = (id: string, width: number, height: number | null, floors: number | null = null): SiteBuilding => ({
  id,
  name: 'Block ' + id,
  geometry: siteRectangle(centre, width, 20),
  heightM: height,
  floors,
  use: null,
  source: 'Drawn',
})
const study = (...proposed: SiteBuilding[]) =>
  createStudy({ site, baseline: [], proposed, corridor: null, floorHeightM: 3 })

function check(buildings: SiteBuilding[], options: Partial<Parameters<typeof checkZoning>[0]> = {}) {
  const model = study(...buildings)
  const portion = {
    code: options.code ?? 'P2',
    areaM2: model.areaM2,
    parts: [site],
  }
  const result = checkZoning({
    catalogue,
    study: model,
    baseline: false,
    code: 'P2',
    portion,
    zones: 1,
    use: '',
    units: null,
    ...options,
  })
  const outcome = (label: string) => result.limits.find((row) => row.label.startsWith(label))?.outcome
  return { ...result, outcome }
}

// P2 allows 12 m and 40% coverage (§ 13.2.5).
it('compares the drawn height and coverage with the zone, and links each clause', () => {
  const low = check([block('a', 20, 12)])
  expect(low.numbers).toMatchObject({ height: 12, storeys: 4, coverage: 25, far: 1 })
  expect(low.limits.map(({ label, outcome }) => [label, outcome])).toEqual([
    ['Height (m)', 'within'],
    ['Site coverage (%)', 'within'],
  ])
  expect(low.limits[0]).toMatchObject({ detail: '12 · maximum 12', clause: '§ 13.2.5(1)' })
  expect(low.limits[0].href).toMatch(/^https:\/\/www\.princegeorge\.ca\/.+#page=187$/)
  const high = check([block('a', 34, 12.5), block('b', 1, 3)])
  expect(high.outcome('Height')).toBe('outside')
  expect(high.outcome('Site coverage')).toBe('outside')
  expect(high.over.map(({ id }) => id)).toEqual(['a'])
})

it('never calls a height within the limit while a building has none', () => {
  const unknown = check([block('a', 10, 6), block('b', 10, null)])
  expect(unknown.outcome('Height')).toBe('missing')
  expect(unknown.unknownHeights).toBe(1)
  // One known building over the limit settles it, whatever the other is.
  expect(check([block('a', 10, 14), block('b', 10, null)]).outcome('Height')).toBe('outside')
})

it('compares homes per hectare only when a number of homes is given', () => {
  // C1: 280 homes a hectare. The site is 0.16 ha.
  expect(check([block('a', 20, 12)], { code: 'C1' }).outcome('Density')).toBe('missing')
  const dense = check([block('a', 20, 12)], { code: 'C1', units: 60 })
  expect(dense.limits.find(({ label }) => label.startsWith('Density'))?.detail).toMatch(/^37\d/)
  expect(dense.outcome('Density')).not.toBe('within')
})

it('leaves a hand-picked zone unresolved in the exported report and says what stood in for the lot', () => {
  const mapped = check([block('a', 20, 15)])
  const tried = check([block('a', 20, 15)], { portion: null })
  expect(tried.outcome('Height')).toBe('outside')
  const text = (file: string) => JSON.stringify(decodeFindingsReport(file))
  expect(text(mapped.file())).toContain('not a legal parcel')
  expect(text(tried.file())).toContain('chosen by hand')
  const height = (result: typeof mapped) => result.review.findings.find(({ id }) => id.includes('.height.'))
  expect(height(mapped)?.status).toBe('outside')
  expect(height(tried)).toMatchObject({ status: 'review', conditionalStatus: 'outside' })
})

it('splits the study area by zone and measures each part on its own', () => {
  const half = (code: string, x: number): CitySheet['zones'][number] => ({
    code,
    rings: [
      [
        [x, -100],
        [x + 100, -100],
        [x + 100, 100],
        [x, 100],
        [x, -100],
      ],
    ],
  })
  // A sliver under 1% is a drawing difference, not a second zone.
  const sheet = { origin, zones: [half('P2', -100), half('C1', 0), { ...half('M1', 19.9) }] }
  const model = study(block('a', 20, 15))
  const portions = zonePortions(sheet, model)
  expect(portions.map(({ code }) => code).sort()).toEqual(['C1', 'P2'])
  const [west, north] = toGeo([-20, -20], origin)
  expect(model.bounds[0]).toBeCloseTo(west, 5)
  expect(model.bounds[3]).toBeCloseTo(north, 5)
  for (const portion of portions) {
    expect(portion.areaM2).toBeCloseTo(model.areaM2 / 2, -1)
    const part = check([block('a', 20, 15)], { code: portion.code, portion, zones: 2 })
    expect(part.numbers.coverage).toBeCloseTo(25, 0)
  }
})

it('starts on the zone that holds the buildings, not the larger one beside it', () => {
  const part = (code: string, x: number, width: number) => ({
    code,
    areaM2: width * 40,
    parts: [siteRectangle(offsetPoint(centre, x, 0), width, 40)],
  })
  const portions = [part('P1', -8, 24), part('C1', 12, 16)]
  const east = { ...block('a', 8, 9), geometry: siteRectangle(offsetPoint(centre, 12, 0), 8, 10) }
  expect(builtZone(portions, study(east).proposed)).toBe('C1')
  expect(builtZone(portions, [])).toBe('P1')
  expect(builtZone([], study(east).proposed)).toBeNull()
})
