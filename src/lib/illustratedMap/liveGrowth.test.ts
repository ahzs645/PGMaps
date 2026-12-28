import { describe, expect, it } from 'vitest'
import { GROWING_INK_UNITS, GROWING_TILE_SIZE, inkRegion, inkRegionContains } from '@pgmaps/geo-toolkit/patterns'
import { lightAt, liveStampTile, PeakIndex, STAMP_BYTES, STAMP_SHEET, type LiveCover } from './liveGrowth'

const land = inkRegion([
  [
    [-124, 52],
    [-121, 52],
    [-121, 55],
    [-124, 55],
  ],
  [
    [-123.4, 53.4],
    [-122.6, 53.4],
    [-122.6, 53.8],
    [-123.4, 53.8],
  ],
])
const world = 256
const cover: LiveCover = {
  world,
  x: 0,
  y: 0,
  width: world,
  height: world,
  kind: new Uint8Array(world * world).fill(5),
  light: new Uint8Array(world * world).map((_, i) => i % world),
}
const peaks = new PeakIndex([
  [-122.1, 53.1, 2400, 1700, 7, 'High'],
  [-123.6, 52.6, 900, 300, 9, 'Low'],
])
const both = { trees: true, mountains: true }
const at = (lng: number, lat: number, z: number) => {
  const s = Math.sin((lat * Math.PI) / 180)
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
  return { z, x: Math.floor(((lng + 180) / 360) * 2 ** z), y: Math.floor(y * 2 ** z) }
}
type Id = ReturnType<typeof at>
const read = (id: Id, options = both) => {
  const tile = liveStampTile({ land, cover, peaks }, id, options)
  if (!tile) return []
  const shorts = new Int16Array(tile.data)
  const bytes = new Uint8Array(tile.data)
  const world = GROWING_TILE_SIZE * 2 ** id.z
  return Array.from({ length: tile.count }, (_, i) => ({
    x: (id.x * GROWING_TILE_SIZE + shorts[i * 8] / GROWING_INK_UNITS) / world,
    y: (id.y * GROWING_TILE_SIZE + shorts[i * 8 + 1] / GROWING_INK_UNITS) / world,
    from: shorts[i * 8 + 2] / GROWING_INK_UNITS,
    to: shorts[i * 8 + 3] / GROWING_INK_UNITS,
    cell: bytes[i * STAMP_BYTES + 8],
  }))
}

describe('live woods and mountains', () => {
  it('carry every mark into the next level, in its place and at its size', () => {
    const id = at(-122.1, 53.1, 8)
    const end = read(id)
    const start = [0, 1, 2, 3]
      .flatMap((i) => read({ z: 9, x: 2 * id.x + (i & 1), y: 2 * id.y + (i >> 1) }))
      .filter((mark) => mark.from > 0)
    expect(end.length).toBeGreaterThan(20)
    expect(start).toHaveLength(end.length)
    const pixel = 1 / (GROWING_TILE_SIZE * 2 ** 8)
    for (const mark of end) {
      const same = start.find((s) => Math.hypot(s.x - mark.x, s.y - mark.y) < pixel / 8 && s.cell === mark.cell)
      expect(same?.from).toBeCloseTo(mark.to, 1)
    }
  })

  it('bring in more as the map zooms', () => {
    const id = at(-122.1, 53.1, 9)
    const marks = read(id)
    expect(marks.some((mark) => mark.from === 0)).toBe(true)
    expect(marks.some((mark) => mark.from > 0)).toBe(true)
  })

  it('stand on dry land, drawn north to south', () => {
    const marks = [0, 1, 2, 3, 4, 5].flatMap((i) => read({ ...at(-123.4, 53.8, 9), x: at(-123.4, 53.8, 9).x + i }))
    expect(marks.length).toBeGreaterThan(20)
    for (const { x, y } of marks) expect(inkRegionContains(land, x, y)).toBe(true)
    const ys = read(at(-122.1, 53.1, 9)).map((mark) => mark.y)
    expect(ys).toEqual([...ys].sort((a, b) => a - b))
  })

  it('show each mountain once, from its own level, by how high it stands', () => {
    const only = { trees: false, mountains: true }
    expect(read(at(-122.1, 53.1, 6), only)).toHaveLength(0)
    const [high] = read(at(-122.1, 53.1, 7), only)
    expect(STAMP_SHEET.mountains).toContain(high.cell)
    expect(high.from).toBe(0)
    expect(read(at(-123.6, 52.6, 8), only)).toHaveLength(0)
    const [low] = read(at(-123.6, 52.6, 9), only)
    expect(STAMP_SHEET.hills).toContain(low.cell)
    expect(low.to).toBeLessThan(high.to)
  })

  it('read the light smoothly, and as neutral off the map', () => {
    expect(lightAt(cover, 100.5 / world, 0.5)).toBeCloseTo(100 / 255, 3)
    expect(lightAt(cover, 101 / world, 0.5)).toBeCloseTo(100.5 / 255, 3)
    expect(lightAt({ ...cover, x: 200 }, 0.1, 0.5)).toBe(0.5)
  })
})
