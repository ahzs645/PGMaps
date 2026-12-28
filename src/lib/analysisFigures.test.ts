import { describe, expect, it } from 'vitest'
import { analysisArtwork, figureFile } from './reportFigure'
import { axisLabels, histogramFigure, linePanel, panelsFigure } from './analysisFigures'
import { histogram } from './histogram'

describe('portable environmental figures', () => {
  it('keeps the range meaning and the reason for each missing observation in the data', async () => {
    const points = [
      { x: 0, y: 0, range: [-2, 3] as const },
      { x: 1, y: null, note: 'Cloud' },
      { x: 2, y: 5, range: [4, 6] as const },
    ]
    const chart = panelsFigure('Water', 'Date', [
      linePanel('Daily mean', '°C', [{ label: 'River', points }], 'Observed min–max'),
    ])
    const { svg } = analysisArtwork(chart)
    expect(svg).not.toContain('<polyline')
    expect(svg).toContain('Observed min–max')
    expect(JSON.parse(await (await figureFile(chart, 'json')).text()).source.panels[0].series[0].points).toEqual(points)
    expect(await (await figureFile(chart, 'csv')).text()).toContain('1,,,,Observed min–max,Cloud')
  })
  it('preserves actual bin edges, ramp colours, marker, masks and out-of-range counts', async () => {
    const h = histogram([1, 2, 3, 4, 5, NaN], { domain: [2, 4], bins: 2 })
    const chart = histogramFigure(h, 'Scores', 'regions', [{ value: h.mean, label: 'Mean' }], () => 'rgb(64 128 200)')
    expect(chart.bins.map((b) => b.count)).toEqual([1, 2])
    const { svg } = analysisArtwork(chart)
    expect(svg).toContain('#4080c8')
    expect(svg).toContain('1 below · 1 above · 1 missing')
    expect(svg).toContain('Mean · 3')
    expect(await (await figureFile(chart, 'csv')).text()).toContain('missing,,,1')
  })
  it('includes Month 60 in the exported labels and keeps the spacing even', () => {
    const ticks = axisLabels(
      Array.from({ length: 60 }, (_, i) => i + 1),
      (n) => `Month ${n}`,
    )
    expect(ticks.map((t) => t.value)).toEqual([1, 13, 25, 36, 48, 60])
    expect(ticks.at(-1)?.label).toBe('Month 60')
    expect(axisLabels([], String)).toEqual([])
    expect(axisLabels([0], String)).toEqual([{ value: 0, label: '0' }])
  })
  it('makes one ordered set of shared labels even with repeated times', () => {
    const labels = axisLabels([7, 1, 2, 4, 1, 3, 6, 5], String, 4)
    expect(labels.map((t) => t.value)).toEqual([1, 3, 5, 7])
  })
})
