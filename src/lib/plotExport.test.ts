import { describe, expect, it } from 'vitest'
import { readFigure, renderChartSvg } from '../../vendor/graph-kit/src/report'
import { openFigure } from '../../vendor/graph-kit/src/editor'
import { printPages } from '../../vendor/graph-kit/src/print'
import { bars, categories, lines, profilePlotFigure, scatter, stackedTimeline } from './plotExport'
import { forecastFigure, profileFigure, seriesFigure } from './mapApps/seriesFigure'
import type { PointForecast } from './weather/pointForecast'

function reopen(source: unknown) {
  const spec = openFigure(JSON.stringify({ renderer: 'graph-kit', source }))
  expect(renderChartSvg(spec)).toContain('<svg')
  expect(printPages(spec).length).toBeGreaterThan(0)
  return spec
}

describe('shared chart exports', () => {
  it('preserves missing readings, selection, categories and true zeros on mobile', () => {
    const multi = reopen(
      seriesFigure(
        'River',
        'm',
        ['Mon', 'Tue', 'Wed'],
        ['Measured', 'Estimated'],
        [
          [0, null, 5],
          [1, 2, 3],
        ],
        false,
        1,
      ),
    )
    if (multi.kind !== 'panels') throw Error('Expected panels')
    expect(multi.marker).toBe(1)
    expect(multi.panels[0].series[0].points.map((p) => p.y)).toEqual([0, null, 5])
    const bar = reopen(seriesFigure('Stand', 'ha', ['A', 'B', 'C'], ['Area'], [[0, null, 5]], true, 0))
    if (bar.kind !== 'xy') throw Error('Expected bars')
    expect(bar.series[0].points).toEqual([
      [0, 0],
      [2, 5],
    ])
  })
  it('reopens a 130-day schedule with its true coordinates, gaps and stacks', () => {
    const days = Array.from({ length: 130 }, (_, i) => i + 1)
    const chart = reopen(
      stackedTimeline(
        'Schedule',
        'Day',
        'Machines',
        days,
        [
          { name: 'Loader', values: days.map((d) => (d === 2 ? null : 1)) },
          { name: 'Processor', values: days.map((d) => d % 2) },
        ],
        [0, 59, 119, 129],
      ),
    )
    if (chart.kind !== 'xy') throw Error('Expected bars')
    expect(chart.options.stacked).toBe(true)
    expect(chart.options.xTicks?.map((t) => t.value)).toEqual([1, 60, 120, 130])
    expect(chart.series[0].points[1]).toEqual([3, 1])
    expect(chart.series[1].points).toHaveLength(130)
    expect(chart.series[1].points.at(-1)).toEqual([130, 0])
  })
  it('keeps the actual span and separates forecast units', () => {
    const speed = reopen(profileFigure([0, 3, 4], 12500, 'speed'))
    if (speed.kind !== 'panels') throw Error('Expected panels')
    expect(speed.panels[0].series[0].points[2].x).toBe(12.5)
    expect(speed.panels[0].unit).toBe('m/s')
    const sample = {
      model: 'hrdps',
      hours: [0, 1].map((i) => ({
        at: i * 3600000,
        time: '2026-12-20T0' + i + ':00',
        temperature: 4,
        feelsLike: 2,
        wind: 0,
        gusts: null,
        precipitation: null,
        snowfall: null,
        freezingLevel: null,
      })),
    }
    const weather = reopen(forecastFigure(sample as PointForecast))
    expect(printPages(weather)).toHaveLength(2)
  })
  it('retains all values and notes in dense or repeated categories', () => {
    const values = Array.from({ length: 81 }, (_, i) => i)
    const f = reopen(
      categories(
        'Ranks',
        'Count',
        values.map((i) => 'Row ' + i),
        [{ name: 'Count', values }],
      ),
    )
    if (f.kind !== 'panels') throw Error('Expected panels')
    expect(f.panels[0].series[0].points.at(-1)).toMatchObject({ y: 80, note: 'Row 80' })
    reopen(categories('Repeats', 'm', ['A', 'A'], [{ name: 'Height', values: [1, 0] }]))
  })
  it('sorts observations without mutating them and preserves gaps', () => {
    const points = [
      [2, 0],
      [1, null],
      [3, 1],
    ] as const
    const f = lines('Height', 'Station', 'm', [{ name: 'Ground', points }])
    expect(readFigure(f)).toMatchObject({ kind: 'panels' })
    expect(f.panels[0].series[0].points.map((p) => p.y)).toEqual([null, 0, 1])
    expect(points[0]).toEqual([2, 0])
    reopen(
      scatter('Observations', 'A', 'B', [
        {
          name: 'All',
          points: [
            { x: 0, y: 3 },
            { x: 2, y: 1 },
          ],
        },
      ]),
    )
  })
})

it('keeps the direction and bar colours of the chart on screen', () => {
  const names = ['Other areas', 'Heritage', 'Helmet']
  const side = categories(
    'Wells',
    'wells',
    names,
    [{ name: 'Wells', color: '#111111', colors: ['#222222', '#333333', undefined], values: [3, null, 1] }],
    true,
  )
  expect(side).toMatchObject({
    kind: 'xy',
    options: { horizontal: true },
    series: [{ colors: ['#222222', '#111111'] }],
  })
  const years = Array.from({ length: 30 }, (_, i) => 1990 + i)
  expect(bars('Records', 'Count', years, [{ name: 'A', values: years }]).options.horizontal).toBe(false)
  expect(bars('Kept', 'stems', ['a'], [{ name: 'A', color: 'rgb(16 185 9)', values: [1] }]).series[0].color).toBe(
    '#10b909',
  )
})

it('draws a profile report with the grade bars, ends and gaps of the live one', () => {
  const figure = profilePlotFigure(
    'Elevation',
    'Height',
    [
      { x: 0, y: 10 },
      { x: 5, y: 12 },
      { x: 5, y: 20 },
      { x: 9, y: 21 },
    ],
    {
      grades: true,
      ends: true,
    },
  )
  const [series] = figure.panels[0].series
  expect(series).toMatchObject({ area: true, grades: true, ends: true })
  expect(series.points.map((p) => p.y)).toEqual([10, 12, null, 20, 21])
})
