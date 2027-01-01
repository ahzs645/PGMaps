import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { SelectField } from '@/components/ui/form-field'
import { Rect } from '@/lib/chartMarks'
import { figureArtwork, readXYChart } from '@/lib/reportFigure'
import { readStatsLink } from '../campusStatsLink'
import type { StatPlace } from '../campusStatsTypes'
import { distanceClasses, placeName, roomId, spreadOf, type Reached } from '../campusStatsView'
import { stats } from './campus.testing'
import NextChoice from './NextChoice'
import { nextChoiceData } from './nextChoiceData'

vi.mock('@/components/ui/styled-select', async () => ({
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))
vi.mock('@/hooks/useElementSize', () => ({ useElementSize: () => ({ width: 270 }) }))

describe('extra time to the next listed destination', () => {
  it('separates a tie from a single result and counts exact cutoffs just once', () => {
    const room: StatPlace = { name: 'Office', key: 'r', building: '03', storey: '1', at: [0, 0] }
    const nearest = { ...room, key: 'a', name: 'Entrance' }
    const place = { ...nearest, key: 'b' }
    const single: Reached = { room, nearest, seconds: 12.7, metres: 15 }
    const pairs = [0, 5 + 1e-10, 5.01, 15, 15.01, 30, 30.01, 60, 60.01].map((extra, i) => ({
      ...single,
      room: { ...room, key: String(i) },
      next: { place, seconds: single.seconds + extra, metres: 12, lifts: 0, floors: 0 },
    }))
    const { groups, entries, initial } = nextChoiceData([single, ...pairs])
    expect(groups.map((g) => g.count)).toEqual([2, 2, 2, 2, 1, 1])
    expect(entries[0].extra).toBe(0)
    expect(entries[2].extraText).toBe('Just over 5 s longer')
    expect(entries[initial].extra).toBe(60.01)
    expect(entries[initial].extraText).toBe('Just over 1 min longer')
    expect(entries.at(-1)?.extra).toBeUndefined()
    expect(nextChoiceData([single]).initial).toBe(0)
    expect(nextChoiceData([]).entries).toEqual([])
  })

  it.each([
    ['washroom', 'walk'],
    ['washroom', 'nosteps'],
    ['exit', 'walk'],
    ['exit', 'nosteps'],
  ] as const)('keeps every room with a %s route and matches map options for %s', (target, profile) => {
    const { rooms } = spreadOf(stats.field(target, profile))
    const { entries, groups, initial, options } = nextChoiceData(rooms)
    expect(entries).toHaveLength(rooms.length)
    expect(new Set(options.map((o) => o.value)).size).toBe(rooms.length)
    expect(groups.reduce((sum, g) => sum + g.count, 0)).toBe(rooms.length)
    expect(groups[0].count).toBe(rooms.filter((r) => r.next && r.next.seconds - r.seconds <= 5 + 1e-9).length)
    expect(groups.at(-1)!.count).toBe(rooms.filter((r) => !r.next).length)
    expect(entries[initial].extra).toBeCloseTo(
      Math.max(...rooms.map((r) => (r.next?.seconds ?? r.seconds) - r.seconds)),
      5,
    )
    expect(entries.every((row, i) => !i || (row.extra ?? Infinity) >= (entries[i - 1].extra ?? Infinity))).toBe(true)
    for (const { walk } of [entries[0], entries[initial], entries.at(-1)!]) {
      const [first, second] = stats.nearest(walk.room, target, profile, 2)!
      expect(roomId(first.place)).toBe(roomId(walk.nearest!))
      if (second) {
        expect(roomId(second.place)).toBe(roomId(walk.next!.place))
        expect(walk.next!.seconds).toBeCloseTo(second.seconds, 5)
      } else expect(walk.next).toBeUndefined()
    }
  })

  it('selects by keyboard, square or room search and exports all six groups', async () => {
    const spread = spreadOf(stats.field('exit', 'nosteps'))
    const { entries, groups, initial } = nextChoiceData(spread.rooms)
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <NextChoice
            stats={stats}
            profile="nosteps"
            target="exit"
            spread={spread}
            classes={distanceClasses(spread.p90, false)}
          />
        </MemoryRouter>,
      )
    })
    try {
      const grid = view.root.findByProps({ role: 'slider' })
      const map = () => readStatsLink(new URL(view.root.findByType('a').props.href, 'https://example.org').searchParams)
      expect(grid.findAllByType(Rect)).toHaveLength(entries.length)
      expect(grid.props['aria-valuenow']).toBe(initial + 1)
      expect(grid.props['aria-valuetext']).toContain(placeName(entries[initial].walk.room))
      await act(async () => grid.props.onKeyDown({ key: 'End', preventDefault: vi.fn() }))
      expect(grid.props['aria-valuetext']).toContain('One listed route')
      const { storey, key } = entries.at(-1)!.walk.room
      expect(map()).toMatchObject({ profile: 'nosteps', nearest: 'exit', from: { storey, key } })
      await act(async () => grid.findAllByType(Rect)[1].props.onClick())
      expect(map().from?.key).toBe(entries[1].walk.room.key)
      await act(async () => view.root.findByType(SelectField).props.onValueChange(entries[20].id))
      expect(grid.props['aria-valuenow']).toBe(21)
      const report = readXYChart(view.root.findByType(FigureMenu).props.build())
      expect(report.series[0].points).toEqual(groups.map((g, i) => [i, g.count]))
      const artwork = figureArtwork(report).svg
      expect(artwork).toContain('One listed route')
      expect(artwork).toContain('Avoids stairs')
    } finally {
      await act(async () => view.unmount())
    }
  })
})
