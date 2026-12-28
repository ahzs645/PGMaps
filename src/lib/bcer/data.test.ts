import { describe, expect, it } from 'vitest'
import {
  EMPTY_FILTERS,
  activeFilterCount,
  convertGas,
  declineMetrics,
  explorerSeries,
  explorerWells,
  filterWells,
  formatCell,
  fracTypeRows,
  fracsReported,
  gasFlags,
  latestFiscalYear,
  monthInputToCode,
  payZoneSummary,
  peerSet,
  percentile,
  similarWells,
  sortWells,
  textMatcher,
} from './data'
import type { BcerFiscalYearPoint, BcerGasAnalysis, BcerProductionPoint, BcerRecord, BcerWell } from './types'

function well(overrides: Partial<BcerWell>): BcerWell {
  return {
    waNum: 1,
    wellName: 'TEST WELL',
    operator: 'Acme Energy',
    operatorId: 10,
    operatorAbbr: 'ACME',
    uwiList: [],
    areaCode: 1,
    areaDesc: 'HERITAGE',
    formCode: 5000,
    formDesc: 'MONTNEY',
    spudMon: null,
    rigRelMon: null,
    firstProdMon: null,
    orientation: 'HZ',
    surfLat: 56,
    surfLon: -121,
    gasProd3Yr: 0,
    gasProd5Yr: 0,
    ...overrides,
  }
}

function month(index: number, km3: number | null): BcerProductionPoint {
  return {
    periodLabel: `M${index}`,
    periodIndex: index,
    gasVolumeKm3: km3,
    gasVolumeMcf: null,
    gasVolumeKmcf: null,
    avgDailyKm3: null,
    avgDailyMcf: null,
    avgDailyKmcf: null,
  }
}

describe('gas units', () => {
  it('converts 000 m³ to MCF and 000 MCF as the export does', () => {
    expect(convertGas(630.4, 'mcf')).toBeCloseTo(22262.387, 2)
    expect(convertGas(630.4, 'kmcf')).toBeCloseTo(22.262, 3)
    expect(convertGas(630.4, 'km3')).toBe(630.4)
    expect(convertGas(null, 'mcf')).toBeNull()
  })
})

describe('search', () => {
  const wells = [
    well({ waNum: 1, wellName: 'NIG CREEK A', gasProd3Yr: 10, gasProd5Yr: 20, spudMon: 201005 }),
    well({ waNum: 2, wellName: 'NIGCREEK B', orientation: null, gasProd3Yr: 30, gasProd5Yr: 0, uwiList: ['100ABC'] }),
    well({ waNum: 3, wellName: 'OTHER', operator: 'Beta Oil', operatorAbbr: 'BETA', areaDesc: 'RING', gasProd3Yr: 20 }),
  ]

  it('matches workbook wildcards and plain contains', () => {
    expect(textMatcher('nig%creek')('NIGCREEK B')).toBe(true)
    expect(textMatcher('nig*creek')('NIG CREEK A')).toBe(true)
    expect(textMatcher('creek')('OTHER')).toBe(false)
  })

  it('filters on text, WA number, operator, area, orientation, production, UWI and months', () => {
    const run = (overrides: Partial<typeof EMPTY_FILTERS>) =>
      filterWells(wells, { ...EMPTY_FILTERS, ...overrides }).map((item) => item.waNum)
    expect(run({ text: 'nig%creek' })).toEqual([1, 2])
    expect(run({ text: '3' })).toEqual([3])
    expect(run({ operator: 'beta' })).toEqual([3])
    expect(run({ area: 'RING' })).toEqual([3])
    expect(run({ orientation: 'vertical' })).toEqual([2])
    expect(run({ producingOnly: true })).toEqual([1])
    expect(run({ uwi: 'abc' })).toEqual([2])
    expect(run({ spudFrom: '2010-01', spudTo: '2010-12' })).toEqual([1])
    expect(run({ waFrom: '2', waTo: '2' })).toEqual([2])
  })

  it('counts active filters but not the sort', () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, sort: 'lowestWa' })).toBe(0)
    expect(activeFilterCount({ ...EMPTY_FILTERS, text: 'x', producingOnly: true })).toBe(2)
  })

  it('sorts by 3-yr gas with the WA number breaking ties', () => {
    expect(sortWells(wells, 'high3YrProd').map((item) => item.waNum)).toEqual([2, 3, 1])
    expect(sortWells(wells, 'lowestWa').map((item) => item.waNum)).toEqual([1, 2, 3])
  })

  it('reads month inputs as YYYYMM', () => {
    expect(monthInputToCode('2021-03')).toBe(202103)
    expect(monthInputToCode('')).toBeUndefined()
  })
})

describe('well records', () => {
  it('sums frac counts and averages tonnes per type', () => {
    const summary = [{ num_co2_fracs: 2, co2_tonnes: 50, num_slw_fracs: 3, slw_tonnes: 30 }]
    expect(fracsReported(summary)).toBe(5)
    expect(fracsReported([])).toBeNull()
    expect(fracTypeRows(summary)).toEqual([
      { frac_type: 'CO2', count: 2, average_tonnes: 25 },
      { frac_type: 'SLW', count: 3, average_tonnes: 10 },
    ])
  })

  it('takes the deepest pay zone and ranges over every zone', () => {
    const zones: BcerRecord[] = [
      { meas_top_pay_depth: 900, pay_type: 'O', porosity: 10, saturation: 40 },
      { meas_top_pay_depth: 1000, pay_type: 'G', porosity: 12, saturation: 57.6, lithology: 'SS' },
    ]
    expect(payZoneSummary(zones)).toEqual({
      topDepth: 1000,
      payType: 'G',
      porosity: [12, 10],
      saturation: [57.6, 40],
      lithology: 'SS',
    })
  })

  it('formats dates by column name and leaves identifiers ungrouped', () => {
    expect(formatCell('casing_date', 19520229)).toBe('1952-02-29')
    expect(formatCell('spud_mon', 195201)).toBe('1952-01')
    expect(formatCell('casing_shoe_depth', 1272.5)).toBe('1,272.5')
    expect(formatCell('plug_num', 12345)).toBe('12345')
    expect(formatCell('remarks', null)).toBe('—')
  })

  it('takes the last fiscal year with real volumes, skipping padded zeros', () => {
    const year = (fiscalYear: string, gasKm3: number | null, avgDailyKm3: number | null) =>
      ({ fiscalYear, gasKm3, oilM3: null, condensateM3: null, avgDailyKm3 }) as BcerFiscalYearPoint
    const rows = [year('FYE2026', 10, 1), year('FYE2027', 5, 0.5), year('FYE2028', null, 0)]
    expect(latestFiscalYear(rows)?.fiscalYear).toBe('FYE2027')
    expect(latestFiscalYear([year('FYE2028', 0, null)])).toBeNull()
  })

  it('flags gas samples with the viewer thresholds', () => {
    const sample = { h2sFractn: 0.0002, co2Fractn: 0.03, c1Fractn: 0.9, c6ToC10Fractn: 0.001 } as BcerGasAnalysis
    expect(gasFlags(sample)).toEqual(['H₂S present', 'High CO₂', 'Dry gas profile'])
  })
})

describe('decline and peers', () => {
  it('finds the peak, month-12 retention and cumulative volumes', () => {
    const series = Array.from({ length: 24 }, (_, index) => month(index + 1, index === 2 ? 200 : 100))
    const metrics = declineMetrics(series)
    expect(metrics.peak).toEqual({ month: 3, value: 200 })
    expect(metrics.retention12).toBe(50)
    expect(metrics.decline12).toBe(50)
    expect(metrics.cum6).toBe(700)
    expect(metrics.cum36).toBe(2500)
  })

  it('ranks against peers at or below the value', () => {
    expect(percentile(5, [1, 5, 10, null])).toBeCloseTo(66.67, 1)
    expect(percentile(null, [1])).toBeNull()
  })

  it('falls back to formation peers when the area and formation have fewer than eight', () => {
    const target = well({ waNum: 1 })
    const wells = [target, well({ waNum: 2 }), well({ waNum: 3, areaDesc: 'RING' })]
    expect(peerSet(target, wells).rows.map((item) => item.waNum)).toEqual([2, 3])
  })

  it('scores similar wells by area, formation, orientation and operator', () => {
    const target = well({ waNum: 1 })
    const close = well({ waNum: 2 })
    const far = well({ waNum: 3, areaDesc: 'RING', formDesc: 'HALFWAY', operatorId: 99, orientation: null })
    expect(similarWells(target, [target, far, close]).map((item) => item.well.waNum)).toEqual([2])
  })
})

describe('production explorer', () => {
  it('sums fiscal-year gas over the chosen wells', () => {
    const data = {
      fiscalYears: [2012, 2013],
      wells: [
        { operatorId: 1, operator: 'A', areaDesc: 'X', formDesc: 'M', orientation: 'HZ', production: [1, 2] },
        { operatorId: 2, operator: 'B', areaDesc: 'Y', formDesc: 'M', orientation: null, production: [10, null] },
      ],
    }
    const chosen = explorerWells(data, { area: '', formation: 'M', operator: '', orientation: 'horizontal' })
    expect(explorerSeries(data, chosen)).toEqual([
      { label: '2011/12', value: 1 },
      { label: '2012/13', value: 2 },
    ])
    expect(explorerSeries(data, data.wells)[0].value).toBe(11)
  })
})
