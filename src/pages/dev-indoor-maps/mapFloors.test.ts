import { describe, expect, it } from 'vitest'
import { city, fitCampus, original, pixel } from './alignment'
import campusGround from './campus-ground.json'
import entrances from './entrances.json'
import placement from './floor-placement.json'
import {
  exteriorCut,
  floorPaint,
  shellGround,
  shellVertices,
  storeyElevation,
  storeyRise,
  storeyName,
  storeysOf,
  terrainOffset,
  venueFrame,
} from './mapFloors'
import { sportStop } from './sportCentre'
import { turnsAlong, readShape, type WorkerPath } from './tripShape'

const metres = ([a, b]: number[], [c, d]: number[]) =>
  Math.hypot((a - c) * 111320 * Math.cos((b * Math.PI) / 180), (b - d) * 111320)
const fit = fitCampus(original)

describe('floors on the map', () => {
  it('keeps the same depth order for overlapping materials in daylight and dark appearance', () => {
    // Material pairs sharing a plane across the ten levels, including
    // optional doors and vestibules. The first colour covers each other
    // colour in its group, e.g. a wall covers the end of a door.
    const overlaps = [
      [0xa3a3a0, 0xa8bab0, 0xcecfd0, 0xd9af69, 0xa0c4cd, 0x85abca, 0x84abcb, 0xcdcecf, 0x83b9eb, 0xab9dc9, 0xdab069],
      [0xdeded9, 0x83b9eb, 0xbdd5c9, 0xf1f2f4, 0xc8ded2, 0x9ecbf1],
      [0xdab069, 0xcecfd0, 0x84abcb],
      [0xcecfd0, 0x84abcb, 0x83b9eb],
      [0xab9eca, 0x84abcb],
      [0x9f90c4, 0x84abcb],
      [0xa0c5ce, 0x84abcb],
      [0xdabb7e, 0x84abcb],
      [0x89b9a3, 0x84abcb],
      [0xcdcecf, 0x85abca],
      [0xb8ced7, 0xaac3ce],
      [0xf1f2f4, 0x9ecbf1],
      [0xbba9e6, 0x9ecbf1],
      [0xc9b9ed, 0xffce7c],
    ]
    const rows = [0xd39545, 0xd49b50, 0xd5a159, 0xd6a661, 0xd7ab69, 0xd8b070, 0xd9b576]
    for (const materials of [...overlaps, rows]) {
      const rgb = new Uint8Array(materials.flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255]))
      const { depthOrder } = floorPaint(rgb, false)
      expect(floorPaint(rgb, true).depthOrder).toEqual(depthOrder)
      for (let i = 1; i < materials.length; i++) {
        if (materials === rows) expect(depthOrder[i - 1]).not.toBe(depthOrder[i])
        else expect(depthOrder[0]).toBeGreaterThan(depthOrder[i])
      }
    }
  })

  it('keeps the cut at the fitted slab of the drawn floor in each venue', () => {
    const base = 761.26
    for (const [floor, height] of [
      ['1', 0],
      ['2', 4.4],
      ['3', 7.4],
      ['4', 10.4],
    ] as const) {
      const cut = exteriorCut(floor, base)!
      expect(cut).toBeGreaterThan(base + height)
      expect(cut).toBeLessThan(base + height + 0.01)
    }
    for (const floor of ['11-2', '14-1', '14-2', '14-3'] as const) {
      expect(exteriorCut(floor, base)).toBeCloseTo(storeyElevation(floor), 1)
    }
    // The buildings with a basement are cut at Floor 1 round it.
    expect(exteriorCut('B', base)).toBe(exteriorCut('1', base))
    expect(exteriorCut(undefined)).toBeUndefined()
  })

  it('puts the indexed visitor shell over the same floor coordinates, preserving terraces and colours', () => {
    const frame = venueFrame('main', fit)
    const drawing = {
      positions: new Float32Array([40, 0, -20, 40, 7, -20, 41, 10.5, -20]),
      indices: new Uint32Array([2, 0, 1]),
      colors: new Uint8Array([12, 34, 56, 78, 90, 111, 120, 150, 180]),
      labels: [],
    }
    const ground = { base: 761.1, foot: 755 }
    const light = shellVertices(drawing, frame, false, ground)
    const dark = shellVertices(drawing, frame, true, ground)
    expect(light).toHaveLength(18)
    for (const [i, x, height] of [
      [0, 41, ground.base + 10.5],
      [6, 40, ground.foot],
      [12, 40, ground.base + 7],
    ]) {
      const placed = new Float32Array(frame.put(x, -20, height))
      expect(light.slice(i, i + 3)).toEqual(placed)
      expect(dark.slice(i, i + 3)).toEqual(placed)
    }
    expect([...light.slice(3, 6)].map((c) => Math.round(c * 255))).toEqual([120, 150, 180])
    expect(dark.slice(3, 6)).not.toEqual(light.slice(3, 6))
    expect(drawing.colors[0]).toBe(12)
  })

  it('anchors the shell to the DEM at fitted doors and extends walls below the low side of the slope', () => {
    const frame = venueFrame('main', fit)
    const drawing = {
      positions: new Float32Array([40, 0, -20, 40, 7, -20, -30, 0, 90, -30, 7, 90]),
      indices: new Uint32Array([0, 1, 2, 1, 2, 3]),
      colors: new Uint8Array(12),
      labels: [],
    }
    const at = (x: number, z: number) => frame.at(x, z).join()
    const heights = new Map([
      [at(40, -20), 757],
      [at(-30, 90), 766],
    ])
    const doors = entrances.candidates.filter((d) => d.indoorDoor !== null)
    doors.forEach((d, i) => heights.set(at(d.x, d.z), [761, 762, 770][i] + d.height))
    const read = () => shellGround(drawing, frame, (point) => heights.get(point.join()) ?? null)
    const ground = read()
    expect(ground).toEqual({ base: 762, foot: 755 })
    const mesh = shellVertices(drawing, frame, false, ground)
    expect(mesh[8] / frame.metre).toBeCloseTo(769)
    expect(mesh[8]).toBe(mesh[32])
    heights.delete(at(40, -20))
    expect(read()).toBeUndefined()
    heights.set(at(40, -20), 0)
    expect(read()).toBeUndefined()
    heights.set(at(doors[0].x, doors[0].z), 0)
    expect(read()).toBeUndefined()
    const fallback = shellVertices(drawing, frame, false)
    expect(fallback[8] / frame.metre).toBeCloseTo(campusGround.floor1 + 7)
    expect(fallback[2] / frame.metre).toBeLessThan(757)
  })

  it('keeps exteriors and floors together on a flat map until elevation tiles arrive', () => {
    expect(terrainOffset('main', 0)).toBe(-campusGround.floor1)
    expect(terrainOffset('11', 0)).toBe(-storeyElevation('11-1'))
    expect(terrainOffset('14', 0)).toBe(-storeyElevation('14-2'))
    for (const centre of [757, 761, 770]) expect(terrainOffset('main', centre)).toBe(0)
  })

  it('keeps the camera aimed at the drawn landing before and after elevation arrives', () => {
    expect(storeyRise('3', 0)).toBeCloseTo(storeyElevation('3') - campusGround.floor1)
    expect(storeyRise('3', 761.2)).toBeCloseTo(storeyElevation('3') - 761.2)
    expect(storeyRise('B', 0)).toBeLessThan(0)
    expect(storeyRise('11-1', 0)).toBe(0)
    expect(storeyRise('14-2', 0)).toBe(0)
  })

  it('puts the main building where the City alignment does, to the centimetre', () => {
    const frame = venueFrame('main', fit)
    for (const [x, z] of [
      [0, 0],
      [74.3, -108.7],
      [-77.1, 128.6],
    ])
      expect(metres(frame.at(x, z), fit.forward(pixel(x, z)))).toBeLessThan(0.01)
    // What is drawn and what is located come from one frame.
    const [x, y] = frame.put(40, -20, 0)
    const [u, v] = frame.locate(frame.at(40, -20), 0)
    expect(Math.hypot(x - u, y - v) / frame.metre).toBeLessThan(0.01)
    expect(city.geometry.coordinates[0].length).toBeGreaterThan(100)
  })

  it('turns the visitor buildings onto their outlines without stretching them', () => {
    const sport = venueFrame('14', fit)
    // The west entrance was placed on the map before the floors were.
    expect(metres(sport.at(-15.2, 63.5), sportStop.coordinate)).toBeLessThan(1)
    expect(metres(sport.at(0, 0), sport.at(30, 40))).toBeCloseTo(50, 0)
    for (const { overlap, nextTurn } of Object.values(placement.facilities)) {
      expect(overlap).toBeGreaterThan(0.95)
      expect(overlap - nextTurn).toBeGreaterThan(0.1)
    }
  })

  it('stacks each building from its lowest floor', () => {
    expect(storeysOf('main', ['B', '1', '2', '3', '4'])).toEqual(['4', '3', '2', '1', 'B'])
    expect(storeysOf('14', [])).toEqual(['14-3', '14-2', '14-1'])
    for (const venue of ['main', '14', '11'] as const) {
      const heights = storeysOf(venue, ['B', '1', '2', '3', '4']).map(storeyElevation)
      expect(heights).toEqual([...heights].sort((a, b) => b - a))
    }
    expect([storeyName('B'), storeyName('14-2'), storeyName('11-2')]).toEqual(['Basement', 'Main level', 'Level 2'])
  })
})

describe('a trip on its floors', () => {
  const feet = (x: number, y: number, z = 0): [number, number, number] => [x / 0.3048, y / 0.3048, z / 0.3048]
  // Ten metres east, ten north, a lift, then ten more north on Floor 2.
  const path: WorkerPath = {
    nodes: [311, 311, 694, 694].map((levelId) => ({ levelId, building: '10' })),
    edges: [
      { kind: 'walk', pointsFeet: [feet(0, 0), feet(10, 0), feet(10, 10)] },
      { kind: 'elevator', pointsFeet: [feet(10, 10), feet(10, 10, 5.4)] },
      { kind: 'walk', pointsFeet: [feet(10, 10, 5.4), feet(10, 20, 5.4)] },
    ],
  }
  const line: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, -10],
    [10, -10],
    [10, -20],
  ]
  const steps = [
    { floor: '1' as const, message: 'Start on the hallway pathway near A' },
    { floor: '1' as const, message: 'Turn left' },
    { floor: '2' as const, message: 'Take the lift up 5.4 m to Floor 2.' },
    { floor: '2' as const, message: 'Head straight' },
  ]

  it('splits the line at the lift and gives each step its own stretch', () => {
    const shape = readShape(path, { line, steps })!
    expect(shape.floors.map((f) => [f.storey, f.points.length])).toEqual([
      ['1', 3],
      ['2', 2],
    ])
    expect(shape.steps.map((s) => s?.points.map(([x, z]) => [x, z]))).toEqual([
      [
        [0, 0],
        [10, 0],
      ],
      [
        [10, 0],
        [10, -10],
      ],
      [
        [10, 0],
        [10, -10],
      ],
      [
        [10, -10],
        [10, -20],
      ],
    ])
  })

  it('gives a step the whole floor when its words and the walk disagree', () => {
    const other = steps.map((s) => (s.message === 'Turn left' ? { ...s, message: 'Turn right' } : s))
    expect(readShape(path, { line, steps: other })!.steps[1]!.points).toHaveLength(3)
  })

  it('places a turn told at a short end by the length of each step, never by a guess', () => {
    // The visitor also tells the last corner of a side passage, whose own legs are too short to be a heading.
    const short: WorkerPath = {
      nodes: [311, 311].map((levelId) => ({ levelId, building: '10' })),
      edges: [{ kind: 'walk', pointsFeet: [feet(0, 0), feet(10, 0), feet(10, 5), feet(8.5, 5), feet(8.5, 6.6)] }],
    }
    // Drawn 0.1% short of the ground, as the visitor's floors are.
    const drawn = [
      [0, 0],
      [10, 0],
      [10, -5],
      [8.5, -5],
      [8.5, -6.6],
    ].map(([x, z]): [number, number] => [x * 0.999, z * 0.999])
    const told = [10, 5, 3.1, 0].map((metres, i) => ({
      floor: '1' as const,
      message: ['Start near A', 'Turn left', 'Turn left', 'Arrive at B'][i],
      metres,
    }))
    const sizes = (steps: { floor: '1'; message: string; metres?: number }[]) =>
      readShape(short, { line: drawn, steps })!.steps.map((s) => s!.points.length)
    expect(sizes(told)).toEqual([2, 2, 3, 2])
    // A length that ends between corners, a missing one and a wrong total each leave the whole floor.
    expect(sizes(told.map((s, i) => ({ ...s, metres: s.metres + [1, -1, 0, 0][i] })))).toEqual([5, 5, 5, 5])
    expect(sizes(told.map((s, i) => (i === 1 ? { ...s, metres: undefined } : s)))).toEqual([5, 5, 5, 5])
    expect(sizes(told.map((s, i) => (i === 2 ? { ...s, metres: 4 } : s)))).toEqual([5, 5, 5, 5])
  })

  it('ends on the floor a lift reaches when the room is right there', () => {
    const last = { floor: '2' as const, message: 'Arrive on the hallway pathway near B' }
    const up: WorkerPath = { nodes: path.nodes.slice(0, 3), edges: path.edges.slice(0, 2) }
    const shape = readShape(up, { line: line.slice(0, 4), steps: [...steps.slice(0, 3), last] })!
    expect(shape.floors.map((f) => [f.storey, f.points.length])).toEqual([
      ['1', 3],
      ['2', 1],
    ])
    expect(shape.steps[3]).toMatchObject({ storey: '2', points: [[10, -10, expect.any(Number)]] })
    expect(shape.steps[1]!.points).toHaveLength(2)
    // The other way, the trip starts in the lift.
    const down: WorkerPath = {
      nodes: [...up.nodes].reverse(),
      edges: [...up.edges].reverse().map((e) => ({ ...e, pointsFeet: [...e.pointsFeet].reverse() })),
    }
    const back = readShape(down, { line: line.slice(0, 4).reverse(), steps: [{ ...steps[2] }, { ...steps[0] }] })!
    expect(back.floors.map((f) => f.storey)).toEqual(['2', '1'])
  })

  it('refuses a path that is not the one shown', () => {
    expect(readShape(path, { line: line.slice(1), steps })).toBeUndefined()
  })

  it('counts a chamfered corner as one turn and ignores a jog', () => {
    expect(
      turnsAlong([
        [0, 0, 0],
        [10, 0, 0],
        [12, -2, 0],
        [12, -12, 0],
      ]).map((t) => Math.round(t.degrees)),
    ).toEqual([90])
    expect(
      turnsAlong([
        [0, 0, 0],
        [10, 0, 0],
        [10.3, -1, 0],
        [20, -1, 0],
      ]),
    ).toEqual([])
  })
})
