import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { fitCampus, original } from './alignment'
import {
  buildings,
  dressShell,
  materialColour,
  materialRow,
  materials,
  materialTable,
  paintMaterials,
  raisedOutline,
  type DressedShell,
} from './buildingMaterials'
import { hideWalls, plainShell, storeyWalls } from './exteriorShell'
import { withLoadingBay } from './loadingBay'
import { shellVertices, venueFrame } from './mapFloors'
import { withLawn } from './labLawn'
import { materialPatterns } from './materialPatterns'

const file = (name: string) => new Uint8Array(readFileSync(new URL(name, import.meta.url)))
const json = (name: string) => JSON.parse(new TextDecoder().decode(file(name)))
const shell = (name: string) => decodeOpenIndoorDrawing(gunzipSync(file(name)))
const main = withLoadingBay(
  storeyWalls(
    withLawn(
      hideWalls(plainShell(shell('campus-exterior.bin'), json('exterior-walls.json')), json('buried-walls.json')),
    ),
    json('wall-storeys.json'),
  ),
)
const dressed = dressShell(main, 'main')
const names = Object.keys(materials)

type Corners = [number, number, number][]
/** Each triangle's corners and material. */
function* triangles({ positions: p, surface }: DressedShell): Generator<{ corners: Corners; material?: string }> {
  for (let i = 0; i < p.length; i += 9)
    yield {
      corners: [0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]]) as Corners,
      material: names[surface[i + 2] - 1],
    }
}
const areaOf = ([a, b, c]: Corners) => {
  const [u, v] = [b, c].map((q) => q.map((value, k) => value - a[k]))
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
}
/** The square metres of each material in a box of the plan, on faces wholly between two heights. */
function seen([west, east, north, south]: number[], [low, high]: number[]) {
  const total: Record<string, number> = {}
  for (const { corners, material = 'plain' } of triangles(dressed))
    if (corners.every(([x, y, z]) => x >= west && x <= east && z >= north && z <= south && y >= low && y <= high))
      total[material] = (total[material] ?? 0) + areaOf(corners)
  return total
}

describe('the real materials', () => {
  it('names only materials and patterns that there are', () => {
    for (const { faces, parts = [] } of buildings)
      for (const name of [...Object.values(faces), ...parts.map(({ material }) => material)])
        expect(materials, name).toHaveProperty(name!)
    for (const { light, dark, pattern } of Object.values(materials)) {
      expect(materialPatterns).toHaveProperty(pattern)
      for (const colour of [light, dark]) expect(colour).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(materialTable).toHaveLength(4 * (names.length + 1))
    expect(materialRow('wood')).toBe(names.indexOf('wood') + 1)
    expect(materialColour('wood', false)[0]).toBeGreaterThan(materialColour('wood', true)[0])
  })

  it('has parts whose shapes have no hollow, which the cuts need', () => {
    for (const { id, parts = [] } of buildings)
      for (const { area = [] } of parts) {
        const turns = area.map(([x, z], i) => {
          const [[ax, az], [bx, bz]] = [area[(i + 1) % area.length], area[(i + 2) % area.length]]
          return Math.sign((ax - x) * (bz - az) - (az - z) * (bx - ax))
        })
        expect(new Set(turns).size, id).toBeLessThanOrEqual(1)
      }
  })

  it('gives every face of the main building a material, and leaves its shape as it is', () => {
    let covered = 0
    for (const { corners, material } of triangles(dressed)) {
      expect(material).toBeDefined()
      covered += areaOf(corners)
    }
    let whole = 0
    for (let i = 0; i < main.indices.length; i += 3)
      whole += areaOf(
        [0, 1, 2].map((k) => [
          ...main.positions.subarray(3 * main.indices[i + k], 3 * main.indices[i + k] + 3),
        ]) as Corners,
      )
    expect(covered / whole).toBeCloseTo(1, 4)
    // It is on phones too.
    expect(dressed.indices.length).toBeLessThan(1.25 * main.indices.length)
  })

  it('cuts both halves of a wall that goes from one building to another at the same heights', () => {
    // By the link between Buildings 08 and 09. A gap opened along its diagonal where its foot was lowered.
    const tops = [...triangles(dressed)]
      .map(({ corners }) => corners)
      .filter((corners) =>
        corners.every(([x, , z]) => x > 6.8 && x < 13.7 && Math.abs(z + 8.25 + 0.291 * (x - 6.85)) < 0.1),
      )
      .filter((corners) => corners.some(([, y]) => y === 0))
      .map((corners) => Math.max(...corners.map(([, y]) => y)))
    expect(tops.length).toBeGreaterThan(1)
    expect(new Set(tops.map((top) => top.toFixed(3))).size).toBe(1)
  })
  it('keeps apart what the ground may cover, what it may not and what is hidden', () => {
    const area = (drawing: typeof main, from: number, to: number) => {
      let sum = 0
      for (let i = from; i < to; i += 3)
        sum += areaOf(
          [0, 1, 2].map((k) => [
            ...drawing.positions.subarray(3 * drawing.indices[i + k], 3 * drawing.indices[i + k] + 3),
          ]) as Corners,
        )
      return sum
    }
    const after = dressed as unknown as typeof main
    expect(area(after, 0, after.hidden!)).toBeCloseTo(area(main, 0, main.hidden!), 1)
    expect(area(after, 0, after.common)).toBeCloseTo(area(main, 0, main.common), 0)
    expect(after.solidEnd).toBe(after.indices.length)
  })

  it('has what is really there', () => {
    // The long side of Building 10: block at the foot and silver metal over it.
    const long = [30, 52, -190, -165]
    expect(seen(long, [4.4, 13.4])['silver-corrugated']).toBeGreaterThan(100)
    expect(seen(long, [0, 4.4])['silver-corrugated']).toBeUndefined()
    // The rust-red boards beside its stair towers.
    expect(seen([-32, 53, -198, -142], [4.4, 14])['rust-boards']).toBeGreaterThan(150)
    // The teal canopy of the loading bay, and its doors.
    const bay = seen([60, 80, 113, 132], [-3, 5])
    expect(bay['teal-metal']).toBeGreaterThan(60)
    expect(bay['roller-door']).toBeGreaterThan(20)
    // The round tower of the Dining Hall.
    expect(seen([46, 56, 75, 86], [0, 14.5]).fieldstone).toBeGreaterThan(100)
  })

  it('colours the vertices that the map draws, by day and by night', () => {
    const frame = venueFrame('main', fitCampus(original))
    const plain = shellVertices(dressed, frame, false)
    const [day, night] = [plain.slice(), plain.slice()]
    const drawn = paintMaterials(day, dressed, false, -5)
    paintMaterials(night, dressed, true, -5)
    expect(drawn.values).toHaveLength(day.length / 2)
    const mean = (vertices: Float32Array) => vertices.reduce((sum, v, i) => (i % 6 > 2 ? sum + v : sum), 0)
    expect(mean(night)).toBeLessThan(0.75 * mean(day))
    for (let i = 0; i < plain.length; i += 6)
      for (let k = 0; k < 3; k++) if (day[i + k] !== plain[i + k]) throw Error('A corner has moved.')
    // The pattern goes on down the part of a wall that is in the ground.
    const base = dressed.positions.findIndex((y, i) => i % 3 === 1 && y === 0 && dressed.surface[i] === 0)
    expect(drawn.values[base]).toBe(-5)
  })

  it('does the raised strips of wall too', () => {
    const raised = dressShell(raisedOutline(json('raised-walls.json') as number[][]), 'main')
    const used = new Set([...triangles(raised)].map(({ material }) => material))
    expect(used).toContain('buff-block')
    expect(used).not.toContain(undefined)
  })

  it('does the other two buildings', () => {
    for (const [venue, name] of [
      ['11', 'lab-exterior.bin'],
      ['14', 'sport-exterior.bin'],
    ] as const) {
      const drawing = shell(name)
      const own = dressShell(drawing, venue)
      expect(own.solidEnd - own.common).toBeGreaterThanOrEqual(drawing.solidEnd - drawing.common)
      expect(new Set(own.surface.filter((_, i) => i % 3 === 2)).size).toBeGreaterThan(3)
    }
  })
})
