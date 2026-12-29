import { describe, expect, it } from 'vitest'
import { monitorFigure } from './monitorFigure'
import { figureArtwork } from '@/lib/reportFigure'
const observation = { date: '2026-12-01T00:00:00Z', pm25: 0 }
describe('monitor report figures', () => {
  it('excludes demonstration curves, incomplete pairs and invalid timestamps', () => {
    for (const mode of ['ts', 'xy', 'xy_cor'] as const) {
      expect(
        monitorFigure(mode, 'fallback', 'A', [{ ...observation, a: 1, b: 2, raw: 1, corrected: 1, fem: 1 }], 'en'),
      ).toBeUndefined()
    }
    expect(monitorFigure('xy', 'endpoint', 'A', [observation], 'en')).toBeUndefined()
    expect(monitorFigure('xy_cor', 'endpoint', 'A', [{ ...observation, raw: 3, fem: 3 }], 'en')).toBeUndefined()
    expect(monitorFigure('ts', 'endpoint', 'A', [{ ...observation, date: 'bad' }], 'en')).toBeUndefined()
  })
  it('sorts timestamps in UTC, shows measured zero and leaves a missing hour open', () => {
    const series = monitorFigure('ts', 'endpoint', 'A', [{ date: '2026-12-01T02:00:00Z', pm25: 2 }, observation], 'en')!
    expect(series.series[0].points[0][1]).toBe(0)
    expect(series.options.xTicks?.[0].label).toBe('2026-12-01 00:00')
    expect(figureArtwork(series).svg.match(/<circle /g)).toHaveLength(2)
  })
  it('keeps the last hour of uneven-length monitor selections', () => {
    const hours = Array.from({ length: 20 }, (_, i) => ({
      date: new Date(Date.parse(observation.date) + 3600000 * i).toISOString(),
      pm25: i,
    }))
    const plot = monitorFigure('ts', 'endpoint', 'A', hours, 'en')!
    expect(plot.options.xTicks?.at(-1)?.label).toBe('2026-12-01 19:00')
  })
  it('matches sensor axes, separates flagged pairs, and preserves reference data', () => {
    const points = [
      { ...observation, a: 1, b: 2 },
      { ...observation, a: 1, b: 30, raw: 4, corrected: 2, fem: 3 },
    ]
    const ab = monitorFigure('xy', 'endpoint', 'A', points, 'en')!
    expect(ab.series.map((s) => s.points)).toEqual([[[2, 1]], [[30, 1]]])
    const fem = monitorFigure('xy_cor', 'endpoint', 'A', points, 'fr')!
    expect(fem.series.map((s) => s.points)).toEqual([[[4, 3]], [[2, 3]]])
    expect(fem.options.title).toContain('proximité')
  })
})
