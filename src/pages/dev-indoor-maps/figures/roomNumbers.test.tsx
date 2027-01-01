import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { readStatsLink } from '../campusStatsLink'
import { distanceClasses, roomId, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import { venueOf } from '../mapFloors'
import RoomNumbers from './RoomNumbers'
import { roomNumbers } from './roomNumbersData'

vi.mock('@/components/ui/styled-select', async () => ({
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

it('accounts for each main building room exactly once and follows its mapped floor', () => {
  const { prefixes, initial, otherFloor } = roomNumbers(stats.rooms)
  const main = stats.rooms.filter((room) => venueOf(room.storey) === 'main')
  const matches = prefixes.flatMap((p) => p.flows.flatMap((f) => f.matches))
  expect(matches.map((r) => r.id).sort()).toEqual(main.map(roomId).sort())
  expect(initial.first).toBe('3')
  expect(initial.floors).toEqual(['4', '3', '2', '1'])
  for (const { first, flows } of prefixes) {
    for (const { from, to, value } of flows) {
      expect(value).toBe(main.filter((r) => r.number?.startsWith(from.slice(0, -1)) && r.storey === to).length)
      expect(from).toBe(from.slice(0, 3) + first + '…')
    }
  }
  expect(matches.some((r) => r.number === '04-213,214')).toBe(true)
  expect(otherFloor(matches.find((r) => r.number === '03-3004')!)).toMatchObject({
    number: '10-3004',
    room: { storey: '3' },
  })
})

it('keeps leading zeros and distinguishes the same key on two floors, without exposing names', () => {
  const sample = { ...stats.rooms[0], name: 'Private', number: '03-002A' }
  const { options, initial } = roomNumbers([
    { ...sample, storey: '1' },
    { ...sample, storey: '2' },
  ])
  expect(initial.first).toBe('0')
  expect(initial.flows).toHaveLength(2)
  expect(new Set(options.map((o) => o.value)).size).toBe(2)
  expect(options.map((o) => o.label)).toEqual(['03-002A · Floor 1', '03-002A · Floor 2'])
  expect(roomNumbers([{ ...sample, number: undefined }]).initial).toBeUndefined()
})

it('selects a contrasting pair without treating a missing walk as a zero', () => {
  const { rooms } = spreadOf(stats.field('washroom', 'walk'))
  const { initial, otherFloor, example } = roomNumbers(stats.rooms, rooms)
  const selected = example(initial.entries)
  const comparison = otherFloor(selected)
  expect([selected.number, comparison.number]).toEqual(['06-390', '09-390'])
  expect(Math.abs(comparison.walk!.metres - selected.walk!.metres)).toBeCloseTo(70.6, 1)
})

it('keeps the chosen band, room, report and map link together when the walk changes', async () => {
  const rooms = stats.rooms.filter((r) => ['03-002', '10-B508', '07-312', '08-312'].includes(r.number ?? ''))
  const render = (exit = false) => {
    const target = exit ? 'exit' : 'washroom'
    const profile = exit ? 'nosteps' : 'walk'
    return (
      <MemoryRouter>
        <RoomNumbers
          stats={{ ...stats, rooms }}
          classes={distanceClasses(70, false)}
          spread={spreadOf(stats.field(target, profile))}
          target={target}
          profile={profile}
        />
      </MemoryRouter>
    )
  }
  let view!: ReactTestRenderer
  await act(async () => {
    view = create(render())
  })
  try {
    const href = () => readStatsLink(new URL(view.root.findByType('a').props.href, 'https://example.org').searchParams)
    const report = () => view.root.findByType(FigureMenu).props.build()
    const buttons = () => view.root.findAllByType('button')
    expect(report().options.categories).toEqual(['07-3… · Floor 1', '08-3… · Floor 3'])
    await act(async () =>
      buttons()
        .find((b) => b.props['aria-label']?.startsWith('08-3'))!
        .props.onClick(),
    )
    expect(href().from).toMatchObject({ key: rooms.find((r) => r.number === '08-312')!.key, storey: '3' })
    await act(async () =>
      buttons()
        .find((b) => b.children.includes('07-312'))!
        .props.onClick(),
    )
    expect(href().from).toMatchObject({ key: rooms.find((r) => r.number === '07-312')!.key, storey: '1' })
    await act(async () =>
      buttons()
        .find((b) => b.children[0] === '0')!
        .props.onClick(),
    )
    expect(report().options.categories).toEqual(['03-0… · Floor 1'])
    const basement = rooms.find((r) => r.number === '10-B508')!
    await act(async () => view.root.findByType('select').props.onChange({ target: { value: roomId(basement) } }))
    expect(href()).toMatchObject({ nearest: 'washroom', from: { key: basement.key, storey: 'B' } })
    expect(view.root.findByType('a').children).toContain('Show room on map')
    await act(async () => view.update(render(true)))
    expect(href()).toMatchObject({ profile: 'nosteps', nearest: 'exit', from: { key: basement.key, storey: 'B' } })
    expect(view.root.findByType('a').children).toContain('Show walk on map')
  } finally {
    await act(async () => view.unmount())
  }
})
