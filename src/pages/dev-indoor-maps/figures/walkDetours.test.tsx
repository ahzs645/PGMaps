import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ScatterPlot } from '@pgmaps/geo-toolkit/visualizations/react'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork, readXYChart } from '@/lib/reportFigure'
import { readStatsLink } from '../campusStatsLink'
import { distanceClasses, roomId, spreadOf, type Reached } from '../campusStatsView'
import { stats } from './campus.testing'
import WalkDetours from './WalkDetours'
import { WalkDiagram } from './WalkDiagram'
import { walkDetours } from './walkDetoursData'

vi.mock('@/components/ui/styled-select', async () => ({
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

describe('walks compared with the straight line between their endpoints', () => {
  it('keeps coincident readings and excludes missing spans and walks that leave a floor and return', () => {
    const [room, other] = stats.rooms
    const row: Reached = { room, nearest: room, floors: 0, metres: 20, straightMetres: 10, seconds: 17 }
    const result = walkDetours([
      row,
      { ...row, room: { ...room, key: other.key } },
      { ...row, metres: 19.99 },
      { ...row, floors: 2 },
      { ...row, nearest: undefined },
      { ...row, straightMetres: undefined },
      { ...row, straightMetres: NaN },
      { ...row, straightMetres: 0, metres: 0 },
    ])
    expect(result.points.map((p) => p.y)).toEqual([20, 20, 19.99, 0])
    expect(result.twice).toBe(2)
    expect(walkDetours([]).points).toEqual([])
  })

  it.each([
    ['washroom', 'walk', '04-156', 27.01, 68.119],
    ['washroom', 'nosteps', '04-160', 22.98, 75.297],
    ['exit', 'walk', '07-514', 37.86, 110.636],
    ['exit', 'nosteps', '07-514', 37.86, 110.636],
  ] as const)(
    'matches actual %s walk endpoints including exit passages, %s',
    (target, profile, first, span, length) => {
      const rows = stats.field(target, profile)
      const { points, limit } = walkDetours(spreadOf(rows).rooms)
      expect(points).toHaveLength(rows.filter((r) => r.floors === 0).length)
      expect(rows.filter((r) => r.floors !== 0).every((r) => r.straightMetres === undefined)).toBe(true)
      expect(points.every(({ x, y }) => x <= y + 0.001 && y < limit)).toBe(true)
      expect(points[0].room.number).toBe(first)
      expect(points[0].x).toBeCloseTo(span, 2)
      expect(points[0].y).toBe(length)
      for (const { room, nearest, x, y } of points.filter((_, i) => i % 41 === 0)) {
        const walk = stats.nearest(room, target, profile, 1)![0]
        expect(walk.place.key).toBe(nearest.key)
        expect(walk.metres).toBe(y)
        expect(walk.line).toHaveLength(1)
        const { points: path } = walk.line[0]
        const [a, b] = path[0]
        const [u, v] = path.at(-1)!
        expect(x).toBeCloseTo(Math.hypot(a - u, b - v), 6)
      }
    },
  )

  it('draws only the chosen path and keeps the report, link and route profile in sync', async () => {
    const spread = spreadOf(stats.field('exit', 'nosteps'))
    const { points } = walkDetours(spread.rooms)
    const nearest = vi.fn(stats.nearest)
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <WalkDetours
            stats={{ ...stats, nearest }}
            profile="nosteps"
            target="exit"
            spread={spread}
            classes={distanceClasses(spread.p90, false)}
          />
        </MemoryRouter>,
      )
    })
    try {
      expect(nearest).toHaveBeenCalledOnce()
      const { room, x, y } = points[4]
      await act(async () => view.root.findByType(ScatterPlot).props.onZoom([0, 1, 0, 1]))
      expect(view.root.findByType(ScatterPlot).props.zoom).toEqual([0, 1, 0, 1])
      await act(async () => view.root.findByType('select').props.onChange({ target: { value: roomId(room) } }))
      expect(view.root.findByType(ScatterPlot).props.zoom).toBeNull()
      expect(nearest).toHaveBeenCalledTimes(2)
      expect(nearest).toHaveBeenLastCalledWith(room, 'exit', 'nosteps', 1)
      const diagram = view.root.findByType(WalkDiagram)
      expect(diagram.props.chord).toBe(true)
      expect(diagram.props.line).toEqual(stats.nearest(room, 'exit', 'nosteps', 1)![0].line)
      const link = new URL(view.root.findByType('a').props.href, 'https://example.org')
      expect(readStatsLink(link.searchParams)).toMatchObject({
        profile: 'nosteps',
        nearest: 'exit',
        from: { key: room.key, storey: room.storey },
      })
      const figure = readXYChart(view.root.findByType(FigureMenu).props.build())
      expect(figure.series[0].points).toHaveLength(points.length - 1)
      expect(figure.series[1].points).toEqual([[x, y]])
      expect(figure.publication?.referenceLines).toMatchObject([{ slope: 1, label: 'Equal distances' }])
      expect(figureArtwork(figure).svg).toContain('Straight-line distance (m)')
    } finally {
      await act(async () => view.unmount())
    }
  })
})
