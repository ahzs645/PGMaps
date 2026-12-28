import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { readAnalysis } from '@/lib/reportFigure'
import { SCORE_METRICS } from '../constants'
import type { ScoredBoundaryRegion, ScoreMetricWeightMap } from '../types'
import { RadarChart } from './RadarChart'

vi.mock('@/components/FigureDialog', () => ({ FigureDialog: () => null }))

const metrics = SCORE_METRICS.slice(0, 5)
const weights = (off = 0) =>
  Object.fromEntries(metrics.map((m, i) => [m.key, i < off ? 0 : 2])) as unknown as ScoreMetricWeightMap
const region = (name: string, rank: number, missing?: number) =>
  ({
    region: { id: name, name },
    rank,
    score: 90 - rank,
    normalizedMetrics: Object.fromEntries(metrics.map((m, i) => [m.key, i === missing ? null : 0.5])),
  }) as unknown as ScoredBoundaryRegion

function show(off = 0, missing?: number) {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(
      <RadarChart
        regions={[region('Hart', 1), region('Downtown', 2, missing)]}
        weights={weights(off)}
        metrics={metrics}
      />,
    )
  })
  return tree
}

describe('RadarChart', () => {
  it('gives only weighted metrics an axis, and asks for three', () => {
    const slider = show(1).root.findByProps({ role: 'slider' })
    expect(slider.props['aria-valuemax']).toBe(4)
    expect(JSON.stringify(show(3).toJSON())).toContain('Need at least 3 active metrics')
  })

  it('reads one metric for every region with the arrow keys, and the scores without one', () => {
    const tree = show()
    const slider = () => tree.root.findByProps({ role: 'slider' })
    const press = (key: string) => act(() => slider().props.onKeyDown({ key, preventDefault: () => {} }))
    expect(slider().props['aria-valuetext']).toBe('Hart: score 89.0, Downtown: score 88.0')
    press('ArrowRight')
    expect(slider().props['aria-valuetext']).toBe(`${metrics[0].label}: Hart 0.50, Downtown 0.50`)
    expect(tree.root.findByProps({ 'data-testid': 'radar-reading' }).children).toEqual([metrics[0].label])
    press('Escape')
    expect(tree.root.findByProps({ 'data-testid': 'radar-reading' }).children).toEqual(['Overall score'])
  })

  it('leaves a gap for a missing value, on the page and in the figure', () => {
    const tree = show(0, 2)
    const shapes = tree.root.findAll((n) => n.type === 'g' && !!n.props['data-series'])
    const fill = shapes.map((g) => g.findAllByType('path')[0].props.fill)
    expect(fill).toEqual(['#06b6d4', 'none'])
    const figure = readAnalysis(tree.root.findByType(FigureMenu).props.build())
    expect(figure.kind === 'radar' && figure.series[1].values[2]).toBeNull()
  })
})
