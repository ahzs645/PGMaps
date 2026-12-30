import { describe, expect, it } from 'vitest'
import { historyCsv, indexUrl, outline, readIndex } from './enso'

const monthly = {
  title: { text: 'Niño 3.4 (5°N-5°S, 120°W-170°W)' },
  subtitle: { text: 'Sea Surface Temperature Anomalies' },
  scaleX: { labels: ['Aug 2026', 'Sep 2026', 'Oct 2026', 'Nov 2026'] },
  series: [{ values: [0, null, -999, 3.2] }],
}

const response = (data: object, id = 'ninoSst') =>
  `var chartConfig${id}Ts = ${JSON.stringify(data, null, 2)};\nthrow Error('Scripts must never be executed');`

describe('NOAA Niño series', () => {
  it('requests the correct region keys and seasonal products', () => {
    expect(indexUrl('1+2', 'sst')).toContain('region=Nino_1p2&dataType=sst')
    expect(indexUrl('3.4', 'anom')).toContain('region=Nino_3.4&dataType=anom')
    expect(indexUrl('3.4', 'roni')).toContain('/roni/zingchart-config.js?chartId=roniTs')
  })

  it('reads leading JSON only and preserves missing observations separately from zero', () => {
    const history = readIndex(response(monthly), '3.4', 'anom')
    expect(history).toEqual([
      { label: 'Aug 2026', centerMonth: '2026-08', value: 0 },
      { label: 'Sep 2026', centerMonth: '2026-09', value: null },
      { label: 'Oct 2026', centerMonth: '2026-10', value: null },
      { label: 'Nov 2026', centerMonth: '2026-11', value: 3.2 },
    ])
    const csv = historyCsv(history, '3.4', 'anom')
    expect(csv).toContain('"2026-08","1","Aug 2026","0"')
    expect(csv).toContain('"2026-09","1","Sep 2026",""')
  })

  it('rejects mismatched regions, products, missing labels and invalid payloads', () => {
    expect(() => readIndex(response(monthly), '3', 'anom')).toThrow()
    expect(() => readIndex(response(monthly), '3.4', 'sst')).toThrow()
    expect(() => readIndex(response({ ...monthly, scaleX: { labels: [] } }), '3.4', 'anom')).toThrow()
    expect(() => readIndex('<html>Not found</html>', '3.4', 'anom')).toThrow()
  })

  it('interprets three-month ONI periods using the year of the middle month', () => {
    const source = response(
      {
        title: { text: 'Oceanic Niño Index (ONI)' },
        scaleX: { labels: ['NDJ 2025', 'DJF 2026', 'JFM 2026'] },
        series: [{ values: [-0.5, -0.4, -0.2] }],
      },
      'oni',
    )
    expect(readIndex(source, '3.4', 'oni').map(({ label }) => label)).toEqual([
      'Nov 2025–Jan 2026',
      'Dec 2025–Feb 2026',
      'Jan–Mar 2026',
    ])
    expect(historyCsv(readIndex(source, '3.4', 'oni'), '3.4', 'oni')).toContain(
      '"2026-01","3","Dec 2025–Feb 2026","-0.4"',
    )
    expect(() => readIndex(source, '3.4', 'roni')).toThrow()
    expect(() => readIndex(source, '4', 'oni')).toThrow()
  })
})

describe('NOAA region geometry', () => {
  it('outlines the Niño 3.4 band and splits Niño 4 without a seam at the dateline', () => {
    expect(outline('3.4').coordinates).toEqual([
      [
        [-170, -5],
        [-120, -5],
        [-120, 5],
        [-170, 5],
        [-170, -5],
      ],
    ])
    expect(outline('4').coordinates).toEqual([
      [
        [180, -5],
        [160, -5],
        [160, 5],
        [180, 5],
      ],
      [
        [-180, -5],
        [-150, -5],
        [-150, 5],
        [-180, 5],
      ],
    ])
  })
})
