import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { SCORE_BUILDER_EXAMPLES, SCORE_METRICS, SCORE_PRESETS } from '../constants'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import { buildEquationModel, equationTerms } from '../lib/equationModel'
import type { ScoredBoundaryRegion } from '../types'
import { WeightBar } from './WeightBar'

// The tip measures the window; what it says is the block's own description, checked here.
vi.mock('@/components/ui/info-tip', () => ({ HoverTip: ({ children }: { children: React.ReactNode }) => children }))

const base = createInitialScoreBuilderState(new URLSearchParams()).methodSettings
function modelOf(key: string) {
  const preset = [...SCORE_PRESETS, ...SCORE_BUILDER_EXAMPLES].find((entry) => entry.key === key)!
  return buildEquationModel({
    metrics: SCORE_METRICS,
    weights: preset.weights,
    settings: { ...base, ...preset.methodSettings },
  })
}

function show(element: React.ReactElement) {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  return tree
}
const blocks = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => typeof node.type === 'string' && 'data-score-builder-equation-term' in node.props)
const block = (tree: ReactTestRenderer, key: string) =>
  blocks(tree).find((node) => node.props['data-score-builder-equation-term'] === key)!
const text = (node: ReactTestInstance): string =>
  node.children.map((child) => (typeof child === 'string' ? child : text(child))).join('')

/** An area reading `value` on every metric. */
const area = (value: number, extra: Partial<ScoredBoundaryRegion> = {}) =>
  ({
    region: { id: 'a', name: 'Hart' },
    score: 50,
    contributions: {},
    normalizedMetrics: Object.fromEntries(SCORE_METRICS.map((metric) => [metric.key, value])),
    ...extra,
  }) as unknown as ScoredBoundaryRegion

describe('WeightBar', () => {
  // One recipe for each method, so every layout is drawn.
  it('draws a block for every counted metric, whatever the method', () => {
    const seen = new Set<string>()
    for (const preset of SCORE_PRESETS) {
      const model = modelOf(preset.key)
      seen.add(model.layout)
      const tree = show(<WeightBar model={model} />)
      expect(blocks(tree).length, preset.key).toBe(equationTerms(model).length)
      act(() => tree.unmount())
    }
    expect([...seen].sort()).toEqual(['checklist', 'higherOf', 'pair', 'product', 'ranked', 'sum'])
  })

  it('picks a metric, and says its part of the score to a screen reader', () => {
    const onSelect = vi.fn()
    const model = modelOf('climateHeatPg')
    const [first] = equationTerms(model)
    const tree = show(<WeightBar model={model} onSelect={onSelect} selectedKey={first.metric.key} />)
    const button = block(tree, first.metric.key)
    expect(button.type).toBe('button')
    expect(button.props['aria-pressed']).toBe(true)
    expect(button.props['aria-label']).toMatch(/% of the score/)
    act(() => button.props.onClick())
    expect(onSelect).toHaveBeenCalledWith(first.metric.key)
  })

  it('is a picture without an action', () => {
    const tree = show(<WeightBar model={modelOf('climateHeatPg')} />)
    expect(tree.root.findAllByType('button')).toHaveLength(0)
  })

  it('opens one group, and shuts the others to a strip that still opens', () => {
    const onOpenGroup = vi.fn()
    const model = modelOf('climateHeatPg')
    const groups = model.rows.flatMap((row) => row.groups)
    const tree = show(<WeightBar model={model} openGroup={groups[0].key} onOpenGroup={onOpenGroup} />)
    expect(blocks(tree)).toHaveLength(groups[0].terms.length)
    act(() => tree.root.findByProps({ 'aria-label': `Open ${groups[1].label}` }).props.onClick())
    expect(onOpenGroup).toHaveBeenCalledWith(groups[1].key)
    act(() => tree.root.findByProps({ 'aria-expanded': true }).props.onClick())
    expect(onOpenGroup).toHaveBeenLastCalledWith(null)
  })

  it('fills a block by the reading that raises the score, so a low reading fills a lower-is-better metric', () => {
    const both = SCORE_PRESETS.find((preset) => {
      const raises = equationTerms(modelOf(preset.key)).map((term) => term.effect.raises)
      return modelOf(preset.key).layout === 'sum' && raises.includes(1) && raises.includes(-1)
    })!
    const model = modelOf(both.key)
    const lower = equationTerms(model).find((term) => term.effect.raises === -1)!
    const higher = equationTerms(model).find((term) => term.effect.raises === 1)!
    const tree = show(<WeightBar model={model} region={area(0.2)} />)
    const fill = (key: string) =>
      block(tree, key).findAll((node) => node.type === 'span' && node.props.style?.height)[0].props.style.height
    expect(fill(higher.metric.key)).toBe('20%')
    expect(fill(lower.metric.key)).toBe('80%')
  })

  it('leaves an indicator without data unfilled and says so', () => {
    const model = modelOf(SCORE_PRESETS.find((p) => p.methodSettings?.aggregation === 'bcEnviroScreenProduct')!.key)
    const { key } = equationTerms(model)[0].metric
    const tree = show(
      <WeightBar model={model} region={area(0.4, { bcEnviroScreen: { missingIndicators: [key] } } as never)} />,
    )
    expect(text(block(tree, key))).toContain('no data for this area')
  })

  it('marks the metrics that add nothing here', () => {
    const model = modelOf('climateHeatPg')
    const { key } = equationTerms(model)[0].metric
    const tree = show(
      <WeightBar model={model} unavailable={new Map([[key, { message: 'Census is off.' } as never]])} />,
    )
    expect(block(tree, key).props['data-score-builder-term-inactive']).toBe('true')
    expect(text(block(tree, key))).toContain('Census is off.')
  })
})
