import { describe, expect, it } from 'vitest'
import type { StatsPacket } from './campusStats'
import type { Journey } from './campusJourney'
import { plainJourney } from './plainJourney'
import { facingFrom, plainSteps, type Said } from './plainSteps'
import { plainWalk } from './plainWalk'
import { stepMap, type Spot } from './stepMap'
import type { XY } from './walking'

/** One floor: hallway lines as chains of points, 3 m wide floor along each, and any lifts on it. */
function hallways(chains: Spot[][], lifts: Spot[] = []) {
  const nodes: Spot[] = []
  const at = ([x, z]: Spot) => {
    const known = nodes.findIndex((n) => n[0] === x && n[1] === z)
    return known < 0 ? nodes.push([x, z]) - 1 : known
  }
  const edges = chains.flatMap((chain) => chain.slice(1).map((p, i) => [at(chain[i]), at(p)]))
  const change = (values: number[]) => values.map((v, i) => Math.round(v) - Math.round(i ? values[i - 1] : 0))
  // The floor is one outline round everything, as a union would be: a wall between two pieces would block a look.
  const packet = {
    storeys: ['1'],
    nodes: {
      storey: nodes.map(() => 0),
      x: change(nodes.map((n) => n[0] * 1000)),
      z: change(nodes.map((n) => n[1] * 1000)),
    },
    edges: {
      from: change(edges.map((e) => e[0])),
      to: edges.map(([a, b]) => b - a),
      length: edges.map(([a, b]) => Math.hypot(nodes[a][0] - nodes[b][0], nodes[a][1] - nodes[b][1]) * 1000),
      kind: edges.map(() => 0),
    },
    targets: { lift: lifts.map((spot) => [...Array(7), [at(spot)]]), stairs: [], washroom: [] },
    open: [[]],
  }
  return {
    open(outline: Spot[]) {
      const flat = outline.flatMap((p, i) => [0, 1].map((k) => Math.round((p[k] - (i ? outline[i - 1][k] : 0)) * 100)))
      packet.open = [[flat]] as never
      return stepMap(packet as unknown as StatsPacket)
    },
  }
}
const length = (points: readonly Spot[]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0)
const step = (message: string, ...points: Spot[]): Said => ({ message, metres: length(points), floor: '1', points })
const words = (steps: { message: string }[]) => steps.map((s) => s.message)

// A hallway east for 20 m, bending 35 degrees north and 40 more 7 m on: the one by the Pride Centre.
const bend: Spot[] = [
  [0, 0],
  [20, 0],
  [25.73, -4.02],
  [30.91, -23.34],
]
const bent = [
  step('Start near 06-350', bend[0], bend[1]),
  step('Bear left', bend[1], bend[2]),
  step('Bear left', bend[2], bend[3]),
  step('Arrive on the hallway pathway near 06-370', bend[3]),
]
const round: Spot[] = [
  [-1, 1.5],
  [20.5, 1.5],
  [27, -3.2],
  [32.6, -24],
  [29.7, -24.8],
  [24.4, -4.9],
  [19.5, -1.5],
  [-1, -1.5],
]

/** An outdoor line from metres east and north of the campus. */
const outdoors = (...points: [number, number][]) => ({
  points: points.map(([x, y]): XY => [-122.8 + x / 65_700, 53.89 + y / 111_300]),
  levels: [],
})

describe('plain steps', () => {
  it('says nothing where a hallway bends by itself', () => {
    const plain = plainSteps(bent, hallways([bend]).open(round))
    expect(words(plain)).toEqual(['Leave 06-350', 'Arrive at 06-370'])
    expect(plain[0].from).toEqual([0, 1, 2])
    expect(plain[0].metres).toBeCloseTo(length(bend), 3)
    expect(plain[0].points).toEqual(bend)
  })

  it('says the turn where the hallway also goes on, once', () => {
    // The first bend has a hallway going straight on.
    const on: Spot = [40, 0]
    const fork = [...round.slice(0, 1), [41, 1.5], [41, -1.5], [24.5, -1.5], ...round.slice(2)] as Spot[]
    expect(words(plainSteps(bent, hallways([bend, [bend[1], on]]).open(fork)))).toEqual([
      'Leave 06-350',
      'Bear left',
      'Arrive at 06-370',
    ])
  })

  it('tells the hallway’s own corner before it, and which side the door is on', () => {
    const line: Spot[] = [
      [0, 0],
      [15, 0],
      [15, 12],
      [14, 12],
    ]
    const steps = [
      step('Start near 04-100', line[0], line[1]),
      step('Turn right', line[1], line[2]),
      step('Turn right', line[2], line[3]),
      step('Arrive on the hallway pathway near 04-120', line[3]),
    ]
    const floor: Spot[] = [
      [-1, -1.5],
      [16.5, -1.5],
      [16.5, 14],
      [13.5, 14],
      [13.5, 1.5],
      [-1, 1.5],
    ]
    expect(words(plainSteps(steps, hallways([line]).open(floor)))).toEqual([
      'Leave 04-100, then the hallway turns right',
      'Arrive at 04-120, on the right',
    ])
  })

  it('keeps a known crossing number in a turn on the indoor side of the door', () => {
    const line: Spot[] = [
      [0, 0],
      [0, -20],
    ]
    const map = hallways([line]).open([
      [-1.5, 1],
      [1.5, 1],
      [1.5, -21],
      [-1.5, -21],
    ])
    const steps = [step('Head straight', line[0], line[1])]
    const turn = (door?: string) =>
      words(
        plainSteps(steps, map, undefined, {
          before: { by: 'door', heading: 0, door },
          after: { by: 'door', heading: 90, door: '08-156' },
        }),
      )[0]
    expect(turn('10-1300')).toBe('Turn left after door 10-1300, then follow the hallway to door 08-156')
    expect(turn()).toBe('Turn left after the door, then follow the hallway to door 08-156')
  })

  it('passes lifts and stairs on word for word and turns out of a lift by the way its doors open', () => {
    const line: Spot[] = [
      [0, 0],
      [0, -20],
    ]
    const steps = [
      step('Take the lift down 4.4 m to Floor 1.', line[0], line[0]),
      step('Head straight', line[0], line[1]),
      step('Take 6 steps up 1 m on Floor 1.', line[1], [0, -22]),
      step('Head straight', [0, -22], [0, -40]),
      step('Arrive on the hallway pathway near 08-155', [0, -40]),
    ]
    const map = hallways([[...line, [0, -22], [0, -40]]], [line[0]]).open([
      [-1.5, 1],
      [1.5, 1],
      [1.5, -41],
      [-1.5, -41],
    ])
    const facing = facingFrom([{ floors: ['1'], at: [0, 0], out: [1, 0] }])
    const plain = plainSteps(steps, map, facing)
    expect(words(plain)).toEqual([
      'Take the lift down 4.4 m to Floor 1.',
      'Leave the lift and turn left',
      'Take 6 steps up 1 m on Floor 1.',
      'Go straight ahead',
      'Arrive at 08-155',
    ])
    expect(plain[2]).toMatchObject({ metres: steps[2].metres, points: steps[2].points })
    // Without the doors' own direction no turn is made up.
    expect(words(plainSteps(steps, map, () => undefined))[1]).toBe('Leave the lift')
  })

  it('keeps a trip’s places in step, and the visitor’s words where a line does not fit', () => {
    const map = hallways([bend]).open(round)
    const leg = {} as never
    const line = (points: readonly Spot[]) => ({
      storey: '1' as const,
      points: points.map(([x, z]): [number, number, number] => [x, z, 0]),
    })
    const shown: (number | undefined)[] = []
    const door = outdoors([0, 0], [0, 10])
    const walk = outdoors([0, 10], [0, 40])
    const journey = {
      metres: 60,
      warnings: [],
      steps: [
        ...bent.map(({ points: _, ...s }, index) => ({ ...s, indoor: { leg, index } })),
        { message: 'Exit 06', metres: 5, crossing: { direction: 'Exit', room: '06-370', floor: '1', building: '06' } },
        { message: 'Follow Library · north walk · 30 m', metres: 30 },
      ],
      overview: { doors: [{ index: 3 }], sections: { 4: door, 5: walk } },
      floors: { steps: [...bent.map((s) => line(s.points)), undefined, undefined], stretches: [], thresholds: [] },
      show: (i?: number) => shown.push(i),
    } as unknown as Journey & Parameters<typeof plainJourney>[0]
    const plain = plainJourney(journey, map)
    expect(words(plain.steps)).toEqual(['Leave 06-350', 'Exit 06', 'Follow Library north walk'])
    expect(plain.floors.steps[0]!.points).toHaveLength(4)
    expect(plain.overview).toMatchObject({ doors: [{ index: 0 }], sections: { 1: door, 2: walk } })
    plain.show(2)
    expect(shown).toEqual([5])

    const apart = { ...journey, floors: { ...journey.floors, steps: journey.floors.steps.map(() => line(bend)) } }
    expect(words(plainJourney(apart, map).steps).slice(0, 4)).toEqual(words(bent))
  })

  it('turns outdoors only where paths meet, whatever the pieces are called', () => {
    // East, north at a fork, then a bend with no other path.
    const pieces = [
      { message: 'Follow Trail 10 · 40 m', metres: 40, line: outdoors([0, 0], [40, 0]) },
      { message: 'Follow Trail 14 · 30 m', metres: 30, line: outdoors([40, 0], [40, 30]) },
      { message: 'Follow Library · north walk · 60 m', metres: 60, line: outdoors([40, 30], [100, 30]) },
    ]
    const fork = pieces[1].line.points[0]
    const plain = plainWalk(pieces, [fork], outdoors([0, -10], [0, 0]), 'door 08-156')
    expect(plain.map((s) => [s.message, Math.round(s.metres), s.from])).toEqual([
      ['Turn right and follow the path', 40, [0]],
      ['Turn left onto Library north walk to door 08-156', 90, [1, 2]],
    ])
    expect(plain[1].line.points).toHaveLength(3)
  })
})
