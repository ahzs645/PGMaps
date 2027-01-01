import { describe, expect, it } from 'vitest'
import {
  arc,
  awayFrom,
  beam,
  between,
  covers,
  fromHall,
  gatesOf,
  hallFaces,
  limb,
  raisedWalls,
  seatsOf,
  toHall,
  type Face,
  type Hall,
} from './hallFrames'
import { eyeOf, hallCuts, hallRise, planOf, stands } from './hallMesh'
import { halls } from './indoorMaterials'
import { palette } from './indoorPalette'
import { storeyElevation, type Frame } from './mapFloors'
import { gatedFloors } from './gates'
import { seatedFloors } from './presentation'

const hall = (parts: Hall['parts'], more: Partial<Hall> = {}): Hall => ({
  id: 'test',
  name: 'Test hall',
  origin: [10, 20],
  along: [0, 1],
  across: [-1, 0],
  extent: [-5, 5, -3, 3],
  middle: [0, 0, 3],
  floors: { '1': 0 },
  parts,
  ...more,
})
const known = { what: 'A part', material: 'glulam', source: 'A test', sure: 'high' } as const
const heights = (faces: Face[]) => faces.flatMap(({ corners }) => corners.map((c) => c[2]))

it('shows on the map only the halls that stand on their floor, and not the ceilings of cut rooms', () => {
  const hanging = halls
    .filter((one) => !one.walkOnly && !one.shows)
    .flatMap((one) =>
      Object.entries(one.floors)
        .filter(([floor]) => /^[1-5]$/.test(floor) && !one.parts.some(({ shape }) => shape === 'raise'))
        .filter(([floor, shift]) => {
          const faces = hallFaces(one, floor)
          return (
            faces.length &&
            !stands(faces, one.foot?.[floor] ?? storeyElevation(floor as '1') - storeyElevation('1') - shift)
          )
        })
        .map(([floor]) => `${one.id} ${floor}`),
    )
  expect(hanging).toMatchInlineSnapshot(`
    [
      "ceiling-walk-07 1",
      "ceiling-hall-07 1",
      "recess-07-cashier 1",
      "ceiling-hall-07-east 1",
      "ceiling-hall-07-west 1",
      "ceiling-walk-07-south 1",
      "ceiling-lounge-07 1",
      "ceiling-corridor-07 1",
      "ceiling-hall-07-band 1",
      "ceiling-06-2 2",
      "ceiling-06-3 3",
    ]
  `)
})

describe('The parts of a hall', () => {
  it('move a place in proportion between the pairs beside it, and not past the last', () => {
    const pairs = [
      [0, 1],
      [2, 5],
      [4, 5],
    ]
    expect([-1, 0, 1, 2, 3, 9].map((at) => between(pairs, at))).toEqual([1, 1, 3, 5, 5, 5])
  })
  it('make a beam of six faces that look outwards', () => {
    const faces = beam([0, 0, 2], [4, 0, 2], [0.2, 0.6])
    expect(faces).toHaveLength(6)
    for (const { corners, normal } of faces) {
      const middle = [0, 1, 2].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / corners.length)
      const out = (middle[0] - 2) * normal[0] + middle[1] * normal[1] + (middle[2] - 2) * normal[2]
      expect(out).toBeGreaterThan(0)
    }
    const ends = heights(faces as Face[])
    expect(Math.min(...ends)).toBeCloseTo(1.7)
    expect(Math.max(...ends)).toBeCloseTo(2.3)
  })

  it('give a post its width across the hall', () => {
    const corners = beam([0, 0, 0], [0, 0, 3], [0.8, 0.3]).flatMap((face) => face.corners)
    expect(Math.max(...corners.map((c) => c[1]))).toBeCloseTo(0.4)
    expect(Math.max(...corners.map((c) => c[0]))).toBeCloseTo(0.15)
  })

  it('are repeated along the hall and on its other side', () => {
    const parts: Hall['parts'] = [
      {
        ...known,
        shape: 'beam',
        mirror: true,
        at: [0, 4],
        size: [0.2, 0.2],
        lines: [
          [
            [0, 2, 0],
            [0, 2, 3],
          ],
        ],
      },
    ]
    const faces = hallFaces(hall(parts), '1')
    expect(faces).toHaveLength(24)
    expect(new Set(faces.map((face) => face.inward[1]))).toEqual(new Set([1, -1]))
  })

  it('show a wall only from inside, on either side', () => {
    const parts: Hall['parts'] = [
      {
        ...known,
        shape: 'wall',
        mirror: true,
        line: [
          [-5, 3],
          [5, 3],
        ],
        from: 0,
        to: 4,
      },
    ]
    const faces = hallFaces(hall(parts), '1')
    expect(faces.map(({ oneSided, normal }) => [oneSided, normal[1]])).toEqual([
      [true, -1],
      [true, 1],
    ])
  })

  it('lay the courses of a pier level, and run the grain of a slender post up it', () => {
    const rise = (box: number[]) =>
      hallFaces(hall([{ ...known, shape: 'box', boxes: [box] }]), '1')
        .filter(({ normal }) => Math.abs(normal[2]) < 0.5)
        .map(({ corners, place }) =>
          [0, 1].filter((k) => {
            const spread = Math.max(...place.map((one) => one[k])) - Math.min(...place.map((one) => one[k]))
            return Math.abs(spread - (corners[1][2] - corners[0][2])) < 1e-9
          }),
        )
    expect(rise([0, 0.8, 0, 0.4, 0, 3])).toEqual([[1], [1], [1], [1]])
    expect(rise([0, 0.2, 0, 0.2, 0, 3])).toEqual([[0], [0], [0], [0]])
  })

  it('make a limb closed, with its faces outwards', () => {
    const faces = limb(
      [
        [0, 0, 0, 0.2, 0.4],
        [1, 0, 0, 0.2, 0.4],
      ],
      8,
    )
    expect(faces).toHaveLength(2 * 8 + 2)
    for (const { corners, normal } of faces) {
      const middle = [0, 1, 2].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / corners.length)
      expect((middle[0] - 0.5) * normal[0] + middle[1] * normal[1] + middle[2] * normal[2]).toBeGreaterThan(0)
    }
    expect(Math.max(...faces.flatMap(({ corners }) => corners.map((c) => c[1])))).toBeLessThan(0.11)
  })

  it('turn a figure the way it faces, with its pairs on both sides', () => {
    const leg = [
      [1, 0.5, 0, 0.1, 0.1],
      [1, 0.5, 1, 0.1, 0.1],
    ]
    const parts: Hall['parts'] = [
      { ...known, shape: 'figure', place: [2, 1, 0], facing: [0, 1], limbs: [], pairs: [leg] },
    ]
    const corners = hallFaces(hall(parts), '1').flatMap((face) => face.corners)
    expect(corners.every(([, u]) => Math.abs(u - 2) < 0.06)).toBe(true)
    expect(new Set(corners.map(([t]) => Math.round(t * 2) / 2))).toEqual(new Set([1.5, 2.5]))
  })

  it('make a block between two arcs, with its faces outwards', () => {
    const faces = arc([4, 5, -20, 10, 1, 2])
    // Ten pieces of three degrees, each with four sides, and the two ends.
    expect(faces).toHaveLength(10 * 4 + 2)
    for (const { corners, normal, place } of faces) {
      const [t, u, h] = [0, 1, 2].map((k) => corners.reduce((sum, c) => sum + c[k], 0) / corners.length)
      const angle = Math.atan2(u, t)
      const from = [t - 4.5 * Math.cos(angle), u - 4.5 * Math.sin(angle), h - 1.5]
      const about = Math.abs(normal[2]) + Math.abs(normal[0] * Math.cos(angle) + normal[1] * Math.sin(angle))
      // An end looks along the arc.
      if (about > 0.5) expect(from.reduce((sum, v, k) => sum + v * normal[k], 0)).toBeGreaterThan(0.4)
      else expect(Math.sign(normal[0] * -Math.sin(angle) + normal[1] * Math.cos(angle))).toBe(angle > -0.1 ? 1 : -1)
      expect(place.flat().every(Number.isFinite)).toBe(true)
    }
    // A sheet has no edges.
    expect(arc([4, 5, 0, 3, 1, 1]).every(({ normal }) => normal[2])).toBe(true)
  })

  it('stand on every seat, looking at the middle, or on the last of each row', () => {
    const seats = [
      [5, 1, -30, 30, 4],
      [6, 2, 0, 20, 2],
    ]
    const post = (seat: 'each' | 'end') =>
      hallFaces(hall([{ ...known, shape: 'box', seat, boxes: [[0.1, 0.3, 0.4, 0.5, 0, 1]] }], { seats }), '1')
    expect(post('each')).toHaveLength(6 * 6)
    expect(post('end')).toHaveLength(2 * 6)
    for (const { at, ahead } of seatsOf({ seats }))
      expect(at[0] * ahead[1] - at[1] * ahead[0], 'to the middle').toBeCloseTo(0)
    // It is ahead of the seat, on the side where the angle grows.
    const last = [22.5, 15].map((degrees) => (degrees * Math.PI) / 180)
    for (const { corners } of post('end'))
      for (const [t, u] of corners) {
        const row = Math.hypot(t, u) > 5 ? 1 : 0
        expect(Math.hypot(t, u)).toBeLessThan([5, 6][row])
        expect(Math.atan2(u, t)).toBeGreaterThan(last[row])
      }
  })

  it('leave what is outside their outline', () => {
    const round = hall([], {
      outline: [
        [0, 0],
        [4, 0],
        [0, 4],
      ],
    })
    const area = [0, 4, 0, 4]
    expect([covers(round, area, [1, 1]), covers(round, area, [3, 3]), covers(hall([]), area, [3, 3])]).toEqual([
      true,
      false,
      true,
    ])
  })

  it('know how far a place is from a railing', () => {
    const line = [
      [0, 0],
      [4, 0],
      [4, 3],
    ]
    expect(awayFrom(line, [2, 0.5])).toBeCloseTo(0.5)
    expect(awayFrom(line, [5, 2])).toBeCloseTo(1)
    expect(awayFrom(line, [-3, 4])).toBeCloseTo(5)
  })

  it('stay off a floor that does not have them', () => {
    const parts: Hall['parts'] = [{ ...known, shape: 'floor', floors: ['2'], areas: [[0, 1, 0, 1]], height: 0 }]
    expect(hallFaces(hall(parts), '1')).toHaveLength(0)
    expect(hallFaces(hall(parts), '2')).toHaveLength(1)
  })

  it('carry up the wall sides that look into the hall, and leave its openings', () => {
    const area = [-5, 5, -3, 3]
    const faces = raisedWalls(area, 2.4, [
      { a: [-5, 3.02], b: [0, 3.02], top: 0.6 },
      // The other side of the same wall, and one well inside.
      { a: [-5, 3.3], b: [0, 3.3], top: 0.6 },
      { a: [-1, 0], b: [1, 0], top: 0.6 },
      { a: [2, 3.02], b: [5, 3.02], top: 3 },
    ])
    expect(faces).toHaveLength(1)
    expect(faces[0].normal[1]).toBeCloseTo(-1)
    expect(faces[0].corners.map((c) => c[2])).toEqual([0.6, 0.6, 2.4, 2.4])
  })

  it('go from the plan to the hall and back', () => {
    for (const one of halls) {
      const [x, z] = fromHall(one, 3, -2)
      const [t, u] = toHall(one, x, z)
      expect(t).toBeCloseTo(3, 3)
      expect(u).toBeCloseTo(-2, 3)
    }
  })
})

describe('The view of a hall', () => {
  const one = hall([])
  it('rises only close by, at a tilt and with the hall in the middle', () => {
    expect(hallRise(one, [0, 0], 19.4, 0.6)).toBe(1)
    expect(hallRise(one, [0, 0], 18.8, 0.6)).toBe(0)
    expect(hallRise(one, [0, 0], 20, 0)).toBe(0)
    expect(hallRise(one, [0, 12], 20, 0.6)).toBe(0)
  })

  it('stays low, near or far, where it would stand between the viewer and the rooms', () => {
    expect(hallCuts({}, 764, 760, 12)).toEqual({ low: 764.62, top: 772.5 })
    const theatre = hallCuts({ mapTop: 5 }, 764, 760, 12)
    expect(theatre).toEqual({ low: 765, top: 765 })
    // Never lower than the walls that the floor is drawn with.
    expect(hallCuts({ mapTop: 1 }, 764, 760, 12).top).toBe(764.62)
    // The walls round the stage of the Canfor Theatre, and the one behind its back row.
    expect(halls.filter(({ mapTop }) => mapTop).map(({ id }) => id)).toEqual(['canfor-theatre', 'back-canfor-theatre'])
  })

  it('finds the camera from its projection', () => {
    // A camera at 3, 4, 10 that looks straight down.
    const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, -3, -4, 9, 10]
    eyeOf(m).forEach((v, k) => expect(v).toBeCloseTo([3, 4, 10][k]))
  })

  it('finds a place on the plan from the map', () => {
    const put = (x: number, z: number, h: number): [number, number, number] => [5 + 2 * x + z, 7 + x - 3 * z, h]
    const [x, y] = put(4, -6, 0)
    const [a, b] = planOf({ put } as Frame)(x, y)
    expect(a).toBeCloseTo(4)
    expect(b).toBeCloseTo(-6)
  })
})

const named = (id: string) => {
  const found = halls.find((one) => one.id === id)
  if (!found) throw Error(id)
  return found
}

describe('The halls of the campus', () => {
  it('have a source for every part, and only materials we have', () => {
    for (const { parts, swaps } of halls) {
      for (const part of parts) {
        expect(part.source.length, part.what).toBeGreaterThan(10)
        expect(['high', 'medium', 'low']).toContain(part.sure)
        for (const name of part.shape === 'sign' ? Object.values(part.paints) : [part.material])
          expect(palette, part.what).toHaveProperty(name)
      }
      for (const { materials } of swaps ?? [])
        for (const name of Object.entries(materials).flat()) expect(palette).toHaveProperty(name)
    }
  })

  it('name only floors of their own for the walk', () => {
    for (const hall of halls)
      for (const { what, walk } of hall.parts)
        for (const floor of walk ?? []) expect(Object.keys(hall.floors), what).toContain(floor)
  })

  it('stand on their own floors and end at their roofs', () => {
    const [garden, atrium] = halls
    for (const floor of ['1', '2']) {
      const all = heights(hallFaces(garden, floor))
      expect(Math.min(...all)).toBeCloseTo(0, 1)
      expect(Math.max(...all)).toBeLessThan(12.7)
    }
    for (const floor of ['2', '3', '4']) {
      const all = heights(hallFaces(atrium, floor))
      expect(Math.min(...all)).toBeCloseTo(4.4, 1)
      expect(Math.max(...all)).toBeLessThan(20)
    }
    const [commons, teaching] = ['student-commons', 'teaching-learning-atrium'].map((id) => named(id))
    for (const floor of ['1', '2']) {
      const all = heights(hallFaces(commons, floor))
      expect(Math.min(...all)).toBeCloseTo(0, 1)
      expect(Math.max(...all)).toBeLessThan(12.5)
    }
    for (const floor of ['1', '2', '3', '4']) {
      const all = heights(hallFaces(teaching, floor))
      expect(Math.min(...all)).toBeCloseTo(0, 1)
      expect(Math.max(...all)).toBeLessThan(16.6)
    }
  })

  it('put each floor of Buildings 09 and 10 on its drawing', () => {
    // The photographs put the floors 4.05 m apart.
    for (const [id, drawn] of [
      ['student-commons', [-1, 4.4]],
      ['teaching-learning-atrium', [1, 4.4, 7.4, 10.4]],
    ] as const)
      for (const [k, height] of drawn.entries())
        expect(named(id).floors[k + 1] + 4.05 * k, `${id} ${k + 1}`).toBeCloseTo(height, 2)
  })

  it('carry the roof of the Student Commons on four fans of three struts', () => {
    const struts = named('student-commons').parts.find(({ what }) => what.startsWith('Timber struts'))
    if (struts?.shape !== 'beam') throw Error('no struts')
    expect(struts.lines).toHaveLength(12)
    for (const [foot, head] of struts.lines) {
      // From the wall over the walkway, out over the hall and up to the roof.
      expect(foot[1]).toBeGreaterThan(-0.75)
      expect(head[1]).toBeLessThan(foot[1])
      expect(head[2]).toBeGreaterThan(9.8)
    }
  })

  it('leave the floor on show in sight', () => {
    // Solid parts over a floor are thin. Walls and glass over it are see-through, and furniture is low.
    for (const id of ['student-commons', 'teaching-learning-atrium'])
      for (const floor of Object.keys(named(id).floors))
        for (const { corners, cover, material, oneSided } of hallFaces(named(id), floor)) {
          const over = corners.map((c) => c[2] - 4.05 * (Number(floor) - 1))
          if (cover < 1 || oneSided || Math.min(...over) < 0.1 || Math.max(...over) < 3) continue
          const sides = corners.map((c, i) => Math.hypot(...c.map((v, k) => v - corners[(i + 1) % corners.length][k])))
          expect(Math.min(...sides), `${id} ${floor} ${material}`).toBeLessThan(0.85)
        }
  })

  it('draw the field house on its own floor', () => {
    const house = named('field-house')
    expect(Object.keys(house.floors)).toEqual(['14-1'])
    const all = heights(hallFaces(house, '14-1'))
    expect(Math.min(...all)).toBeCloseTo(0, 1)
  })

  it('stand the animals on their plinths', () => {
    const { parts } = named('teaching-learning-atrium')
    const figures = parts.filter(({ what }) => ['Polar bear', 'Musk ox', 'Moose calf'].includes(what))
    expect(figures).toHaveLength(3)
    for (const part of figures) {
      if (part.shape !== 'figure') continue
      const lowest = Math.min(...[...part.limbs, ...(part.pairs ?? [])].flat().map(([, , h]) => part.place[2] + h))
      expect(lowest, part.what).toBeGreaterThan(0.2)
      expect(lowest, part.what).toBeLessThan(0.6)
    }
  })

  it('seat the Canfor Theatre on its rows, clear of the aisles', () => {
    const theatre = halls.filter(({ id }) => id.endsWith('canfor-theatre'))
    const seated = theatre.filter(({ seats }) => seats)
    expect(seated.map(({ shows }) => shows)).toEqual([['seats', 'tablets'], ['seats'], ['tablets']])
    // The same seats, whichever way their tablets are.
    for (const one of seated) expect(one.seats).toEqual(seated[0].seats)
    const [{ seats = [] }] = seated
    expect(seats).toHaveLength(3 * 10)
    expect(seatsOf(seated[0])).toHaveLength(312)
    const steps = named('steps-canfor-theatre').parts.find(({ what }) => what.startsWith('Half steps'))
    if (steps?.shape !== 'arc') throw Error('no steps')
    for (const [r, h, from, to, count] of seats) {
      // Ten rows that go up by 0.41 m, 1.15 m apart.
      const row = Math.round((r - 8.13) / 1.15)
      expect(r).toBeCloseTo(8.13 + 1.15 * row, 2)
      expect(h).toBeCloseTo(5.027 + 0.41 * row, 2)
      // Seats are half a metre wide or a little more.
      const wide = (((to - from) / count) * Math.PI * r) / 180
      expect(wide).toBeGreaterThan(0.48)
      expect(wide).toBeLessThan(0.68)
      for (const [r0, r1, a0, a1] of steps.pieces)
        if (r1 > r - 0.4 && r0 < r + 0.4) expect(a1 <= from || a0 >= to, `row ${row + 1}`).toBe(true)
    }
  })

  it('have tables that leave room for whoever sits there, and are as large put away as open', () => {
    /** What the table of a seat on its own takes up: ahead of it, across and up. */
    const table = (id: string) => {
      const [part] = named(id).parts.filter(({ what }) => what.startsWith('Tables'))
      const corners = hallFaces({ ...named(id), seats: [[0, 0, 180, 180, 1]], parts: [part] }, '2').flatMap(
        ({ corners }) => corners,
      )
      return [0, 1, 2].map((k) => {
        const those = corners.map((corner) => corner[k])
        return [Math.min(...those), Math.max(...those)]
      })
    }
    const [ahead, across, up] = table('desks-canfor-theatre')
    // The cushion is 0.46 m up and its back a little behind the seat's own place.
    expect(up[0]).toBeGreaterThan(0.46 + 0.18)
    expect(ahead[0]).toBeGreaterThan(0.15)
    expect(across[1] - across[0]).toBeCloseTo(0.46, 2)
    const [along, thick, high] = table('tablets-canfor-theatre')
    expect(along[1] - along[0]).toBeCloseTo(across[1] - across[0], 2)
    expect(high[1] - high[0]).toBeCloseTo(ahead[1] - ahead[0], 2)
    // It hangs in the gap beside the cushion, which is 0.42 m wide.
    expect(Math.min(...thick.map(Math.abs))).toBeGreaterThan(0.21)
    expect(thick[1] - thick[0]).toBeLessThan(0.03)
  })

  it('have their folding gates on the floors that offer them, in halls of nothing else', () => {
    const gated = halls.filter((hall) => Object.keys(hall.floors).some((floor) => gatesOf(hall, floor).length))
    expect(new Set(gated.flatMap(({ floors }) => Object.keys(floors)))).toEqual(gatedFloors)
    for (const hall of gated) {
      expect(new Set(hall.parts.map(({ shape }) => shape))).toEqual(new Set(['gate']))
      const [shut, open] = [0, 1].map((far) => hallFaces(hall, '1', far))
      expect(open.map(({ material, corners }) => [material, corners.length])).toEqual(
        shut.map(({ material, corners }) => [material, corners.length]),
      )
      expect(open.map(({ corners }) => corners)).not.toEqual(shut.map(({ corners }) => corners))
    }
  })

  it('have their seats on the floors that offer them', () => {
    expect(new Set(halls.filter(({ seats }) => seats).flatMap(({ floors }) => Object.keys(floors)))).toEqual(
      seatedFloors,
    )
  })

  it('stay small', () => {
    // All 312 seats together come to twice as much as a hall.
    for (const one of halls)
      for (const floor of Object.keys(one.floors))
        expect(
          hallFaces(one, floor).reduce((sum, f) => sum + 3 * (f.corners.length - 2), 0),
          one.id,
        ).toBeLessThan(one.seats ? 60_000 : 30_000)
  })
})
