import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork } from '@/lib/reportFigure'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import HallDirections from './HallDirections'
import { directionPlan, hallDirections } from './hallDirectionsData'

vi.mock('@/components/ui/styled-select', async (actual) => ({
  ...(await actual()),
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))
vi.mock('../useDark', () => ({ useDark: () => false }))

describe('path directions', () => {
  it('counts a bent link by its pieces, folds opposite bearings and turns from the plan to north', () => {
    const lines: [number, number][][] = [
      [
        [0, 0],
        [0, -4],
        [0, -4],
        [3, -4],
      ],
      [
        [1, -1],
        [1, 4],
      ],
    ]
    const plan = directionPlan(lines, 0)!
    expect(plan.total).toBe(12)
    expect(plan.axes.find((a) => a.bearing === 0)?.metres).toBe(9)
    expect(plan.axes.find((a) => a.bearing === 90)?.metres).toBe(3)
    const turned = directionPlan(lines, Math.PI / 6)!
    expect(turned.total).toBeCloseTo(12)
    expect(turned.axes.find((a) => a.bearing === 30)?.metres).toBeCloseTo(9)
    expect(turned.axes.find((a) => a.bearing === 120)?.metres).toBeCloseTo(3)
  })

  it('leaves out gaps and zero-length links, without connecting points across a gap', () => {
    expect(
      directionPlan(
        [
          [
            [0, 0],
            [0, 0],
            [1, NaN],
            [2, 2],
          ],
        ],
        0,
      ),
    ).toBeUndefined()
    expect(hallDirections({})).toEqual([])
    expect(hallDirections({ levelLinks: () => [] })).toEqual([])
  })

  it('keeps both ends of a direction together at the north wrap and sector boundaries', () => {
    for (const degrees of [-5, 5, 7.5, 67.5, 172.5]) {
      const angle = (degrees * Math.PI) / 180
      const plan = directionPlan(
        [
          [
            [0, 0],
            [Math.sin(angle), -Math.cos(angle)],
            [0, 0],
          ],
        ],
        0,
      )!
      const bins = plan.axes.filter((a) => a.metres > 0)
      expect(bins).toHaveLength(1)
      expect(bins[0].metres).toBeCloseTo(2)
      if (Math.abs(degrees) < 7.5) expect(bins[0].bearing).toBe(0)
    }
  })

  it('keeps the same campus grids across ten floors and counts each link once', () => {
    const floors = hallDirections(stats)
    expect(floors).toHaveLength(10)
    for (const { axes, groups, storey, total } of floors) {
      const links = stats.levelLinks!(storey)
      expect(links).toBe(stats.levelLinks!(storey))
      const lengths = links.flatMap((line) =>
        line.slice(1).map(([x, z], i) => Math.hypot(x - line[i][0], z - line[i][1])),
      )
      expect(total).toBeCloseTo(lengths.reduce((a, b) => a + b, 0))
      expect(axes.reduce((sum, axis) => sum + axis.metres, 0)).toBeCloseTo(total)
      expect(groups.reduce((sum, group) => sum + group.metres, 0)).toBeCloseTo(total)
      expect(groups.map((g) => g.label)).toEqual(['75° and 165°', '15° and 105°', 'Other angles'])
    }
    const main = floors.find((f) => f.storey === '1')!
    expect(main.total).toBeCloseTo(2524.61, 1)
    expect(main.separation).toBe(30)
    expect(main.groups[0].metres / main.total).toBeCloseTo(0.601, 2)
    // The Forestry Lab's own plan points a different way than the main building's.
    const lab = floors.find((f) => f.storey === '11-1')!
    expect(lab.groups[1].metres / lab.total).toBeCloseTo(0.954, 2)
  })

  it('links each compass reading to the plan and uses the selected floor in both the report and map', async () => {
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <HallDirections
            stats={stats}
            target="exit"
            profile="nosteps"
            classes={distanceClasses(100, false)}
            spread={spreadOf([])}
          />
        </MemoryRouter>,
      )
    })
    try {
      const rose = () => view.root.findByProps({ role: 'slider' })
      const plan = () => view.root.findByProps({ role: 'img' })
      const reading = () => rose().props['aria-valuetext']
      expect(reading()).toContain('2,525 m')
      await act(async () => rose().props.onKeyDown({ key: 'ArrowRight', preventDefault() {} }))
      expect(reading()).toContain('0° ↔ 180°')
      expect(
        plan()
          .findAllByType('path')
          .filter((path) => path.props.opacity === 1),
      ).toHaveLength(1)
      await act(async () => rose().props.onKeyDown({ key: 'Escape', preventDefault() {} }))
      const buttons = () =>
        view.root.findByProps({ role: 'group', 'aria-label': 'Highlight paths by angle' }).findAllByType('button')
      await act(async () => buttons()[0].props.onClick())
      expect(buttons()[0].props['aria-pressed']).toBe(true)
      expect(reading()).toContain('75° and 165° · 1,518 m · 60%')
      expect(
        plan()
          .findAllByType('path')
          .filter((path) => path.props.opacity === 1),
      ).toHaveLength(2)
      await act(async () => view.root.findByType('select').props.onChange({ target: { value: '11-1' } }))
      expect(buttons()[0].props['aria-pressed']).toBe(false)
      expect(reading()).toContain('49 m')
      const url = new URL(view.root.findByType('a').props.href, 'https://example.test/')
      expect(Object.fromEntries(url.searchParams)).toMatchObject({ floor: '11-1', steps: 'no', colour: 'exit' })
      const report = view.root.findByType(FigureMenu).props.build()
      expect(report.options.title).toContain('Forestry Laboratory')
      const { svg } = figureArtwork(report)
      for (let bearing = 0; bearing < 180; bearing += 15) expect(svg).toContain(`${bearing}°/${bearing + 180}°`)
      expect(report.series[0].points).toHaveLength(12)
      expect(report.series[0].points.reduce((sum: number, point: number[]) => sum + point[1], 0)).toBeCloseTo(49.3, 1)
      await act(async () => view.root.findByType('select').props.onChange({ target: { value: '11-2' } }))
      expect(
        buttons()[2]
          .findAllByType('span')
          .some((span) => span.children.includes('<1 m')),
      ).toBe(true)
    } finally {
      await act(async () => view.unmount())
    }
  })
})
