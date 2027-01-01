import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { EDGE_FADE, groundEdge } from './groundEdge'
import { pattern } from './groundLayers'
import { curbGround } from './curbGround'
import type { CampusCurbs } from './curbPieces'
import curbs from './campus-curbs.json'
import paving from './campus-paving.json'
import { groundLines, onGround, type GroundShapes, type Paving } from './groundLines'
import {
  GROUND_LEVELS,
  GROUND_PERIOD,
  groundKinds,
  groundLevels,
  groundTile,
  patches,
  rgbOf,
  type GroundImage,
} from './groundTextures'

/** A pale and a dark colour, both near those of the map. */
const colours = ['#e2ded4', '#22321e']
const middle = ({ data }: GroundImage) =>
  [0, 1, 2].map((c) => {
    let sum = 0
    for (let k = c; k < data.length; k += 4) sum += data[k]
    return (4 * sum) / data.length
  })
/** How much one row differs from the row under it, or a column from the next one, on average. */
const step = ({ width: n, data }: GroundImage, from: number, to: number, down: boolean) => {
  let sum = 0
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) {
      const at = (line: number) => 4 * (down ? line * n + i : i * n + line) + c
      sum += Math.abs(data[at(from)] - data[at(to)])
    }
  return sum / (3 * n)
}

describe('the ground pictures', () => {
  it('join at every edge', () => {
    for (const kind of groundKinds) {
      const tile = groundTile(kind, colours[0])
      const last = tile.width - 1
      for (const down of [true, false]) {
        const inside = Array.from({ length: last }, (_, i) => step(tile, i, i + 1, down))
        expect(step(tile, last, 0, down), `${kind} ${down ? 'top' : 'side'}`).toBeLessThan(1.15 * Math.max(...inside))
      }
    }
  })

  it('have the flat colour of their kind in the middle, at every zoom', () => {
    for (const kind of groundKinds)
      for (const colour of colours)
        for (const { zoom, image } of groundLevels(kind, colour))
          middle(image).forEach((v, c) =>
            expect(Math.abs(v - rgbOf(colour)[c]), `${kind} ${colour} at ${zoom}`).toBeLessThan(0.6),
          )
  })

  it('come out the same each time', () => {
    for (const kind of groundKinds) {
      const [one, two] = [0, 1].map(() => groundTile(kind, colours[0]).data)
      // Comparing them with `toEqual` takes seconds.
      expect(Buffer.from(one.buffer).equals(Buffer.from(two.buffer)), kind).toBe(true)
      expect(new Set(one).size, kind).toBeGreaterThan(8)
    }
  })

  it('cover the same metres at every zoom', () => {
    const size = (zoom: number) => (40075016.686 * Math.cos((53.8925 * Math.PI) / 180)) / 512 / 2 ** zoom
    for (const kind of groundKinds) {
      const levels = groundLevels(kind, colours[0])
      expect(levels.map(({ zoom }) => zoom)).toEqual([...GROUND_LEVELS])
      for (const { zoom, image, pixelRatio } of levels)
        expect((image.width / pixelRatio) * size(zoom), kind).toBeCloseTo(GROUND_PERIOD, 6)
    }
  })

  it('stay under 8 MB together, however sharp the screen', () => {
    const all = [...groundKinds.map((kind) => groundLevels(kind, colours[0])), patches()].flat()
    expect(all.reduce((sum, { image }) => sum + image.data.length, 0)).toBeLessThan(8e6)
  })

  it('has patches that make the ground no lighter or darker', () => {
    const { data } = patches()[0].image
    let sum = 0
    for (let k = 0; k < data.length; k += 4) sum += data[k] ? data[k + 3] : -data[k + 3]
    expect(Math.abs((4 * sum) / data.length)).toBeLessThan(0.3)
  })
})

describe('the way the ground ends', () => {
  it('is clear inside, full at the edge of campus and gone 35 m out, in the colour of what ends there', () => {
    const [lng, lat] = [-122.8125, 53.8925]
    const box = (kind: string, west: number, east: number): GroundShapes['features'][number] => {
      const at = (x: number, y: number) => [lng + x / 65600, lat + y / 111250]
      const ring = [at(west, 0), at(east, 0), at(east, 200), at(west, 200), at(west, 0)]
      return { type: 'Feature', properties: { kind }, geometry: { type: 'Polygon', coordinates: [ring] } }
    }
    const [grass, woods] = colours.map(rgbOf)
    const { image, corners } = groundEdge(
      { type: 'FeatureCollection', features: [box('grass', 0, 400), box('woods', 200, 400)] },
      grass,
      woods,
    )
    const [left, top] = onGround(corners[0])
    const [right, foot] = onGround(corners[2])
    const read = (x: number, y: number) => {
      const [px, py] = onGround([lng + x / 65600, lat + y / 111250])
      const column = Math.floor(((px - left) / (right - left)) * image.width)
      const row = Math.floor(((top - py) / (top - foot)) * image.height)
      return [...image.data.subarray(4 * (row * image.width + column), 4 * (row * image.width + column) + 4)]
    }
    expect(read(100, 100)[3]).toBe(0)
    expect(read(100, 2)).toEqual([...grass, 255])
    expect(read(300, 2)).toEqual([...woods, 255])
    expect(read(100, -3)[3]).toBeGreaterThan(220)
    expect(read(100, -EDGE_FADE - 4)[3]).toBe(0)
    expect(read(60, -EDGE_FADE / 2).slice(0, 3)).toEqual(grass)
    expect(read(340, -EDGE_FADE / 2).slice(0, 3)).toEqual(woods)
    // Past the place where the two meet, one runs into the other.
    const between = read(200, -EDGE_FADE / 2)[0]
    expect(between).toBeLessThan(grass[0] - 20)
    expect(between).toBeGreaterThan(woods[0] + 20)
  })
})

describe('the layer of a zoom', () => {
  it('has its own picture at every whole zoom, where tiles are made, and its neighbour’s size in between', () => {
    for (const zoom of GROUND_LEVELS) {
      const [, , first, ...stops] = pattern('a', zoom) as unknown as [string, unknown, string, ...(number | string)[]]
      const at = (z: number) => {
        let name = first
        for (let i = 0; i < stops.length; i += 2) if (z >= Number(stops[i])) name = String(stops[i + 1])
        return name
      }
      for (let whole = 12; whole < 24; whole++) expect(at(whole)).toBe(`a-${zoom}`)
      expect(at(zoom + 0.5)).toBe(`a-${zoom}`)
      expect(at(zoom - 0.5)).toBe(`a-${Math.max(zoom - 1, GROUND_LEVELS[0])}`)
    }
  })
})

describe('the ground lines', () => {
  const shapes: GroundShapes = JSON.parse(readFileSync(new URL('./campus-roads.json', import.meta.url), 'utf8'))
  const lines = groundLines(shapes, paving as Paving)
  const metres = ([[ax, ay], [bx, by]]: number[][]) => Math.hypot((bx - ax) * 65600, (by - ay) * 111250)

  it('has joints across the sidewalks, and none in the pavers', () => {
    const joints = lines.features[0].geometry.coordinates
    expect(joints.length).toBeGreaterThan(1000)
    expect(joints.length).toBeLessThan(groundLines(shapes).features[0].geometry.coordinates.length)
    for (const joint of joints) expect(metres(joint)).toBeLessThan(6.6)
  })

  it('puts a joint every 1.5 m across a straight walk', () => {
    const [lng, lat] = [-122.8125, 53.8925]
    const at = (x: number, y: number) => [lng + x / 65600, lat + y / 111250]
    for (const turned of [false, true]) {
      const ring = [at(0, 0), at(15, 0), at(15, 2), at(0, 2), at(0, 0)]
      const walk: GroundShapes = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            id: 'walk',
            properties: { kind: 'walk' },
            geometry: { type: 'Polygon', coordinates: [turned ? ring.reverse() : ring] },
          },
        ],
      }
      const joints = groundLines(walk).features[0].geometry.coordinates
      expect(joints).toHaveLength(10)
      for (const joint of joints) expect(metres(joint)).toBeCloseTo(2, 1)
    }
  })

  it('leaves the slabs out that slope down to the road', () => {
    const slabs = curbGround((curbs as unknown as CampusCurbs).curbs)
    const rings = slabs.features
      .flatMap(({ properties, geometry }) =>
        properties.kind === 'ramp' ? (geometry.coordinates as number[][][][]) : [],
      )
      .map(([ring]) => ring.map(onGround))
    const inside = (at: number[]) => {
      const [x, y] = onGround(at)
      return rings.some((ring) => {
        let odd = false
        for (let i = 1; i < ring.length; i++) {
          const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]]
          if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd
        }
        return odd
      })
    }
    const crossed = (of: typeof lines) =>
      of.features[0].geometry.coordinates.filter(([a, b]) => inside([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])).length
    expect(rings.length).toBeGreaterThan(20)
    expect(crossed(lines)).toBeGreaterThan(20)
    expect(crossed(groundLines(shapes, paving as Paving, slabs))).toBe(0)
  })

  it('has grass along a walk where no other paving meets it', () => {
    const [lng, lat] = [-122.8125, 53.8925]
    const box = (kind: string, west: number, east: number): GroundShapes['features'][number] => {
      const at = (x: number, y: number) => [lng + x / 65600, lat + y / 111250]
      const ring = [at(west, 0), at(east, 0), at(east, 10), at(west, 10), at(west, 0)]
      return { type: 'Feature', properties: { kind }, geometry: { type: 'Polygon', coordinates: [ring] } }
    }
    const { features } = groundLines({ type: 'FeatureCollection', features: [box('walk', 0, 2), box('road', 2, 9)] })
    let long = 0
    for (const run of features[1].geometry.coordinates)
      for (let i = 1; i < run.length; i++) long += metres([run[i - 1], run[i]])
    // Its two ends and its west side.
    expect(long).toBeCloseTo(14, 1)
  })
})
