import { describe, expect, it } from 'vitest'
import type { Fetch } from '@/lib/forestry/wfsReads'
import { grownFrom, isYoung, leaveUntil } from './facts'
import { companyName, isUnsoldBcts } from './published'
import { readPublished, readTreated, readTrees, treesOf } from './readBeside'

// A hundredth of a degree is about 1.1 km north and 650 m east here.
const box = (west: number, south: number, east: number, north: number): GeoJSON.Polygon => ({
  type: 'Polygon',
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
})
const block = box(-122.5, 54, -122.49, 54.005)
/** Answers one read with these records, and keeps what was asked. */
type Records = { geometry: GeoJSON.Polygon; properties: Record<string, unknown> }[]
function server(records: Records, permits: Records = []) {
  const asked: URLSearchParams[] = []
  const fetch: Fetch = async (_url, init) => {
    const query = new URLSearchParams(init?.body)
    asked.push(query)
    const features = query.get('typeNames')?.includes('FTEN_CUT_BLOCK') ? permits : records
    return { ok: true, status: 200, json: async () => ({ features }) }
  }
  return { fetch, asked }
}

describe('how tall the trees beside a block are', () => {
  it('takes the year three quarters of the opening had trees 3 m tall', () => {
    expect(
      treesOf(40, 2000, [
        { ha: 25, year: 2015, height: 3.4, age: 12 },
        { ha: 10, year: 2018, height: 3, age: 14 },
        { ha: 5, year: 2018, height: 1, age: 9 },
      ]),
    ).toMatchObject({ surveyed: 2018, from: 2018 })
  })
  it('carries shorter trees forward no faster than they have grown', () => {
    // 2.4 m in 10 years: 0.6 m more takes another three.
    expect(treesOf(30, 2004, [{ ha: 30, year: 2016, height: 2.4, age: 10 }])).toEqual({
      surveyed: 2016,
      height: 2.4,
      from: 2019,
      projected: true,
    })
  })
  it('says nothing from seedlings, half an opening, bare ground or a survey older than the cut', () => {
    const tall = { year: 2016, height: 5, age: 20 }
    expect(treesOf(30, 2010, [{ ha: 30, year: 2014, height: 0.4, age: 3 }])).toBeUndefined()
    expect(treesOf(30, 2004, [{ ha: 14, ...tall }])).toBeUndefined()
    expect(treesOf(30, 2004, [{ ha: 20, ...tall }, { ha: 10, year: 2016 }])).toBeUndefined() // prettier-ignore
    expect(treesOf(30, 2016, [{ ha: 30, ...tall }])).toBeUndefined()
  })
  it('stands in for the usual age, whichever way it points', () => {
    const trees = { surveyed: 2016, height: 3.2, from: 2016 }
    expect(isYoung({ year: 2004, trees }, 2020, 20)).toBe(false)
    expect(isYoung({ year: 2004 }, 2020, 20)).toBe(true)
    expect(grownFrom({ year: 2004, trees: { ...trees, from: 2030, projected: true } }, 20)).toBe(2030)
    expect(isYoung({ year: 2030 }, 2027, 20)).toBe(false)
  })
  it('leaves out roads and standing trees, and matches surveys to the opening under them', async () => {
    const opening = { year: 2004, ha: 36, geometry: box(-122.52, 54, -122.51, 54.005) }
    const survey = (geometry: GeoJSON.Polygon, status: string, height?: number) => ({
      geometry,
      properties: {
        STOCKING_STATUS_CODE: status,
        REFERENCE_YEAR: 2016,
        S_SPECIES_HEIGHT_1: height ?? null,
        S_SPECIES_AGE_1: 12,
      },
    })
    const { fetch } = server([
      survey(box(-122.52, 54, -122.512, 54.005), 'IMM', 3.5),
      survey(box(-122.512, 54, -122.51, 54.005), 'NP'),
      // Someone else's opening.
      survey(box(-122.51, 54, -122.5, 54.005), 'IMM', 0.3),
    ])
    expect(await readTrees([opening], fetch)).toEqual([{ surveyed: 2016, height: 3.5, from: 2016 }])
  })
})

describe('blocks others have published', () => {
  const record = (geometry: GeoJSON.Polygon, properties: Record<string, unknown>) => ({
    geometry,
    properties: {
      FSP_HOLDER_NAME: 'CANADIAN FOREST PRODUCTS LTD.',
      LIFECYCLE_STATUS: 'Final',
      PLANNED_DEVELOPMENT_DATE: '2026-07-15Z',
      CREATE_DATE: '2026-07-14Z',
      ...properties,
    },
  })
  it('counts a block once, joins its parts, and measures what it covers', async () => {
    const west = box(-122.505, 54, -122.495, 54.005)
    const { fetch, asked } = server([
      record(west, { NAME: 'WIL1', LIFECYCLE_STATUS: 'Proposed', CREATE_DATE: '2026-06-12Z' }),
      record(west, { NAME: 'WIL1' }),
      record(box(-122.51, 54, -122.507, 54.005), { NAME: 'WIL1' }),
      record(box(-122.489, 54, -122.485, 54.005), { NAME: 'WIL2', LIFECYCLE_STATUS: 'Proposed' }),
      // Two kilometres off, inside no one's reach.
      record(box(-122.45, 54, -122.44, 54.005), { NAME: 'WIL3' }),
    ])
    const found = await readPublished(block, fetch)
    expect(found.map((b) => [b.company, b.name, b.final, b.year])).toEqual([
      ['Canadian Forest Products', 'WIL1', true, 2026],
      ['Canadian Forest Products', 'WIL2', false, 2026],
    ])
    expect(found[0].overlapHa).toBeCloseTo(18.2, 0)
    expect(found[0].ha).toBeGreaterThan(45)
    expect(found[1]).toMatchObject({ overlapHa: 0 })
    expect(found[1].metres).toBeCloseTo(65, -1)
    // Only a box is sent.
    expect(asked[0].get('CQL_FILTER')).toMatch(/^BBOX\(SHAPE,[-\d.,]+,'EPSG:4326'\)$/)
  })
  it('adds the permit to a published block, and finds permits on no map', async () => {
    const west = box(-122.505, 54, -122.495, 54.005)
    const permit = (geometry: GeoJSON.Polygon, properties: Record<string, unknown>) => ({
      geometry,
      properties: {
        CUT_BLOCK_FOREST_FILE_ID: 'N9Z',
        HARVEST_AUTH_CUTTING_PERMIT_ID: 'A1',
        BLOCK_STATUS_DATE: `${new Date().getFullYear()}-01-05Z`,
        PLANNED_HARVEST_DATE: '2027-12-05Z',
        ...properties,
      },
    })
    const east = box(-122.494, 54, -122.485, 54.005)
    const { fetch, asked } = server(
      [record(west, { NAME: 'WIL1', LIFECYCLE_STATUS: 'Proposed' })],
      [
        permit(west, { CUT_BLOCK_ID: 'WIL1' }),
        permit(east, { CUT_BLOCK_ID: '7', CUT_BLOCK_FOREST_FILE_ID: 'A12345', HARVEST_AUTH_CUTTING_PERMIT_ID: null }),
        // Long lapsed, already being logged, and clearing for something else.
        permit(east, { BLOCK_STATUS_DATE: '2011-01-05Z' }),
        permit(east, { DISTURBANCE_START_DATE: '2026-02-05Z' }),
        permit(east, { CUT_BLOCK_FOREST_FILE_ID: 'L12345' }),
      ],
    )
    const found = await readPublished(block, fetch)
    expect(found.map(({ company, name, final, permit, year }) => [company, name, final, permit, year])).toEqual([
      ['Canadian Forest Products', 'WIL1', true, 'N9Z cutting permit A1', 2027],
      [undefined, '7', true, 'licence A12345', 2027],
    ])
    expect(asked.map((q) => q.get('propertyName')).join()).not.toMatch(/CLIENT/)
  })
  it('names companies as they are said', () => {
    expect(companyName('CANADIAN FOREST PRODUCTS LTD.')).toBe('Canadian Forest Products')
    expect(companyName('NECHAKO LUMBER CO. LTD.')).toBe('Nechako Lumber')
    expect(companyName("AAT'UU  FORESTRY LIMITED PARTNERSHIP")).toBe("Aat'uu Forestry Limited Partnership")
    expect(companyName('TIMBER SALES MANAGER PRINCE GEORGE')).toBe('BC Timber Sales, Prince George')
    const sale = { company: companyName('TIMBER SALES MANAGER PRINCE GEORGE') }
    expect(isUnsoldBcts(sale)).toBe(true)
    expect(isUnsoldBcts({ ...sale, permit: 'licence A12345' })).toBe(false)
  })
})

describe('treated stands', () => {
  it('keeps the date to leave a fertilized stand until, and the words asked of others', async () => {
    const stand = (properties: Record<string, unknown>, geometry = block) => ({ geometry, properties })
    const { fetch } = server([
      stand({ ACTIVITY_DESCRIPTION: 'Commercial thin', HARVEST_PROTECTION_CRITERIA: 'Protect for 20 seasons.' }),
      stand({
        ACTIVITY_DESCRIPTION: 'Fertilization',
        ATU_COMPLETION_DATE: '2024-10-31Z',
        PROTECT_UNTIL_DATE: '2031-10-30Z',
        HARVEST_PROTECTION_CRITERIA: 'Protect for 7 seasons.',
      }),
      stand({ ACTIVITY_DESCRIPTION: 'Fertilization' }, box(-122.48, 54, -122.47, 54.005)),
    ])
    const found = await readTreated(block, fetch)
    expect(found).toMatchObject([
      { what: 'fertilized', done: 2024, until: '2031-10-30' },
      { what: 'thinned', asks: 'Protect for 20 seasons.' },
    ])
    expect(found[0].asks).toBeUndefined()
    expect(leaveUntil(found)?.year).toBe(2031)
    expect(leaveUntil([found[1]])).toBeUndefined()
  })
})
