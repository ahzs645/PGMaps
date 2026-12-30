import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { rockTypes } from '../../resources/geology/grid'
import type { Grid, Mine, NodeXY } from '../catalogue'
import { bedrockAt, bedrockPixels, bedrockSource, checkedBedrock, type BedrockFile } from './grid'

const terrain = (site: Mine): Grid =>
  JSON.parse(readFileSync(new URL('../grids/' + site + '.json', import.meta.url), 'utf8'))
const geology = (site: Mine): BedrockFile =>
  JSON.parse(readFileSync(new URL('./' + site + '.json', import.meta.url), 'utf8'))

// Stable picks independently checked against the BCGS polygons in the projected terrain frame.
const fixtures: [Mine, number, number, NodeXY, number, string, string][] = [
  ['gibraltar', 46898, 2, [204, 116], 5200, 'EJGMM', 'Early Jurassic'],
  ['highland', 52205, 6, [66, 129], 3838, 'LTrJGB', 'Late Triassic to Early Jurassic'],
  ['fording', 43120, 3, [120, 133], 4832, 'JFe', 'Jurassic'],
  ['milligan', 64743, 5, [47, 71], 4536, 'uTrTW', 'Late Triassic'],
  ['willow', 59605, 6, [99, 150], 3238, 'lKBuGe', 'Lower Cretaceous'],
]

describe('BCGS regional bedrock on projected tabletop grids', () => {
  it.each(fixtures)(
    '%s matches the terrain mask and each unit has an interior viewpoint',
    (site, mapped, n, at, id, code, age) => {
      const grid = terrain(site)
      const data = checkedBedrock(grid, geology(site))
      expect(data.epsg).toBe(site === 'fording' ? 2955 : 3157)
      expect(data.cells).toHaveLength(grid.dm.length)
      expect(data.cells.every((v, i) => (v === 0) === (grid.dm[i] === null))).toBe(true)
      expect(data.mapped).toBe(mapped)
      expect(data.units).toHaveLength(n)
      expect(data.units.reduce((sum, u) => sum + u.count, 0)).toBe(mapped)
      expect(bedrockAt(data, at)).toMatchObject({ id, code, age })
      for (const unit of data.units) {
        expect(unit).toMatchObject(rockTypes[unit.rockClass])
        expect(unit.unit.startsWith(unit.code + ' - ')).toBe(true)
        expect(unit.tint).toMatch(/^#[a-f0-9]{6}$/)
        for (const dy of [-1, 0, 1])
          for (const dx of [-1, 0, 1]) expect(bedrockAt(data, [unit.at[0] + dx, unit.at[1] + dy])).toBe(unit)
      }
    },
  )

  it('retains exact unit labels, distinct bedrock identifiers and separate lithology', () => {
    const data = checkedBedrock(terrain('milligan'), geology('milligan'))
    expect(bedrockAt(data, [47, 71])).toMatchObject({
      unit: 'uTrTW - Mesozoic - Late Triassic volcaniclastic rocks',
      lithology: 'volcaniclastic rocks',
      rockClass: 'volcanic rocks',
      tint: '#69d8bf',
    })
    expect(bedrockAt(data, [106, 180])).toMatchObject({
      id: 5124,
      code: 'EJsy',
      age: 'Early Jurassic',
      lithology: 'syenitic to monzonitic intrusive rocks',
      tint: '#f78f95',
    })
    expect(bedrockSource.scale).toContain('1:50,000 to 1:250,000')
  })

  it('uses nearest categories and keeps unknown terrain and outside picks empty', () => {
    const data = checkedBedrock(terrain('gibraltar'), geology('gibraltar'))
    expect(bedrockAt(data, [15.49, 25])?.code).toBe('EJGMG')
    expect(bedrockAt(data, [15.5, 25])?.code).toBe('EJGMM')
    expect(bedrockAt(data, [0, 0])?.code).toBe('EJGMG')
    expect(bedrockAt(data, [282, 165])?.code).toBe('EJGMM')
    for (const p of [
      [115, 6],
      [-0.1, 0],
      [0, 165.1],
      [283, 78],
      [NaN, 40],
      [1, Infinity],
    ] as NodeXY[])
      expect(bedrockAt(data, p)).toBeNull()
  })

  it('keeps north first, RGBA channels in sRGB order and same-class contacts visible on request', () => {
    const data = checkedBedrock(terrain('gibraltar'), geology('gibraltar'))
    const base = bedrockPixels(data)
    const outlined = bedrockPixels(data, true)
    const pixel = (p: Uint8Array, x: number, y: number) => {
      const i = (y * data.columns + x) * 4
      return Array.from(p.subarray(i, i + 4))
    }
    expect(base).toHaveLength(data.rows * data.columns * 4)
    expect(pixel(base, 16, 25)).toEqual([247, 143, 149, 255])
    expect(pixel(outlined, 16, 25)).toEqual([111, 64, 67, 255])
    expect(pixel(outlined, 204, 116)).toEqual(pixel(base, 204, 116))
    expect(pixel(outlined, 115, 6)).toEqual([0, 0, 0, 0])
    expect(outlined.every((v, i) => i % 4 !== 3 || v === base[i])).toBe(true)
    const mixed = checkedBedrock(terrain('milligan'), geology('milligan'))
    const pixels = bedrockPixels(mixed)
    expect(Array.from(pixels.slice(0, 4))).toEqual([105, 216, 191, 255])
    expect(Array.from(pixels.slice(4 * 270, 4 * 271))).toEqual([255, 205, 117, 255])
    expect(Array.from(pixels.slice(-4))).toEqual([105, 216, 191, 255])
    expect(mixed.cells[0]).toBe(1)
    expect(mixed.cells[mixed.cells.length - 1]).toBe(3)
  })

  it('supports a geological gap on valid terrain and nullable attributes', () => {
    const file = geology('highland')
    const data = checkedBedrock(terrain('highland'), {
      ...file,
      mapped: file.mapped - 1,
      units: file.units.map((u, i) => (i === 1 ? { ...u, age: null, lithology: null, count: u.count - 1 } : u)),
      runs: [[1, 0, ...file.runs[0]], ...file.runs.slice(1)],
    })
    expect(bedrockAt(data, [0, 0])).toBeNull()
    expect(bedrockAt(data, [1, 0])).toMatchObject({ age: null, lithology: null })
    expect(Array.from(bedrockPixels(data, true).slice(4, 8))).toEqual([247, 143, 149, 255])
  })

  it('rejects stale frames, missing support, partial rows, unknown IDs and mismatched viewpoints', () => {
    const file = geology('gibraltar'),
      grid = terrain('gibraltar')
    const changed = { ...grid, dm: grid.dm.slice() }
    changed.dm[0] = null
    expect(() => checkedBedrock(changed, file)).toThrow()
    expect(() => checkedBedrock(grid, { ...file, west: file.west + 1 })).toThrow()
    expect(() => checkedBedrock(grid, { ...file, mapped: file.mapped - 1 })).toThrow()
    for (const row of [[1], [], [282, 2], [284, 2], [283, 3], [283, -1], [2, 1, 1, 1], [3.1, 1, 283, 2]]) {
      expect(() => checkedBedrock(grid, { ...file, runs: [row, ...file.runs.slice(1)] })).toThrow()
    }
    for (const unit of [
      { ...file.units[0], at: [0, 0] as NodeXY },
      { ...file.units[0], id: file.units[1].id },
      { ...file.units[0], rockClass: 'unknown' as never },
    ])
      expect(() => checkedBedrock(grid, { ...file, units: [unit, file.units[1]] })).toThrow()
  })
})
