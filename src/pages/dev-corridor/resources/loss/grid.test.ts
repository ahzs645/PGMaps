import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { styleColor } from '@/lib/rasterSources/style'
import { route, type Point } from '../model'
import {
  bounds,
  colours,
  decode,
  inks,
  localStyle,
  lostThrough,
  peakYear,
  position,
  sample,
  type Archive,
} from './grid'
import { corridorFile } from '@/pages/dev-corridor/testing/corridorFile'

const raw = readFileSync(corridorFile('resources/loss/canopy-loss.json'), 'utf8')
const archive: Archive = JSON.parse(raw)
const grid = decode(archive)

describe('Hansen v1.13 provincial overview', () => {
  it('preserves the native-area series independently of the quantised map', () => {
    expect(raw.length).toBeLessThan(2_500_000)
    expect(grid.landHa).toBe(92_717_874)
    expect(grid.canopyHa).toBe(67_157_476)
    expect(lostThrough(grid, 2000)).toBe(0)
    expect(lostThrough(grid, 2001)).toBe(209_109)
    expect(lostThrough(grid, 2025)).toBe(12_346_042)
    expect(peakYear(grid)).toBe(2023)
    expect(grid.lossHa[22]).toBe(1_356_305)
    expect(grid.cover.filter(Boolean).length).toBe(487_525)
    expect(grid.years.length).toBe(953_752)
  })

  it('keeps covered land, no recorded change and no data distinct', () => {
    const [nw, ne, se, sw] = bounds(grid)
    expect(nw[0]).toBeLessThan(-139.06)
    expect(nw[1]).toBeGreaterThan(60)
    expect(se[0]).toBeGreaterThan(-114.06)
    expect(se[1]).toBeLessThan(48.3)
    expect([ne, sw]).toEqual([
      [se[0], nw[1]],
      [nw[0], se[1]],
    ])
    expect(sample(grid, [-122.75, 53.91], 2025)).toMatchObject({ cover: 6, loss: 0, peak: null })
    expect(sample(grid, [-137, 50], 2025)).toBeNull()
    expect(sample(grid, [-105, 60], 2025)).toBeNull()
  })

  it('uses the largest change to date in each cell, keeping future years out', () => {
    const at: Point = [-124, 54]
    expect(sample(grid, at, 2000)).toMatchObject({ cover: 70, loss: 0, peak: null })
    expect(sample(grid, at, 2001)).toMatchObject({ cover: 70, loss: 0.5, peak: 2001 })
    expect(sample(grid, at, 2006)).toMatchObject({ cover: 70, loss: 1.5, peak: 2001 })
    expect(sample(grid, at, 2022)).toMatchObject({ cover: 70, loss: 4.5, peak: 2010 })
    expect(sample(grid, at, 2023)).toMatchObject({ cover: 70, loss: 22, peak: 2023 })
    expect(sample(grid, [-125, 54.15], 2025)).toMatchObject({ cover: 99.5, loss: 94.5, peak: 2007 })
    expect(sample(grid, [-122.7, 58.8], 2025)).toMatchObject({ cover: 44, loss: 17, peak: 2010 })
  })

  it('renders the selected year in white, respects the mask and keeps the pixel palette in sync', () => {
    const bytes = colours(grid, 2023)
    const pixel = (point: Point) => {
      const [col, row] = position(grid, point)
      const start = 4 * (Math.floor(row) * grid.width + Math.floor(col))
      return [...bytes.subarray(start, start + 4)]
    }
    expect(pixel([-124, 54]).slice(0, 3)).toEqual([248, 252, 255])
    expect(pixel([-137, 50])).toEqual([0, 0, 0, 0])
    expect(pixel([-122.75, 53.91]).slice(0, 3)).toEqual([53, 152, 117])
    const style = localStyle(2023)
    expect(styleColor(style, 2022)).toBe(inks[21])
    expect(styleColor(style, 2023)).toBe('#f8fcff')
    expect(styleColor(style, 2024)).toBeNull()
    expect(styleColor(style, 2000)).toBeNull()
  })

  it('accepts the baseline, rejects out-of-range years and fails closed on broken data', () => {
    expect(route(new URLSearchParams('view=forests&mode=loss&year=2000')).year).toBe(2000)
    expect(route(new URLSearchParams('view=forests&mode=loss&year=2026')).year).toBe(2025)
    expect(() => decode({ ...archive, lossHa: archive.lossHa.slice(1) })).toThrow()
    expect(() => decode({ ...archive, cells: 'abc' })).toThrow()
  })
})
