import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork, readAnalysis } from '@/lib/reportFigure'
import { figureTargets, readStatsLink } from '../campusStatsLink'
import type { RoomStat, StatPlace } from '../campusStatsTypes'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import TimeBudget from './TimeBudget'
import { timeBudget } from './timeBudgetData'

vi.mock('../useDark', () => ({ useDark: () => false }))

describe('rooms within a time limit', () => {
  it('includes ties, joins each floor and key, and keeps missing walks out of the numerator', () => {
    const a: StatPlace = { key: 'a', name: '', at: [0, 0], building: '01', storey: '1' }
    const b: StatPlace = { ...a, storey: '2' }
    const c = { ...a, key: 'c' }
    const rooms = [a, b, c]
    const washroom = [
      { room: a, seconds: 50.00000000000001, metres: 60 },
      { room: b, seconds: 50, metres: 60 },
      { room: c, seconds: 50.001, metres: 60.001 },
    ]
    const exit: RoomStat[] = [{ room: b }, { room: c, seconds: 45, metres: 54 }, { room: a, seconds: 15, metres: 18 }]
    const budget = timeBudget({ rooms, field: (kind) => (kind === 'washroom' ? washroom : exit) }, 'walk')!
    expect(budget.at(49).washroom.count).toBe(0)
    expect(budget.at(50)).toMatchObject({ washroom: { count: 2 }, exit: { count: 2 }, both: 1 })
    expect(budget.at(50).example?.washroom.room).toBe(a)
    expect(budget.washroom.points.filter((p) => p.x === 50)).toHaveLength(2)
    expect(budget.exit.points.at(-1)?.y).toBeCloseTo(200 / 3)
    expect(budget.at(budget.end).both).toBe(2)
    expect(timeBudget({ rooms, field: () => [{ room: b }] }, 'walk')).toBeUndefined()
    const one = timeBudget({ rooms, field: (kind) => (kind === 'exit' ? exit : []) }, 'walk')!
    expect(one.washroom.points.every((p) => p.y === 0)).toBe(true)
    expect(one.at(60).both).toBe(0)
  })

  it.each(['walk', 'nosteps'] as const)(
    'counts actual campus rooms and keeps the curve in step with the readout for %s',
    (profile) => {
      const budget = timeBudget(stats, profile)!
      const roomsByTarget = figureTargets.map(
        (kind) =>
          new Set(
            stats
              .field(kind, profile)
              .filter((r) => r.seconds !== undefined && r.seconds <= 60)
              .map((r) => r.room),
          ),
      )
      expect(budget.at(60).both).toBe(stats.rooms.filter((room) => roomsByTarget.every((set) => set.has(room))).length)
      for (const kind of figureTargets) {
        const rows = stats.field(kind, profile)
        for (const seconds of [0, 30, 50, 60, 120, budget.end]) {
          const count = rows.filter((row) => row.seconds !== undefined && row.seconds <= seconds + 1e-9).length
          const read = budget.at(seconds)[kind]
          expect(read.count).toBe(count)
          expect(read.percent).toBeCloseTo((100 * count) / stats.rooms.length)
          expect(budget[kind].points.findLast((p) => p.x <= seconds)?.y).toBeCloseTo(read.percent)
        }
      }
    },
  )

  it('keeps the map example and report marker at the chosen time after inspecting other times', async () => {
    const spread = spreadOf(stats.field('exit', 'nosteps'))
    const budget = timeBudget(stats, 'nosteps')!
    let view!: ReactTestRenderer
    await act(async () => {
      view = create(
        <MemoryRouter>
          <TimeBudget
            stats={stats}
            target="exit"
            profile="nosteps"
            spread={spread}
            classes={distanceClasses(spread.p90, false)}
          />
        </MemoryRouter>,
      )
    })
    try {
      const chart = () => view.root.findByProps({ role: 'slider' })
      const press = (key: string) => act(async () => chart().props.onKeyDown({ key, preventDefault: vi.fn() }))
      expect(chart().props['aria-valuenow']).toBe(60)
      await press('PageUp')
      await press('Enter')
      await press('ArrowRight')
      expect(chart().props['aria-valuenow']).toBe(121)
      await press('Escape')
      expect(chart().props['aria-valuenow']).toBe(120)
      const pointer = {
        pointerType: 'mouse',
        clientX: 0,
        currentTarget: { getBoundingClientRect: () => ({ left: 0, width: 320 }) },
      }
      await act(async () => chart().props.onPointerMove(pointer))
      expect(chart().props['aria-valuenow']).toBe(0)
      expect(view.root.findAllByType('a')).toHaveLength(0)
      await act(async () => chart().props.onPointerLeave(pointer))
      expect(chart().props['aria-valuenow']).toBe(120)
      const room = budget.at(120).example!.exit.room
      const link = new URL(view.root.findByType('a').props.href, 'https://example.test')
      expect(readStatsLink(link.searchParams)).toMatchObject({
        profile: 'nosteps',
        nearest: 'exit',
        from: { key: room.key, storey: room.storey },
      })
      const figure = readAnalysis(view.root.findByType(FigureMenu).props.build())
      if (figure.kind !== 'panels') throw Error('Expected a panel figure')
      expect(figure.markers).toEqual([{ value: 120, label: '2 min' }])
      expect(figure.panels[0].series[1]).toMatchObject({ name: 'Way out', dashed: true, points: budget.exit.points })
      expect(figureArtwork(figure).svg).toContain('Walking time (s)')
      await act(async () => chart().props.onPointerDown({ ...pointer, pointerType: 'touch', button: 0, clientX: 320 }))
      expect(chart().props['aria-valuenow']).toBe(budget.end)
    } finally {
      await act(async () => view.unmount())
    }
  })
})
