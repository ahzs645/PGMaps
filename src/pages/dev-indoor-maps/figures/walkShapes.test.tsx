import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { FigureMenu } from '@/components/FigureMenu'
import { figureArtwork } from '@/lib/reportFigure'
import { readStatsLink } from '../campusStatsLink'
import { distanceClasses, roomId, spreadOf } from '../campusStatsView'
import { stats } from './campus.testing'
import { WalkDiagram } from './WalkDiagram'
import WalkShapes from './WalkShapes'
import { walkExamples, walkFrame } from './walkShapesData'

vi.mock('@/components/ui/styled-select', async () => ({
  StyledSelect: (await import('@/components/ui/styledSelectTestDouble')).StyledSelectTestDouble,
}))

it('fits all floors without rotating or including elevation in the plan width', () => {
  expect(walkFrame([])).toBeUndefined()
  const frame = walkFrame([
    {
      storey: '2',
      points: [
        [2, -10, 0],
        [4, -10, 0],
      ],
    },
    {
      storey: '1',
      points: [
        [4, -10, 25],
        [5, 4, 25],
      ],
    },
  ])
  expect(frame).toMatchObject({ start: [2, -10, 0], end: [5, 4, 25], x: 3.5, z: -3, metresAcross: 20 })
})

it.each([
  ['washroom', 'walk'],
  ['washroom', 'nosteps'],
  ['exit', 'walk'],
  ['exit', 'nosteps'],
] as const)('draws the mapped walks at the selected ranks for %s / %s', (target, profile) => {
  const { rooms } = spreadOf(stats.field(target, profile))
  const nearest = vi.fn(stats.nearest)
  const examples = walkExamples({ nearest }, rooms, target, profile)
  expect(nearest).toHaveBeenCalledTimes(4)
  expect(examples).toHaveLength(4)
  for (const [i, rank] of [0.25, 0.5, 0.9, 1].entries()) {
    const { room, walk } = examples[i]
    const row = rooms[rooms.length - 1 - Math.round(rank * (rooms.length - 1))]
    expect(roomId(room)).toBe(roomId(row.room))
    expect(walk.metres).toBe(row.metres)
    expect(walk.place).toEqual(row.nearest)
    expect(walkFrame(walk.line)).toBeDefined()
  }
  expect(walkExamples(stats, [], target, profile)).toEqual([])
  expect(walkExamples(stats, rooms.slice(0, 1), target, profile)).toMatchObject([{ label: 'Longest' }])

  nearest.mockClear()
  const pair = walkExamples({ nearest }, rooms, target, profile, true)
  expect(nearest).toHaveBeenCalledTimes(2)
  expect(pair).toHaveLength(2)
  expect(pair[0].walk.metres.toFixed(1)).toBe(pair[1].walk.metres.toFixed(1))
  const spans = pair.map(({ walk, frame, straightMetres }) => {
    expect(walk.floors).toBe(0)
    const span = Math.hypot(frame.start[0] - frame.end[0], frame.start[1] - frame.end[1])
    expect(straightMetres).toBeCloseTo(span)
    return span
  })
  const groups = new Map<string, number[]>()
  for (const row of rooms) {
    if (row.straightMetres === undefined) continue
    const key = row.metres.toFixed(1)
    groups.set(key, [...(groups.get(key) ?? []), row.straightMetres])
  }
  const gaps = [...groups.values()].map((group) => Math.max(...group) - Math.min(...group))
  expect(spans[0] - spans[1]).toBeCloseTo(Math.max(...gaps))
  nearest.mockClear()
  expect(walkExamples({ nearest }, rooms.slice(0, 1), target, profile, true)).toEqual([])
  expect(nearest).not.toHaveBeenCalled()
})

it('keeps a common plan scale and links each example to that room under the active profile', async () => {
  const spread = spreadOf(stats.field('exit', 'nosteps'))
  const classes = distanceClasses(spread.p90, true)
  let view!: ReactTestRenderer
  await act(async () => {
    view = create(
      <MemoryRouter>
        <WalkShapes stats={stats} spread={spread} classes={classes} target="exit" profile="nosteps" />
      </MemoryRouter>,
    )
  })
  const drawings = view.root.findAllByType(WalkDiagram)
  expect(new Set(drawings.map(({ props }) => props.metresAcross)).size).toBe(1)
  expect(view.root.findAllByProps({ 'data-graphkit': 'line' }).some((line) => line.props.strokeDasharray)).toBe(true)
  const choose = (value: string) =>
    act(async () => view.root.findByType('select').props.onChange({ target: { value } }))
  const switchView = (text: string) =>
    act(async () =>
      view.root
        .findAllByType('button')
        .find((b) => b.children.includes(text))!
        .props.onClick(),
    )
  await switchView('Same distance')
  const pair = view.root.findAllByType(WalkDiagram)
  expect(pair.map(({ props }) => props.turns.length)).toEqual([0, 5])
  expect(pair.every(({ props }) => props.chord)).toBe(true)
  expect(view.root.findAllByType('a')).toHaveLength(2)
  const pairedReport = view.root.findByType(FigureMenu).props.build()
  expect(pairedReport.panels).toHaveLength(2)
  expect(figureArtwork(pairedReport).svg).toContain('Straight line')
  await choose('14')
  expect(view.root.findAllByType('a')).toHaveLength(0)
  await switchView('Distance range')
  const links = view.root.findAllByType('a')
  expect(links).toHaveLength(4)
  const print = view.root.findByType(FigureMenu).props.build()
  expect(print).toMatchObject({ kind: 'grid', columns: 2, shareX: 'all', shareY: 'all' })
  expect(figureArtwork(print).svg).toContain('Northern Sport Centre')
  for (const [index, link] of links.entries()) {
    const address = readStatsLink(new URL(link.props.href, 'https://example.org').searchParams)
    expect(address).toMatchObject({ nearest: 'exit', profile: 'nosteps' })
    const room = stats.rooms.find((r) => r.storey === address.from?.storey && r.key === address.from.key)
    expect(room?.building).toBe('14')
    const walk = stats.nearest(room!, 'exit', 'nosteps', 1)![0]
    expect(view.root.findAllByType(WalkDiagram)[index].props.line).toEqual(walk.line)
    const panel = print.panels[index].figure
    expect(panel.series).toHaveLength(walk.line.length + 2)
    expect(panel.publication.aspect).toEqual({ mode: 'units', ratio: 1 })
  }
  // The Forestry Laboratory currently has no public walk to a way out avoiding the stairs.
  await choose('11')
  expect(view.root.findAllByType('a')).toHaveLength(0)
  await act(async () => view.unmount())
})
