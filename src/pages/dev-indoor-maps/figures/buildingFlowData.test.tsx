import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureTargets, readStatsLink } from '../campusStatsLink'
import type { StatProfile } from '../campusStatsTypes'
import { distanceClasses, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import BuildingFlows from './BuildingFlows'
import { buildingFlows } from './buildingFlowData'

for (const target of figureTargets) {
  it.each(['walk', 'nosteps'] as const)(
    `counts each room with a ${target} in another building once (%s)`,
    (profile) => {
      const { rooms } = spreadOf(stats.field(target, profile))
      const { measured, across, flows, largest } = buildingFlows(rooms)
      expect(measured).toBe(rooms.length)
      expect(across).toBe(rooms.filter(({ room, nearest }) => room.building !== nearest?.building).length)
      expect(flows.reduce((sum, pair) => sum + pair.value, 0)).toBe(across)
      expect(largest?.value).toBeGreaterThan(0)
      for (const pair of flows) {
        const matches = rooms.filter(
          ({ room, nearest }) => room.building === pair.from && nearest?.building === pair.to,
        )
        expect(pair.from).not.toBe(pair.to)
        expect(pair.value).toBe(matches.length)
        expect(pair.value).toBeLessThanOrEqual(largest!.value)
        expect(pair.furthest.metres).toBe(Math.max(...matches.map((r) => r.metres)))
        const walk = stats.nearest(pair.furthest.room, target, profile)?.[0]
        expect(walk?.place.key).toBe(pair.furthest.nearest.key)
        expect(walk?.metres).toBe(pair.furthest.metres)
      }
    },
  )
}

it('keeps directions distinct, skips unknown destinations and handles a wholly local set', () => {
  const { rooms } = spreadOf(stats.field('washroom', 'walk'))
  const local = rooms.find((r) => r.nearest?.building === r.room.building)!
  const away = rooms.find((r) => r.nearest?.building !== r.room.building)!
  expect(buildingFlows([local, { ...away, nearest: undefined }])).toMatchObject({ measured: 1, across: 0, flows: [] })
  const back = { ...away, room: away.nearest!, nearest: away.room }
  const result = buildingFlows([{ ...away, metres: 1 }, back, away])
  expect(result.flows).toHaveLength(2)
  expect(result.largest).toMatchObject({ value: 2, furthest: away })
})

it('the count buttons select the longest example for a pair and keep it in sync with the route profile', async () => {
  const render = (profile: StatProfile) => (
    <MemoryRouter>
      <BuildingFlows
        stats={stats}
        target="exit"
        profile={profile}
        spread={spreadOf(stats.field('exit', profile))}
        classes={distanceClasses(50, false)}
      />
    </MemoryRouter>
  )
  let view!: ReactTestRenderer
  await act(async () => {
    view = create(render('walk'))
  })
  try {
    const selected = () => view.root.findAllByType('button').filter((b) => b.props['aria-pressed'])
    const href = () => readStatsLink(new URL(view.root.findByType('a').props.href, 'https://example.org').searchParams)
    const compare = (profile: StatProfile) => {
      const { rooms } = spreadOf(stats.field('exit', profile))
      const matches = rooms.filter(({ room, nearest }) => room.building === '08' && nearest?.building === '09')
      expect(selected()).toHaveLength(1)
      expect(selected()[0].children).toEqual([String(matches.length)])
      const { key, storey } = matches[0].room
      expect(href()).toMatchObject({ profile, nearest: 'exit', from: { key, storey } })
      const report = view.root.findByType(FigureMenu).props.build()
      const controls = view.root.findByProps({ role: 'group' }).findAllByType('button')
      expect(report.series[0].points).toEqual(controls.map((button, i) => [i, Number(button.children[0])]))
    }
    const choice = view.root.findAllByType('button').find((b) => /from 08 .* to 09 /.test(b.props['aria-label']))!
    await act(async () => choice.props.onClick())
    compare('walk')
    await act(async () => view.update(render('nosteps')))
    compare('nosteps')
  } finally {
    await act(async () => view.unmount())
  }
})
