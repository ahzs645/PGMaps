import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { fitCampus, original } from './alignment'
import grid from './campus-ground.json'
import { groundReader } from './campusGround'
import { loweredTerrace, movedTerrace } from './diningTerrace'
import { doorSill, wallDoors, type DoorHeights, type WallDoor } from './exteriorDoors'
import { hideWalls, plainShell } from './exteriorShell'
import { enlarged, gradeTile, nearCampus } from './groundGrade'
import { gradedHeight, gradeGrid, readGrade, type Grade } from './groundLimits'
import { buildGrade, packed, readPaving, surveyed } from './groundGradeBuild'
import { withLawn } from './labLawn'
import { bayPlace } from './loadingBay'
import { storeyElevation, venueFrame } from './mapFloors'
import { stairs, standingPlaces, treads } from './outdoorPieces'
import { createWalking } from './walking'

vi.mock('maplibre-gl', () => ({ addProtocol: () => {} }))

const read = (name: string) => readFileSync(new URL(name, import.meta.url))
const json = (name: string) => JSON.parse(read(name).toString())
const decode = (name: string) => decodeOpenIndoorDrawing(gunzipSync(read(name)))
const exterior = withLawn(
  loweredTerrace(
    hideWalls(
      plainShell(movedTerrace(decode('./campus-exterior.bin')), json('./exterior-walls.json')),
      json('./buried-walls.json'),
    ),
  ),
)
const shells = { main: exterior, '14': decode('./sport-exterior.bin'), '11': decode('./lab-exterior.bin') }
const frames = Object.fromEntries(
  (['main', '14', '11'] as const).map((venue) => [venue, venueFrame(venue, fitCampus(original))]),
) as Record<keyof typeof shells, ReturnType<typeof venueFrame>>
const survey = groundReader(grid, new Uint8Array(read('./campus-ground.bin')))

let grade: Grade
let doors: WallDoor[]
let filled: Float32Array
let paving: Float32Array
let onGround: DoorHeights
/** Paving that was surveyed where the raised plaza now has its own, or guessed under the canopy of the loading docks. */
let repaved: Set<number>
/** Run with `GRADE=write` after changing the exterior, an entrance or the outdoor stairs. */
beforeAll(() => {
  doors = wallDoors(
    createWalking(json('./trails.json'), json('./campus-paths.json'), json('./approaches.json')),
    shells,
  ).doors
  const venues = (['main', '14', '11'] as const).map((venue) => ({
    venue,
    shell: shells[venue],
    frame: frames[venue],
    base: venue === 'main' ? grid.floor1 : storeyElevation(`${venue}-1`),
  }))
  paving = readPaving(gunzipSync(read('./campus-paved.bin')))
  const built = buildGrade(venues, doors, survey, paving)
  grade = built
  onGround = built.onGround
  repaved = built.repaved
  filled = surveyed(survey).heights
  if (process.env.GRADE === 'write') {
    const [low, high] = [packed(grade.low), packed(grade.high, grade.low)]
    const all = new Uint8Array(low.length + high.length)
    all.set(low)
    all.set(high, low.length)
    writeFileSync(new URL('./campus-grade.bin', import.meta.url), gzipSync(all, { level: 9 }))
  }
}, 60_000)

/** The surveyed ground as the map draws it, from the nearest reading where a place has none. */
const drawn = ([lng, lat]: readonly number[]) => {
  const { west, north, step, columns } = gradeGrid
  const [column, row] = [Math.floor((lng - west) / step[0]), Math.floor((north - lat) / step[1])]
  if (column < 0 || column >= columns) return NaN
  return gradedHeight(grade, lng, lat, filled[row * columns + column] ?? NaN)
}

describe('the ground round the buildings', () => {
  it('is the one worked out from the drawings', async () => {
    const kept = readGrade(new Uint8Array(read('./campus-grade.bin')))
    expect(kept.low.every((h, i) => h === grade.low[i])).toBe(true)
    expect(kept.high.every((h, i) => h === grade.high[i])).toBe(true)
    await expect(JSON.stringify(onGround) + '\n').toMatchFileSnapshot('./door-heights.json')
    // Where the lights and stairs stand until the map has its ground. Run with `--update` too.
    const known = standingPlaces.filter((at) => Number.isFinite(drawn(at)))
    const far = ([a, b]: readonly number[], [c, d]: readonly number[]) => Math.hypot((a - c) * 0.59, b - d)
    // Past the survey's edge a light takes its nearest neighbour's.
    const nearest = (at: readonly number[]) => known.reduce((p, q) => (far(q, at) < far(p, at) ? q : p))
    const grounds = standingPlaces.map((at) => Math.round(drawn(nearest(at)) * 100) / 100)
    await expect(JSON.stringify(grounds) + '\n').toMatchFileSnapshot('./standing-grounds.json')
    expect(grounds.every((height) => height > 740 && height < 800)).toBe(true)
  })

  it('comes level with the sill of each door', () => {
    const off = doors.flatMap((door) =>
      [0.5, 1].map((metres) => {
        const at = frames[door.venue].at(door.at[0] + door.out[0] * metres, door.at[1] + door.out[1] * metres)
        return { id: door.id, gap: drawn(at) - doorSill(door) }
      }),
    )
    const wrong = new Set(off.filter(({ gap }) => !(Math.abs(gap) < 0.2)).map(({ id }) => id))
    expect([...wrong]).toEqual([])
  })

  it('leaves no door of the model hanging', () => {
    const { positions: p, colors, indices, hidden = 0 } = shells.main as typeof exterior & { hidden?: number }
    const hanging = new Set<string>()
    for (let i = hidden; i < indices.length; i += 3) {
      const k = [0, 1, 2].map((c) => 3 * indices[i + c])
      if (((colors[k[0]] << 16) | (colors[k[0] + 1] << 8) | colors[k[0] + 2]) !== 0x4e8794) continue
      const ups = k.map((v) => p[v + 1])
      // The leaves on the ground floors. The others open on terraces.
      if (Math.max(...ups) - Math.min(...ups) < 1.5 || Math.min(...ups) > 1.5) continue
      const [x, z] = [0, 2].map((axis) => k.reduce((sum, v) => sum + p[v + axis], 0) / 3)
      // The loading dock of 03 has steps up to it. An entrance's own door is drawn over the model's.
      if (Math.hypot(x - 68, z - 126) < 2) continue
      if (doors.some(({ at }) => Math.hypot(x - at[0], z - at[1]) < 2)) continue
      const own = onGround.leaves.find(
        ({ at: [a, b, c, d] }) => x > a - 0.01 && x < b + 0.01 && z > c - 0.01 && z < d + 0.01,
      )
      const gap = grid.floor1 + Math.min(...ups) + (own?.lift ?? 0) - drawn(frames.main.at(x, z))
      if (gap > 0.6) hanging.add(`${Math.round(x)}, ${Math.round(z)}: ${gap.toFixed(2)}`)
    }
    expect([...hanging]).toEqual([])
  })

  it('draws the roads and walks even, as they were measured', () => {
    const { columns } = gradeGrid
    const { low, high } = grade
    let cells = 0
    let off = 0
    let uneven = 0
    let steps = 0
    paving.forEach((height, i) => {
      if (Number.isNaN(height) || repaved.has(i)) return
      cells++
      // Under a deck of a building or at a sill the ground is something else.
      if (Math.abs(low[i] / 100 + gradeGrid.base - height) > 0.02 || low[i] !== high[i]) return off++
      for (const way of [1, columns]) {
        const [before, after] = [paving[i - 2 * way], paving[i + 2 * way]]
        if (Math.abs(height - (before + after) / 2) > 0.05) uneven++
        // A slope of 1:4 at most, so no step where two walks or a walk and a road meet.
        if (Math.abs(height - paving[i + way]) > 0.125) steps++
      }
    })
    expect(cells).toBeGreaterThan(500_000)
    // 276 m², all of it that plaza.
    expect(repaved.size).toBeLessThan(1600)
    // 160 of these are under the landing and the low steps west of the Library, which stand on the court's pavers.
    // 40 are the concrete at the foot of the block wall north of the lot by McCaffray Hall, 5 cm lower there.
    // 24 are under the edges of the paving that `courts.json` has up to the terrace wall and in the bike shelter.
    expect(off).toBeLessThan(625)
    // Uneven by over 5 cm within a metre, or steeper than 1:4: next to none.
    expect(uneven).toBeLessThan(500)
    expect(steps).toBeLessThan(1500)
  })

  it('leads evenly from the steps west of 08 to its door', () => {
    const { foot } = stairs.find(({ id }) => id === 'building-08-west')!
    const door = doors.find(({ id }) => id === '08-267')!
    const end = frames.main.at(door.at[0] + door.out[0] * 0.5, door.at[1] + door.out[1] * 0.5)
    const heights = Array.from({ length: 21 }, (_, i) =>
      drawn([foot[0] + ((end[0] - foot[0]) * i) / 20, foot[1] + ((end[1] - foot[1]) * i) / 20]),
    )
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.2)
    heights.slice(1).forEach((height, i) => expect(Math.abs(height - heights[i])).toBeLessThan(0.05))
  })

  it('has no spikes of grass under the walks round the court', () => {
    // By the wall of the Winter Garden's terrace, at the corner of the Library's shelter, and at its back.
    const places = [
      [10.6, 58.9],
      [11.5, 59],
      [53, 28.5],
      [53.5, 28.5],
      [51.5, 26],
    ]
    for (const [x, z] of places) expect(drawn(frames.main.at(x, z)) - grid.floor1).toBeLessThan(-0.25)
  })

  it('has no lump of earth at the corner of the stone wall by the west doors of 08', () => {
    // The survey climbs to the roof there. The walk to the doors is 0.6 m under Floor 1.
    for (const [x, z] of [
      [34.5, -44.5],
      [35, -44],
      [35.5, -44],
      [35.5, -43.5],
      [36, -43.5],
    ])
      expect(Math.abs(drawn(frames.main.at(x, z)) - grid.floor1 + 0.6), `${x}, ${z}`).toBeLessThan(0.35)
  })

  it('keeps the lawn flat by the door of McCaffray Hall at the bike shelter', () => {
    const lawn = drawn(frames.main.at(46.5, 181.5))
    for (const [x, z] of [
      [46.5, 178],
      [47, 179],
      [47, 180],
      [48, 181],
    ])
      expect(Math.abs(drawn(frames.main.at(x, z)) - lawn), `${x}, ${z}`).toBeLessThan(0.25)
    const door = onGround.leaves.find(({ whole }) => whole)!
    expect(Math.abs(grid.floor1 + door.floor + door.lift - lawn)).toBeLessThan(0.15)
  })

  it('covers no flight of steps', () => {
    const covered = stairs.filter(({ foot, head, steps, landing, low: own }) => {
      // One with a height of its own is below.
      if (own !== undefined) return false
      const at = (t: number) => drawn([foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t])
      // A little past the head, where the ground is level.
      const past = 0.35 / Math.hypot((head[0] - foot[0]) * 65_600, (head[1] - foot[1]) * 111_300)
      const [low, high] = [at(0), at(1 + past)]
      // The line up the steps, level on a landing.
      const line = [
        [0, 0],
        ...[landing ?? []].flat().flatMap(({ after, from, to }) => [from, to].map((t) => [t, after / steps])),
        [1, 1],
      ]
      const up = (t: number) => {
        const i = line.findIndex(([to]) => to >= t)
        const [[a, b], [c, d]] = [line[i - 1], line[i]]
        return b + ((d - b) * (t - a)) / (c - a)
      }
      return [0.3, 0.5, 0.7, 0.85, 1].some((t) => at(t) > low + (high - low) * up(t) + 0.1)
    })
    expect(covered.map(({ id }) => id)).toEqual([])
  })

  it('goes down under the steps to the lower doors of Neyoh', () => {
    const steps = stairs.find(({ id }) => id === 'neyoh-passage')!
    const { foot, head, low, rise } = steps
    const at = (t: number) =>
      drawn([foot[0] + (head[0] - foot[0]) * t, foot[1] + (head[1] - foot[1]) * t]) - grid.floor1 - low!
    for (const { from, to, up } of [{ from: -0.2, to: 0, up: 0 }, ...treads(steps)]) {
      expect(at((from + to) / 2)).toBeLessThan(rise! * up)
      expect(at((from + to) / 2)).toBeGreaterThan(rise! * up - 1)
    }
    // And the court is level with their head.
    expect(Math.abs(at(1.15) - rise!)).toBeLessThan(0.15)
  })

  it('leaves the docks of the loading bay over a level yard', () => {
    const at = (along: number, out: number) => drawn(frames.main.at(...bayPlace(along, out)))
    const yard = at(6.8, -0.5)
    expect(grid.floor1 - yard).toBeGreaterThan(1.3)
    for (const [along, out] of [
      [3.5, -3],
      [3.5, -8.5],
      [6.2, -6],
      [9, -5],
      [9, -8.5],
    ])
      expect(Math.abs(at(along, out) - yard)).toBeLessThan(0.3)
    // At the foot of the ramp's door.
    expect(at(1.1, -9)).toBeLessThan(grid.floor1 + 0.1)
  })

  it('is level in the court between the buildings, up to its walls', () => {
    const middle = drawn([-122.81385, 53.8933])
    // By the windows of 08, by the lone window of 09 and by the Library.
    for (const at of [
      [-122.8139, 53.89339],
      [-122.81369, 53.89338],
      [-122.81377, 53.89311],
    ])
      expect(Math.abs(drawn(at) - middle)).toBeLessThan(0.3)
  })

  it('has nothing of one side of the grid on the other', () => {
    const { columns, rows } = gradeGrid
    const wrong: number[] = []
    for (let row = 0; row < rows; row++)
      for (const column of [0, 1, 2, columns - 3, columns - 2, columns - 1]) {
        const cell = row * columns + column
        for (const limit of [grade.low, grade.high])
          if (limit[cell] && Math.abs(gradeGrid.base + limit[cell] / 100 - filled[cell]) > 3) wrong.push(cell)
      }
    expect(wrong).toEqual([])
  })

  it('leaves the survey as it is away from them', () => {
    const { west, north, step, columns, rows } = gradeGrid
    let changed = 0
    let most = 0
    for (let j = 0; j < rows; j += 2)
      for (let i = 0; i < columns; i += 2) {
        const at = [west + (i + 0.5) * step[0], north - (j + 0.5) * step[1]]
        const height = survey(at)
        if (height === null || !Number.isNaN(paving[j * columns + i])) continue
        const raised = drawn(at) - height
        if (Math.abs(raised) > 0.03) changed++
        most = Math.max(most, raised)
      }
    expect(changed).toBeLessThan(12_000)
    // The edge of a walk on a retaining wall is the highest over the survey, which has a slope there.
    expect(most).toBeLessThan(4)
    expect(drawn([-122.8104, 53.8908])).toBeCloseTo(survey([-122.8104, 53.8908])!, 1)
  })
})

describe('a tile of ground', () => {
  const size = 8
  const slope = Float32Array.from({ length: size * size }, (_, i) => 700 + (i % size) * 2 + Math.floor(i / size) * 3)

  it('keeps an even slope when it is enlarged', () => {
    const quarter = enlarged(slope, size, 1, 1, 0)
    // Two cells of the new tile are one of the old.
    expect(quarter[3 * size + 3] - quarter[3 * size + 2]).toBeCloseTo(1)
    expect(quarter[4 * size + 3] - quarter[3 * size + 3]).toBeCloseTo(1.5)
    expect(quarter[3 * size + 3]).toBeCloseTo(700 + (4 + 1.25) * 2 + 1.25 * 3)
    expect(enlarged(slope, size, 0, 0, 0)).toBe(slope)
  })

  it('is moved only on campus', () => {
    const [z, x, y] = [17, 20820, 42150]
    expect(nearCampus(z, x, y)).toBe(true)
    expect(nearCampus(z, x + 40, y)).toBe(false)
    const high = new Float32Array(64 * 64).fill(900)
    gradeTile(grade, high, 64, z, x, y)
    const lowered = high.filter((h) => h < 900).length
    expect(lowered).toBeGreaterThan(100)
    expect(lowered).toBeLessThan(high.length)
  })
})
