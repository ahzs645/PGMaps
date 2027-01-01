import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork, readXYChart } from '@/lib/reportFigure'
import { readStatsLink } from '../campusStatsLink'
import type { StatPlace } from '../campusStatsTypes'
import { distanceClasses, metresText, placeName, roomId, roomNumber, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import DestinationShare from './DestinationShare'
import { destinationShares, shareTiles } from './destinationShareData'

vi.mock('@/components/ui/styled-select', async () => ({
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))
vi.mock('@/hooks/useElementSize', () => ({ useElementSize: () => ({ width: 270 }) }))

describe('rooms sharing a quickest destination', () => {
  it('keeps identically keyed places on different floors apart and drops walks without a destination', () => {
    const room: StatPlace = { name: 'Office', key: 'r', building: '03', storey: '1', at: [0, 0] }
    const door = { ...room, key: 'd', name: 'Entrance' }
    const rows = destinationShares([
      { room, metres: 0, seconds: 0, nearest: door },
      { room: { ...room, key: 's' }, metres: 12, seconds: 10, nearest: door },
      { room: { ...room, key: 't' }, metres: 27, seconds: 30, nearest: { ...door, storey: '2' } },
      { room: { ...room, key: 'u' }, metres: 50, seconds: 42 },
    ])
    expect(rows).toMatchObject({ places: 1, covered: 2, total: 3 })
    expect(rows.rows).toMatchObject([
      { count: 2, median: 6, otherFloors: 0, furthest: { metres: 12 } },
      { count: 1, median: 27, otherFloors: 1 },
    ])
    expect(shareTiles([], 300, 200)).toEqual([])
  })

  it.each([
    ['washroom', 'walk'],
    ['washroom', 'nosteps'],
    ['exit', 'walk'],
    ['exit', 'nosteps'],
  ] as const)('preserves room counts, area and example endpoints for %s / %s', (target, profile) => {
    const { rooms } = spreadOf(stats.field(target, profile))
    const { total, rows, covered, places } = destinationShares(rooms)
    expect(total).toBe(rooms.length)
    expect(covered).toBeGreaterThanOrEqual(total / 2)
    expect(covered - rows[places - 1].count).toBeLessThan(total / 2)
    expect(rows).toHaveLength(new Set(rooms.map((r) => roomId(r.nearest!))).size)
    for (const { id, furthest } of rows) {
      const nearest = stats.nearest(furthest.room, target, profile, 1)![0]
      expect(roomId(nearest.place)).toBe(id)
      expect(nearest.metres).toBeCloseTo(furthest.metres, 2)
    }
    for (const [width, height] of [
      [270, 210],
      [860, 300],
    ]) {
      const tiles = shareTiles(rows, width, height)
      expect(tiles.map((tile) => tile.row.id)).toEqual(rows.map((row) => row.id))
      for (const { row, w, h } of tiles) expect((w * h) / (width * height)).toBeCloseTo(row.count / total, 8)
    }
  })

  it.each([
    ['exit', 'nosteps'],
    ['washroom', 'walk'],
  ] as const)('links the selected tile to the map and exports every %s tile (%s)', async (target, profile) => {
    const spread = spreadOf(stats.field(target, profile))
    const classes = distanceClasses(spread.p90, false)
    const { rows } = destinationShares(spread.rooms)
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <DestinationShare stats={stats} spread={spread} classes={classes} target={target} profile={profile} />
        </MemoryRouter>,
      )
    })
    try {
      const chart = view.root.findByProps({ role: 'slider' })
      const link = () =>
        readStatsLink(new URL(view.root.findByType('a').props.href, 'https://example.org').searchParams)
      await act(async () => chart.props.onKeyDown({ key: 'End', preventDefault: vi.fn() }))
      const { key, storey } = rows.at(-1)!.furthest.room
      expect(link()).toMatchObject({ profile, nearest: target, from: { key, storey } })
      await act(async () => chart.findAllByType('g')[1].props.onClick())
      expect(link().from?.key).toBe(rows[1].furthest.room.key)
      const report = readXYChart(view.root.findByType(FigureMenu).props.build())
      expect(report.series[0].points).toEqual(rows.map((row, i) => [i, row.count]))
      const artwork = figureArtwork(report).svg
      expect(artwork).not.toMatch(/14-[A-Z]|rm-/)
      const last = rows.at(-1)!
      expect(artwork).toContain(`${roomNumber(last.place) ?? placeName(last.place)} · ${metresText(last.median)}`)
    } finally {
      await act(async () => view.unmount())
    }
  })
})
