import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork, readAnalysis } from '@/lib/reportFigure'
import { campusStats } from '../campusStats'
import { figureTargets, readStatsLink, type FigureTarget } from '../campusStatsLink'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { packet, stats } from './campus.testing'
import CampusSection from './CampusSection'
import { campusSection, elevationMatrix } from './campusSectionData'

describe('walking distance by room entrance elevation', () => {
  it('removes the 10 cm route offset and keeps the split level within the Research Laboratory', () => {
    const { blocks, split, buildings, omitted } = campusSection(stats.field('washroom', 'walk'))
    expect(omitted).toBe(0)
    expect(buildings).toHaveLength(10)
    expect(blocks).toHaveLength(33)
    expect(split).toEqual({ storey: '1', count: 248, heights: 3, span: 2 })
    const lab = blocks.filter((b) => b.building === '04' && b.storey === '1')
    expect(lab.map((b) => [b.elevation, b.count])).toEqual([
      [761.9, 2],
      [760.9, 14],
    ])
    expect(blocks.find((b) => b.building === '06' && b.storey === '3')?.elevation).toBe(770)
    expect(blocks.find((b) => b.building === '11')?.elevation).toBe(778.35)
  })

  it('omits a room when it has no entry or its entry heights disagree', () => {
    const [low, high] = [1, 2].map((height) =>
      stats.rooms.findIndex((room) => room.storey === '1' && room.entryHeight === height),
    )
    const rooms = structuredClone(packet.rooms)
    rooms[low][7].push(rooms[high][7][0])
    rooms[high][7] = []
    const changed = campusStats({ ...packet, rooms })
    expect(changed.rooms[low].entryHeight).toBeUndefined()
    expect(changed.rooms[high].entryHeight).toBeUndefined()
    expect(campusSection(changed.rooms.map((room) => ({ room }))).omitted).toBe(2)
  })

  it('distinguishes a measured zero from a missing route and retains lift warnings', () => {
    const room = stats.rooms[0]
    const section = campusSection([
      { room, metres: 0, seconds: 0 },
      { room: { ...room, key: 'lift' }, metres: 20, seconds: 70, unconfirmedLift: true },
      { room: { ...room, key: 'without-route' } },
    ])
    expect(section.blocks).toMatchObject([{ count: 3, reached: 2, median: 10, unconfirmed: true }])
    expect(campusSection([]).longestMedian).toBeUndefined()
  })

  it.each(figureTargets)('counts every room once and exports only measured medians for %s', (target) => {
    for (const profile of ['walk', 'nosteps'] as const) {
      const rows = stats.field(target, profile)
      const section = campusSection(rows)
      const matrix = elevationMatrix(section, 'Median by entrance height')
      expect(section.blocks.reduce((n, b) => n + b.count, 0)).toBe(rows.length)
      expect(section.blocks.reduce((n, b) => n + b.reached, 0)).toBe(rows.filter((r) => r.metres !== undefined).length)
      expect(matrix.rows).toHaveLength(12)
      expect(
        matrix.cells
          .flat()
          .filter((v) => v !== null)
          .sort(),
      ).toEqual(section.blocks.flatMap((b) => (b.median === undefined ? [] : [b.median])).sort())
      expect(readAnalysis(matrix)).toMatchObject({ kind: 'matrix', cells: matrix.cells })
    }
  })

  it('keeps the selected height on a target change, replacing an unavailable walk with the correct map link', async () => {
    function page(target: FigureTarget) {
      const spread = spreadOf(stats.field(target, 'nosteps'))
      return (
        <MemoryRouter>
          <CampusSection
            stats={stats}
            profile="nosteps"
            target={target}
            spread={spread}
            classes={distanceClasses(spread.p90, true)}
          />
        </MemoryRouter>
      )
    }
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(page('washroom'))
    })
    try {
      const radios = () => view.root.findAllByProps({ type: 'radio' })
      const basement = () => radios().find((item) => item.props['aria-label'].includes('Building 10 · Basement'))!
      expect(radios()).toHaveLength(33)
      await act(async () => basement().props.onChange())
      expect(view.root.findAllByType('a')).toHaveLength(0)
      await act(async () => view.update(page('exit')))
      expect(basement().props.checked).toBe(true)
      const block = campusSection(stats.field('exit', 'nosteps')).blocks.find(
        (b) => b.storey === 'B' && b.building === '10',
      )!
      const url = new URL(view.root.findByType('a').props.href, 'https://example.test')
      expect(readStatsLink(url.searchParams)).toMatchObject({
        profile: 'nosteps',
        nearest: 'exit',
        from: { storey: 'B', key: block.furthest!.room.key },
      })
      const report = view.root.findByType(FigureMenu).props.build()
      expect(figureArtwork(report).svg).toContain('758.7 m')
    } finally {
      await act(async () => view.unmount())
    }
  })
})
