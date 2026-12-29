import { describe, expect, it } from 'vitest'
import { awayFrom, beam, fromHall, hallFaces, limb, raisedWalls, toHall, type Face, type Hall } from './hallFrames'
import { eyeOf, hallRise, planOf, stands } from './hallMesh'
import { halls } from './indoorMaterials'
import { palette } from './indoorPalette'
import { storeyElevation, type Frame } from './mapFloors'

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
  const hanging = halls.flatMap((one) =>
    Object.entries(one.floors)
      .filter(([floor]) => /^[1-5]$/.test(floor) && !one.parts.some(({ shape }) => shape === 'raise'))
      .filter(([floor, shift]) => {
        const faces = hallFaces(one, floor)
        return faces.length && !stands(faces, storeyElevation(floor as '1') - storeyElevation('1') - shift)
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
        expect(palette, part.what).toHaveProperty(part.material)
      }
      for (const { materials } of swaps ?? [])
        for (const name of Object.entries(materials).flat()) expect(palette).toHaveProperty(name)
    }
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

  it('stay small', () => {
    for (const one of halls)
      for (const floor of Object.keys(one.floors))
        expect(hallFaces(one, floor).reduce((sum, f) => sum + 3 * (f.corners.length - 2), 0)).toBeLessThan(30_000)
  })
})
