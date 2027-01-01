import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NAZKO_SOURCE } from '../../cloud'
import { loadNazkoFocus, type NazkoFocus } from './nazko'

// Only replace the approved digests. The real gzip decoder and verifiedBytes check every blob.
const hashes = vi.hoisted(() => [] as string[])
vi.mock('../../reviewHashes', () => ({ REVIEW_HASHES: hashes, ARCHIVE_HASH: '' }))
const origin: [number, number] = [1163610.51194, 886088.88893]

function point(x: number, y: number, id: number) {
  return [
    x,
    y,
    12.75,
    id,
    19,
    37,
    57,
    850,
    4,
    1,
    3,
    12,
    77,
    1,
    2,
    8,
    9,
    0.5,
    0.75,
    0.875,
    413002139.125,
    16,
    7,
    -860,
    2,
    3,
    4,
  ]
}

function pack(tile: number, points: number[][], override = {}) {
  const raw = JSON.stringify({ schema: 'nazko-tile-v2', tile, sourceCount: NAZKO_SOURCE, origin, points, ...override })
  hashes[tile + 1] = createHash('sha256').update(raw).digest('hex')
  return new Blob([Uint8Array.from(gzipSync(raw))])
}

function request(x: number, y: number, width: 5 | 10, data: Record<number, number[][]>): NazkoFocus {
  // The other blobs are unreadable. An unnecessary fifth tile or an off-by-one member fails verification.
  const tiles = Array.from({ length: 25 }, (_, i) => (data[i + 1] ? pack(i + 1, data[i + 1]) : new Blob()))
  return { tiles, x: origin[0] + x, y: origin[1] + y, width, id: 0, origin }
}

describe('Nazko detail squares', () => {
  beforeEach(() => {
    hashes.length = 0
  })

  it('merges four intersecting tiles and keeps the west and south edges only', async () => {
    const input = request(20, 20, 10, {
      1: [point(15, 15, 1), point(14.999, 19, 2)],
      2: [point(20, 15, 3), point(25, 15, 4)],
      6: [point(15, 20, 5), point(15, 25, 6)],
      7: [point(20, 20, 0), point(24.9999999, 22, 7), point(25, 25, 8)],
    })
    const crop = await loadNazkoFocus(input)
    expect(Array.from(crop.ids)).toEqual([1, 3, 5, 0, 7])
    expect(crop.origin).toEqual([input.x - 5, input.y - 5])
    expect(Array.from(crop.xy!.slice(0, 8))).toEqual([0, 0, 5, 0, 0, 5, 5, 5])
    expect(crop.origin[0] + crop.xy![8]).toBe(origin[0] + 24.9999999)
    expect(crop.positions[12]).toBeLessThan(10)
    expect(crop).toMatchObject({
      id: 'nazko',
      source: '10.5281/zenodo.16413742',
      sourceCount: NAZKO_SOURCE,
      crs: 3005,
      size: 10,
    })
    for (const field of ['local', 'detailTile', 'tileIds', 'tiles', 'rasters', 'voxels'])
      expect(crop).not.toHaveProperty(field)
  })

  it('keeps the 27 fields, including raw labels and missing-value conventions', async () => {
    const missing = point(12, 14, 11)
    missing[2] = -0.125
    missing[12] = 0
    missing[16] = 255
    missing[19] = -1
    missing[26] = 0
    const crop = await loadNazkoFocus(request(15, 15, 10, { 1: [point(15, 15, 0), missing] }))
    expect(Array.from(crop.positions)).toEqual([5, 5, 12.75, 2, 4, -0.125])
    expect(crop.heightRange).toEqual([-0.125, 12.75])
    expect(Array.from(crop.rgb!.slice(0, 3))).toEqual([19, 37, 57])
    expect([crop.intensity![0], crop.classification![0], crop.returnNumber![0], crop.numberOfReturns![0]]).toEqual([
      850, 4, 1, 3,
    ])
    const [fm, sat] = crop.models
    for (const [model, expected] of [
      [fm, [77, 2, 9, 0.75, 4]],
      [sat, [12, 1, 8, 0.5, 3]],
    ] as const)
      expect([
        model.instance[0],
        model.semantic![0],
        model.species![0],
        model.probability![0],
        model.colorId![0],
      ]).toEqual(expected)
    expect(fm.score![0]).toBe(0.875)
    expect(fm.instance[1]).toBe(-1)
    expect(fm.score![1]).toBeNaN()
    expect(fm.probability![1]).toBeNaN()
    expect([
      crop.gpsTime![0],
      crop.pointSource![0],
      crop.userData![0],
      crop.scanAngle![0],
      crop.classificationFlags![0],
    ]).toEqual([413002139.125, 16, 7, -860, 2])
  })

  it.each([
    [0, 0, 1],
    [99.99, 0.1, 5],
    [0.1, 99.99, 21],
    [99.99, 99.99, 25],
  ])('retains the requested extent at plot corner (%s, %s)', async (x, y, tile) => {
    const input = request(x, y, 5, { [tile]: [point(x, y, 0)] })
    const crop = await loadNazkoFocus(input)
    expect(crop.origin).toEqual([input.x - 2.5, input.y - 2.5])
    expect(Array.from(crop.xy!)).toEqual([2.5, 2.5])
    expect(crop.size).toBe(5)
  })

  it('accepts a picked display coordinate but rejects a different location, ID or empty selection', async () => {
    const input = request(Math.fround(88.24), Math.fround(88.31), 5, { 25: [point(88.24, 88.31, 0)] })
    expect((await loadNazkoFocus(input)).ids[0]).toBe(0)
    await expect(loadNazkoFocus({ ...input, x: input.x + 1 })).rejects.toThrow(/picked return/)
    await expect(loadNazkoFocus({ ...input, id: 3 })).rejects.toThrow(/picked return/)
    await expect(loadNazkoFocus({ ...input, y: input.y + 4 })).rejects.toThrow(/No Nazko detail returns/)
  })

  it('rejects unverified, missing, mismatched and out-of-tile members', async () => {
    const input = request(20, 10, 5, { 1: [point(19, 10, 2)], 2: [point(20, 10, 0)] })
    const tiles = [...input.tiles]
    await expect(loadNazkoFocus({ ...input, tiles: tiles.slice(0, 24) })).rejects.toThrow(/complete/)
    tiles[0] = tiles[1]
    await expect(loadNazkoFocus({ ...input, tiles })).rejects.toThrow(/reviewed source/)
    for (const changes of [{ tile: 3 }, { schema: 'bad' }, { origin: [0, 0] }, { sourceCount: 10 }]) {
      tiles[0] = pack(1, [point(19, 10, 2)], changes)
      await expect(loadNazkoFocus({ ...input, tiles })).rejects.toThrow(/selected survey/)
    }
    tiles[0] = pack(1, [point(20, 10, 2)])
    await expect(loadNazkoFocus({ ...input, tiles })).rejects.toThrow(/Invalid return/)
  })

  it('rejects duplicate original IDs across seams and invalid numeric fields', async () => {
    const input = request(20, 10, 5, { 1: [point(19, 10, 8)], 2: [point(20, 10, 0), point(21, 10, 8)] })
    await expect(loadNazkoFocus(input)).rejects.toThrow(/duplicate source return/)
    const bad = point(10, 10, 0)
    bad[8] = 300
    await expect(loadNazkoFocus(request(10, 10, 5, { 1: [bad] }))).rejects.toThrow(/Invalid return/)
  })

  it('rejects unknown widths, impossible source IDs and centres outside the half-open plot', async () => {
    const input = request(10, 10, 5, {})
    for (const bad of [{ width: 20 }, { x: NaN }, { y: origin[1] + 100 }, { id: NAZKO_SOURCE }, { id: -1 }])
      await expect(loadNazkoFocus({ ...input, ...bad } as NazkoFocus)).rejects.toThrow(/Invalid Nazko/)
  })
})
