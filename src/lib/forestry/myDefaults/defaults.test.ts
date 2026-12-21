import { describe, expect, it } from 'vitest'
import { readAreas, readBounds } from './areas'
import { areaId, areaLabel, FACTORY, parseDefaults } from './defaults'
import type { Fetch } from '../wfsReads'

describe('a planner’s defaults', () => {
  it('reads back what it kept, and takes PGMaps’ own number for anything unusable', () => {
    expect(parseDefaults(null)).toEqual(FACTORY)
    expect(parseDefaults('text')).toEqual(FACTORY)
    const mine = {
      area: { kind: 'bcts', name: 'Kettle', office: 'Kamloops', bounds: [-123, 54, -122, 55] },
      fsp: '643',
      assume: { beside: 250, greenUp: 15, recovery: 30, roadWidth: 12.5 },
      spread: 5,
      even: 'volume',
      ceiling: 25,
    }
    expect(parseDefaults(JSON.parse(JSON.stringify(mine)))).toEqual(mine)
    expect(
      parseDefaults({
        area: { kind: 'tsa', name: '  ', bounds: [1] },
        fsp: '<b>',
        assume: { beside: 9999, greenUp: 0, recovery: 12.5, roadWidth: 900 },
        spread: 'ten',
        ceiling: 0,
      }),
    ).toEqual(FACTORY)
    // An outline that cannot be real is dropped, not the area.
    expect(parseDefaults({ area: { kind: 'tsa', name: 'Arrow TSA', bounds: [5, 5, 4, 6] } }).area).toEqual({
      kind: 'tsa',
      name: 'Arrow TSA',
    })
  })

  it('tells two offices’ areas of one name apart', () => {
    const kettle = (office: string) => ({ kind: 'bcts' as const, name: 'Kettle', office })
    expect(areaId(kettle('A'))).not.toBe(areaId(kettle('B')))
    expect(areaLabel(kettle('A'))).toBe('BCTS Kettle operating area')
  })
})

describe('the areas to choose from', () => {
  const asked: string[] = []
  const answer =
    (reply: (ask: URLSearchParams) => unknown): Fetch =>
    async (url, init) => {
      const query = new URLSearchParams(init?.body ?? url.split('?')[1])
      asked.push(query.get('where') ?? query.get('CQL_FILTER')!)
      return { ok: true, status: 200, json: async () => reply(query) }
    }

  it('lists each once, supply areas first', async () => {
    const rows = (list: Record<string, unknown>[]) => ({
      features: list.map((properties) => ({ geometry: null, properties })),
    })
    const areas = await readAreas(
      answer((q) =>
        q.get('typeNames')!.includes('TSA')
          ? rows([{ TSA_NUMBER_DESCRIPTION: 'Prince George TSA' }, { TSA_NUMBER_DESCRIPTION: 'Prince George TSA' }])
          : rows([
              { OPERATING_AREA_NAME: 'Kettle', TIMBER_SALES_OFFICE_NAME: 'B' },
              { OPERATING_AREA_NAME: 'Kettle', TIMBER_SALES_OFFICE_NAME: 'A' },
              { OPERATING_AREA_NAME: 'Bowron', TIMBER_SALES_OFFICE_NAME: null },
            ]),
      ),
    )
    expect(areas.map(areaId)).toEqual(['tsa:Prince George TSA', 'bcts:Bowron:', 'bcts:Kettle:A', 'bcts:Kettle:B'])
  })

  it('finds the box round one, with its name quoted', async () => {
    const fetch = answer(() => ({ extent: { xmin: -123, ymin: 54, xmax: -122, ymax: 55 } }))
    expect(await readBounds({ kind: 'bcts', name: "O'Dell", office: 'A' }, fetch)).toEqual([-123, 54, -122, 55])
    expect(asked.at(-1)).toBe("OPERATING_AREA_NAME='O''Dell' AND TIMBER_SALES_OFFICE_NAME='A'")
    await expect(
      readBounds(
        { kind: 'tsa', name: 'Nowhere' },
        answer(() => ({ extent: { xmin: 'NaN' } })),
      ),
    ).rejects.toThrow(/could not be found/)
  })
})
