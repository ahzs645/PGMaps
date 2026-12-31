import { describe, expect, it } from 'vitest'
import {
  authorityUrl,
  filterSales,
  licenceId,
  parseAuthorities,
  parseSchedule,
  quantity,
  resultUrl,
  saleDate,
} from './data'

function feature(values: Record<string, unknown>, west = -123) {
  return {
    type: 'Feature',
    geometry: {
      type: 'MultiPolygon',
      coordinates: [
        [
          [
            [west, 54],
            [west + 0.01, 54],
            [west + 0.01, 54.01],
            [west, 54.01],
            [west, 54],
          ],
        ],
      ],
    },
    properties: {
      LICENCE_ID: 'TA0012',
      BLOCK_ID: 'P1',
      DIVI_SHORT_CODE: 'TPG',
      GEOGRAPHIC_LOCATION: 'Example Creek',
      AUCTION_DATE: '2026-10-01Z',
      AUCTION_STATUS: 'D',
      AUCTION_FISCAL: 2027,
      AUCTION_QUARTER: 'Q3',
      BLAL_MERCH_HA_AREA: 5.25,
      BLOCK_VOLUME: 1230,
      ...values,
    },
  }
}

function response(...features: ReturnType<typeof feature>[]) {
  return { type: 'FeatureCollection', features, numberMatched: features.length, numberReturned: features.length }
}

describe('BCTS schedule', () => {
  it('keeps full block geometry and sums distinct blocks within the same licence', () => {
    const first = feature({})
    const sales = parseSchedule(response(first, feature({ BLOCK_ID: 'P2' }, -122), feature({ LICENCE_ID: 'A11234' })))
    expect(sales).toHaveLength(2)
    expect(sales[1]).toMatchObject({
      id: 'TA0012',
      date: '2026-10-01',
      period: 'FY 2027 · Q3',
      status: 'D',
      bounds: [-123, 54, -121.99, 54.01],
      volume: 2460,
      hectares: 10.5,
    })
    expect(sales[1].blocks[0].geometry).toBe(first.geometry)
    expect(saleDate(sales[1].date)).toMatch(/Oct\.? 1, 2026/)
  })

  it('keeps totals independent and distinguishes missing measurements from zero', () => {
    const [sale] = parseSchedule(
      response(feature({ BLOCK_VOLUME: null, BLAL_MERCH_HA_AREA: 0 }), feature({ BLOCK_ID: 'P2', BLOCK_VOLUME: 0 })),
    )
    expect(sale.volume).toBeNull()
    expect(sale.hectares).toBe(5.25)
    expect(quantity(sale.volume, 'm³')).toBe('Unreported')
    expect(quantity(sale.blocks[1].volume, 'm³')).toBe('0 m³')
    expect(parseSchedule(response(feature({ BLAL_MERCH_HA_AREA: -1, AUCTION_DATE: '2026-02-30Z' })))[0]).toMatchObject({
      hectares: null,
      date: '',
    })
  })

  it('filters whole licences by block, area, location and fiscal quarter', () => {
    const sales = parseSchedule(response(feature({}), feature({ BLOCK_ID: 'P2' })))
    expect(filterSales(sales, ' p2 ', 'TPG', 'FY 2027 · Q3')[0].blocks).toHaveLength(2)
    expect(filterSales(sales, 'Prince George', '', '')).toHaveLength(1)
    expect(filterSales(sales, 'creek', '', '')).toHaveLength(1)
    expect(filterSales(sales, '', 'TCC', '')).toHaveLength(0)
    expect(filterSales(sales, '', '', 'FY 2027 · Q2')).toHaveLength(0)
  })

  it('rejects truncated collections, duplicate blocks and conflicting auction records', () => {
    expect(() => parseSchedule({ ...response(feature({})), numberMatched: 2 })).toThrow(/Incomplete/)
    expect(() => parseSchedule(response(feature({}), feature({})))).toThrow(/Duplicate/)
    expect(() =>
      parseSchedule(response(feature({}), feature({ BLOCK_ID: 'P2', AUCTION_DATE: '2026-10-03Z' }))),
    ).toThrow(/Conflicting/)
    expect(parseSchedule(response())).toEqual([])
  })

  it('rejects unclosed or out-of-province polygons', () => {
    const open = feature({})
    open.geometry.coordinates[0][0].pop()
    expect(() => parseSchedule(response(open))).toThrow(/coordinates/)
    expect(() => parseSchedule(response(feature({}, 123)))).toThrow(/coordinates/)
  })
})

describe('timber sale lookups', () => {
  it('normalizes licence numbers and limits input to the two six-character formats', () => {
    expect(licenceId(' ta0012 ')).toBe('TA0012')
    expect(licenceId('a11234')).toBe('A11234')
    expect(licenceId('prince')).toBeNull()
    expect(licenceId(null)).toBeNull()
    expect(() => authorityUrl("TA0012' OR 1=1")).toThrow()
    expect(() => resultUrl('TA0012&other=true')).toThrow()
    expect(new URL(authorityUrl('TA0012')).searchParams.get('CQL_FILTER')).toBe("FOREST_FILE_ID='TA0012'")
    expect(new URL(resultUrl('TA0012')).searchParams.get('timbersale')).toBe('TA0012')
  })

  it('includes only timber sale authorities for the exact forest file', () => {
    const record = { FOREST_FILE_ID: 'TA0012', FILE_TYPE_CODE: 'B20', HARVEST_AUTH_SKEY: 31, ISSUE_DATE: '2026-10-15Z' }
    const results = parseAuthorities(
      response(feature(record), feature({ ...record, FILE_TYPE_CODE: 'OTHER', HARVEST_AUTH_SKEY: 32 })),
      'TA0012',
    )
    expect(results).toHaveLength(1)
    expect(results[0]).toMatchObject({ key: '31', issued: '2026-10-15', expires: '' })
    expect(parseAuthorities(response(), 'TA0012')).toEqual([])
    expect(() => parseAuthorities(response(feature(record)), 'A11234')).toThrow(/Mismatched/)
  })
})
