import { describe, expect, it } from 'vitest'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse } from '../analysis'
import { readOptions, type PublicationSource } from '../model'
import { seasonal } from './seasonal'

type Row = [string | number | null, number | null, number | null]
function readings(rows: Row[]) {
  const features = rows.map(
    ([period, day, night], i): GeoJSON.Feature => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.75, 53.9 + i * 0.0001] },
      properties: { period, day, night },
    }),
  )
  const source: PublicationSource = {
    id: 'stations',
    name: 'Simulated <observations>',
    credit: 'Example & test',
    geometry: 'point',
    features,
    attributes: inferAttributes(features),
    style: simpleStyle('#333'),
  }
  return analyse(
    source,
    readOptions({ design: 'seasonal', field: 'day', secondField: 'night', groupField: 'period', units: '°C' }, source),
  )
}

describe('seasonal profiles and pooled histograms', () => {
  it('uses the observed percentiles within each period and counts all individual readings', () => {
    const a = readings([
      ...[0, 10, 20, 30, 40].map((v): Row => ['2026-W2', v, v / 2]),
      ...[4, 6, 8, 10, 12].map((v): Row => ['2026-W10', 40, v]),
    ])
    const before = structuredClone(a)
    const result = seasonal(a)
    expect(a).toEqual(before)
    expect(result.statistics).toMatchObject({
      periods: 2,
      groupField: 'period',
      ungrouped: 0,
      series: [
        { field: 'day', n: 10, omitted: 0, histogram: [{ count: 1 }, { count: 1 }, { count: 2 }, { count: 6 }] },
        { field: 'night', n: 10, omitted: 0 },
      ],
    })
    // First period percentiles are 4, 10, 20, 30, 36. The scale spans −2.4 to 42.4.
    const profile = (fill: string) => result.svg.match(new RegExp(`<path d="([^"]+)"[^>]*fill="${fill}"`))?.[1]
    expect(profile('#ffd0a6')).toMatch(/^M67,38\.286.+L67,109\.714Z$/)
    expect(profile('#ffa453')).toMatch(/^M67,51\.679.+L67,96\.321Z$/)
    expect(result.svg).toContain('M67,74L287,29.357')
    expect(result.svg.indexOf('>2026-W2<')).toBeLessThan(result.svg.indexOf('>2026-W10<'))
    expect(result.note).toContain('equally spaced')
    expect(result.svg).toContain('Day (°C)')
    expect(result.svg).toContain('Example &amp; test')
    expect(result.svg).toContain('Simulated &lt;observations&gt;')
    expect(result.svg).toContain('10.1038/s41467-026-75731-0')
    expect(result.svg).not.toMatch(/NaN|Infinity|heatwave/i)
  })

  it('leaves gaps and preserves isolated observations while excluding missing values independently', () => {
    const result = seasonal(
      readings([
        ['W3', 2, null],
        ['W1', 1, 10],
        ['W2', null, 12],
        ['W2', null, 14],
        ['W3', 3, 16],
        [null, 101, 102],
        [' ', 99, 100],
      ]),
    )
    expect(result.statistics).toMatchObject({
      periods: 3,
      ungrouped: 2,
      series: [
        { n: 3, omitted: 4, missingPeriods: 1, singletonPeriods: 1 },
        { n: 4, omitted: 3, missingPeriods: 0, singletonPeriods: 2 },
      ],
    })
    expect(result.svg.match(/<circle /g)).toHaveLength(2)
    expect(result.note).toContain('2 rows lacked a usable period')
    expect(result.note).toContain('1 empty period')
  })

  it('orders signed numeric periods, centres constant values and escapes labels', () => {
    const a = readings([
      ['10', 2, 7],
      ['2', 5, 7],
      ['-2', 3, 7],
      ['-10', 4, 7],
    ])
    const { svg, statistics } = seasonal(a)
    expect(svg).toMatch(/>-10<.+>-2<.+>2<.+>10</s)
    expect(statistics).toMatchObject({
      series: [{ n: 4 }, { histogram: [{ count: 0 }, { count: 0 }, { count: 4 }, { count: 0 }, { count: 0 }] }],
    })
    expect(
      seasonal(
        readings([
          ['<A>', 2, 4],
          ['B & C', 3, 5],
        ]),
      ).svg,
    ).toContain('&lt;A&gt;')
  })

  it('retains separate ISO timestamps even within one day and keeps small numbers distinct', () => {
    const figure = seasonal(
      readings([
        ['2026-01-02T00:30:00.000Z', 2e-7, 4e-9],
        ['2026-01-01T14:30:00.000Z', 3e-7, 6e-9],
        ['2026-01-01T03:15:00.000Z', 4e-7, 8e-9],
      ]),
    )
    expect(figure.svg).toMatch(
      />2026-01-01<.+>03:15:00\.000Z<.+>2026-01-01<.+>14:30:00\.000Z<.+>2026-01-02<.+>00:30:00\.000Z</s,
    )
    expect(figure.svg).toContain('2e−7')
    expect(figure.svg).not.toMatch(/NaN|Infinity/)
  })

  it('rejects unsuitable periods or sparse measures with a specific remedy', () => {
    expect(() =>
      seasonal(
        readings([
          ['W1', 1, 2],
          ['W1', 3, 5],
        ]),
      ),
    ).toThrow(/distinct periods/)
    expect(() =>
      seasonal(
        readings([
          ['W1', 1, 2],
          ['W2', 3, null],
        ]),
      ),
    ).toThrow(/Night needs numeric/)
    expect(() =>
      seasonal(
        readings([
          ['A'.repeat(60), 1, 2],
          ['W2', 3, 5],
        ]),
      ),
    ).toThrow(/shorter period labels/)
  })
})
