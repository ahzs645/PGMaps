import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork, figureFile, readAnalysis } from '@/lib/reportFigure'
import { readStatsLink } from '../campusStatsLink'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import StairComparison from './StairComparison'
import { stairComparison } from './stairComparisonData'

vi.mock('../useDark', () => ({ useDark: () => false }))

describe('time added by avoiding stairs', () => {
  it('pairs by room and floor, keeps subsecond delays and counts missing alternatives separately', () => {
    const a = { ...stats.rooms[0], storey: '1' as const }
    const b = { ...a, storey: '2' as const }
    const c = { ...a, key: 'c' }
    const d = { ...a, key: 'd' }
    const first = { room: a, metres: 0, seconds: 0 }
    const second = { room: b, metres: 30, seconds: 25 }
    const changed = { ...first, metres: 0.3, seconds: 0.25 }
    const result = stairComparison(
      [first, second, { ...second, room: c }, { room: d }],
      [{ room: c }, { ...second, seconds: 25 + 1e-12 }, changed, { room: d }],
    )
    expect(result).toEqual({ paired: 2, lost: 1, slower: [{ walk: first, nosteps: changed, extra: 0.25 }] })
  })

  it.each([
    ['washroom', 876, 35, 0, 6],
    ['exit', 873, 47, 5, 7],
  ] as const)('compares both routes to a campus %s', (target, paired, count, lost, shorter) => {
    const result = stairComparison(stats.field(target, 'walk'), stats.field(target, 'nosteps'))
    expect(result).toMatchObject({ paired, lost })
    expect(result.slower).toHaveLength(count)
    expect(result.slower.filter(({ walk, nosteps }) => nosteps.metres < walk.metres)).toHaveLength(shorter)
    const extra = result.slower.map((r) => r.extra)
    expect(extra).toEqual([...extra].sort((a, b) => b - a))
  })

  it('keeps both map links on the chosen room and exports both sets of times', async () => {
    const spread = spreadOf(stats.field('washroom', 'walk'))
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <StairComparison
            stats={stats}
            target="washroom"
            profile="walk"
            spread={spread}
            classes={distanceClasses(spread.p90, false)}
          />
        </MemoryRouter>,
      )
    })
    try {
      const chart = () => view.root.findByProps({ role: 'slider' })
      const press = (key: string) => act(async () => chart().props.onKeyDown({ key, preventDefault: vi.fn() }))
      expect(chart().props['aria-valuetext']).toMatch(/14-310.*0:58.*3:03/)
      await press('ArrowRight')
      await press('Enter')
      await press('Home')
      await press('Escape')
      expect(chart().props['aria-valuetext']).toContain('14-312')
      const room = stats.rooms.find((room) => room.number === '14-312')!
      const links = view.root
        .findAllByType('a')
        .map((a) => readStatsLink(new URL(a.props.href, 'https://example.test').searchParams))
      expect(links).toMatchObject(
        ['walk', 'nosteps'].map((profile) => ({
          nearest: 'washroom',
          profile,
          from: { key: room.key, storey: room.storey },
        })),
      )
      const figure = readAnalysis(view.root.findByType(FigureMenu).props.build())
      if (figure.kind !== 'panels') throw Error('Expected a panel figure')
      const [avoiding, any] = figure.panels[0].series
      expect(any.points).toHaveLength(35)
      expect(avoiding.points).toHaveLength(35)
      expect(any.points[0].y).toBeCloseTo(58.02)
      expect(avoiding.points[0].y).toBeCloseTo(182.62)
      expect(avoiding.points[0].range).toEqual([any.points[0].y, avoiding.points[0].y])
      expect(figureArtwork(figure).svg).toContain('14-312')
      const csv = await (await figureFile(figure, 'csv')).text()
      expect(csv.match(/14-310/g)).toHaveLength(2)
    } finally {
      await act(async () => view.unmount())
    }
  })
})
