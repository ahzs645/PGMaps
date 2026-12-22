import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type { ReactElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { readAnalysis } from '@/lib/reportFigure'
import { ChannelSection } from './ChannelSection'
import { CulvertProfile } from './CulvertProfile'
import type { BankfullReading } from './culverts/naturalChannel'
import type { Culvert, CulvertAnalysis, RoadStation } from './types'
import { VerticalAlternativesChart } from './VerticalAlternativesChart'

vi.mock('@/components/FigureDialog', () => ({ FigureDialog: () => null }))

function show(element: ReactElement) {
  let tree!: ReactTestRenderer
  act(() => {
    tree = create(element)
  })
  const chart = () => tree.root.findByProps({ role: 'slider' })
  const press = (key: string) => act(() => chart().props.onKeyDown({ key, preventDefault: () => {} }))
  const reads = () => chart().props['aria-valuetext'] as string
  const figure = () => {
    const read = readAnalysis(tree.root.findByType(FigureMenu).props.build())
    if (read.kind !== 'panels') throw new Error('expected panels')
    return read.panels[0]
  }
  const lines = (layer: string) =>
    tree.root
      .findAllByProps({ 'data-layer': layer })
      .flatMap((g) => g.findAllByType('path'))
      .map((path) => path.props.d as string)
  return { tree, chart, press, reads, figure, lines }
}

describe('the culvert profile', () => {
  const profile = (missing: number[] = [], inverts = true) =>
    Array.from({ length: 11 }, (_, i) => ({
      distanceM: i,
      coordinate: [0, 0],
      groundElevation: missing.includes(i) ? null : 100.5,
      formationElevation: i >= 3 && i <= 7 ? 102 : null,
      invertElevation: inverts ? 100 - 0.02 * i : null,
      crownElevation: inverts ? 100.6 - 0.02 * i : null,
    }))
  const culvert = (changes = {}) =>
    ({
      id: 'c',
      name: 'CV-1',
      chainage: 200,
      bearing: 90,
      profile: profile(),
      coverM: 1.38,
      gradePercent: -2,
      ...changes,
    }) as unknown as CulvertAnalysis
  const design = { id: 'c', chainage: 200, diameterM: 0.6, skewDegrees: 0 } as unknown as Culvert
  const stations = [
    {
      chainage: 200,
      bearing: 0,
      section: [-6, -2, 2, 6].map((offset) => ({ offset, ground: 100.4, design: Math.abs(offset) > 2 ? 100 : 102 })),
    },
  ] as unknown as RoadStation[]

  it('marks the least cover, the minimum cover and both ends', () => {
    const { tree, lines } = show(<CulvertProfile culvert={culvert()} design={design} stations={stations} />)
    const text = JSON.stringify(tree.toJSON())
    for (const part of ['Least cover 1.38 m', 'needs ', '0 m', 'Invert 100.00 m', 'Invert 99.80 m', 'Falls 2.0 %'])
      expect(text).toContain(part)
    expect(lines('Crown plus minimum cover')).toHaveLength(1)
    expect(text).toContain("the manual's minimum cover of")
  })

  it('draws nothing across missing terrain, and reads it as unknown', () => {
    const { lines, press, reads, figure } = show(
      <CulvertProfile culvert={culvert({ profile: profile([4, 5]) })} design={design} stations={stations} />,
    )
    expect(lines('Ground')[0].match(/M/g)).toHaveLength(2)
    press('Home')
    expect(reads()).toMatch(/^0\.0 m from the left inlet: .*ground 100\.50 m/)
    for (let i = 0; i < 4; i++) press('ArrowRight')
    expect(reads()).toMatch(/^4\.0 m/)
    expect(reads()).not.toContain('ground')
    expect(figure().series.map((s) => s.name)).toContain('Barrel')
  })

  it('leaves the barrel and minimum cover out until both inverts are known', () => {
    const { lines, tree } = show(
      <CulvertProfile
        culvert={culvert({ profile: profile([], false), coverM: null, gradePercent: null })}
        stations={stations}
      />,
    )
    expect(lines('Barrel')).toEqual([])
    expect(lines('Crown plus minimum cover')).toEqual([])
    expect(JSON.stringify(tree.toJSON())).toContain('Fall not known: enter both inverts')
  })
})

describe('the channel section', () => {
  const reading = (changes = {}) =>
    ({
      stageM: 700.8,
      leftBankOffsetM: -2,
      rightBankOffsetM: 2,
      widthM: 4,
      thalweg: { offsetM: 0, elevationM: 700 },
      section: {
        samples: [-4, -2, 0, 2, 3, 4].map((x) => ({ offsetM: x, elevationM: x === 3 ? null : 700 + (x * x) / 5 })),
      },
      ...changes,
    }) as unknown as BankfullReading

  it('draws the bankfull line between the banks only, and leaves gaps', () => {
    const { chart, lines, press, reads } = show(<ChannelSection reading={reading()} />)
    expect(chart().props['aria-label']).toBe('Sampled channel section with the candidate bankfull line 4 m wide')
    expect(lines('Ground')[0].match(/M/g)).toHaveLength(1)
    const [, from, to] = lines('Candidate bankfull')[0].match(/^M([\d.]+) [\d.]+L([\d.]+)/)!
    const [, start] = lines('Ground')[0].match(/^M([\d.]+)/)!
    expect(Number(from)).toBeGreaterThan(Number(start))
    expect(Number(to)).toBeGreaterThan(Number(from))
    press('Home')
    expect(reads()).toBe('4 m left: 703.2 m')
    press('ArrowRight')
    press('ArrowRight')
    expect(reads()).toBe('Centre: 700 m, 0.8 m below bankfull')
    press('ArrowRight')
    press('ArrowRight')
    expect(reads()).toBe('3 m right: No terrain sample')
  })

  it('has no bankfull line without a stage, and no chart without two known samples', () => {
    const { chart, lines } = show(<ChannelSection reading={reading({ stageM: null })} />)
    expect(chart().props['aria-label']).toBe('Sampled channel section')
    expect(lines('Candidate bankfull')).toEqual([])
    const bare = reading({
      section: {
        samples: [
          { offsetM: 0, elevationM: 1 },
          { offsetM: 1, elevationM: null },
        ],
      },
    })
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(<ChannelSection reading={bare} />)
    })
    expect(tree.toJSON()).toBeNull()
  })
})

describe('the vertical alternatives', () => {
  const profiles = ['Existing', 'Low cut'].map((name, k) => ({
    id: `p${k}`,
    name,
    color: '#0d9488',
    stations: [0, 50, 75, 100].map((chainage, i) => ({
      chainage,
      designElevation: k && i === 1 ? null : 640 + i,
    })) as unknown as RoadStation[],
  }))

  it('draws the active one heavier and reads every one at a station', () => {
    const { tree, press, reads, figure } = show(
      <VerticalAlternativesChart profiles={profiles} activeId="p1" length={100} />,
    )
    const width = (name: string) =>
      tree.root
        .findByProps({ 'data-layer': name })
        .findAllByType('path')
        .map((p) => p.props.strokeWidth)
    expect([width('Existing')[0], width('Low cut')[0]]).toEqual([1.4, 3])
    press('Home')
    expect(reads()).toBe('0 m: Existing 640.0 m, Low cut 640.0 m')
    press('ArrowRight')
    expect(reads()).toBe('50 m: Existing 641.0 m, Low cut not known')
    expect(figure().series.map((s) => s.name)).toEqual(['Existing', 'Low cut'])
  })

  it('shows nothing until a height is known', () => {
    let tree!: ReactTestRenderer
    act(() => {
      tree = create(<VerticalAlternativesChart profiles={[]} length={1} />)
    })
    expect(tree.toJSON()).toBeNull()
  })
})
