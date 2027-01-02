import { csvParse } from 'd3'
import { describe, expect, it, vi } from 'vitest'
import { buildTerrainDisplay } from '@pgmaps/geo-toolkit/grids'
import { INITIAL_POSITION, terrainLayer } from './analysis'
import { previewGrid } from './drainage'
import { reliefFaces, terrainCsv, terrainImageNote } from './render'
import { exampleSurface } from './sources'
import type { BBox } from '../types'

const bounds: BBox = [0, 0, 0.003, 0.003]
const surface = { ...exampleSurface(bounds), spacing: 50 }
const imageOptions = { opacity: 90, contours: false, sunAzimuth: 315, sunElevation: 45 }
const peak = 13 * 32 + 13
const pit = 18 * 32 + 18

function fixture() {
  const encode = vi.fn(() => 'analysis-png')
  const display = buildTerrainDisplay({ elevationAt: () => 20 }, bounds, 32, { encodeImage: () => 'terrain-png' })
  const { values, dx, dy } = display.grid
  values[0] = NaN
  values[peak] = 22
  values[pit] = 17
  display.coveredCells--
  const { toLonLat } = previewGrid(display)
  const centre = (i: number) => toLonLat([((i % 32) + 0.5) * dx, -(Math.floor(i / 32) + 0.5) * dy])
  return { display, centre, encode }
}

describe('Landform analysis rasters', () => {
  it('uses the same position classes and support for pixels, inspection, CSV and the image caption', () => {
    const { display, centre, encode } = fixture()
    const mode = terrainLayer(display, surface, 'position', INITIAL_POSITION, encode)
    if (typeof mode === 'string' || mode.kind !== 'position') throw Error('Expected position')
    expect(mode.counts).toEqual({ ridge: 1, neutral: 194, hollow: 1 })
    expect(mode.url).toBe('analysis-png')
    expect(encode).toHaveBeenCalledWith(mode.pixels, 32, 32)
    expect(mode.pixels[peak * 4 + 3]).toBe(255)
    expect(mode.pixels[pit * 4 + 3]).toBe(255)
    expect(mode.pixels[7]).toBe(0)
    expect(mode.readAt(centre(1))).toBe('Position · No data')
    expect(mode.readAt(centre(peak))).toMatch(/^Ridge · \+2/)
    expect(mode.readAt(centre(pit))).toMatch(/^Hollow · -3/)
    const rows = csvParse(terrainCsv(surface, display, mode))
    expect(rows[1]).toMatchObject({
      'Elevation (m)': '20',
      'Terrain position': '',
      'Topographic position index (m)': '',
    })
    expect(rows[peak]).toMatchObject({
      'Source grid spacing (m)': '50',
      'Position radius (m)': '100',
      'Relief threshold (m)': '0.5',
      'Terrain position': 'ridge',
    })
    expect(Number(rows[pit]['Topographic position index (m)'])).toBe(mode.offsets[pit])
    expect(terrainImageNote(surface, display, { ...imageOptions, mode })).toContain('100 m radius · ±0.5 m')
    expect(reliefFaces(display, mode).some((face) => face.fill === 'rgb(160 160 160)')).toBe(true)
  })

  it('keeps the results round a small gap in the source and gives the gap itself none', () => {
    const { display, encode } = fixture()
    const gap = 15 * 32 + 16
    display.grid.values[gap] = NaN
    const mode = terrainLayer(display, surface, 'position', INITIAL_POSITION, encode)
    if (typeof mode === 'string' || mode.kind !== 'position') throw Error('Expected position')
    expect(mode.counts).toEqual({ ridge: 1, neutral: 193, hollow: 1 })
    expect(mode.classes[gap]).toBe('no-data')
  })

  it('changes class without changing the index and withholds results below the source spacing', () => {
    const { display, encode } = fixture()
    const at = (radiusM: number, thresholdM: number) => {
      const mode = terrainLayer(display, surface, 'position', { radiusM, thresholdM }, encode)
      if (typeof mode === 'string' || mode.kind !== 'position') throw Error('Expected position')
      return mode
    }
    const widerThreshold = at(100, 5)
    expect(widerThreshold.offsets).toEqual(at(100, 0.5).offsets)
    expect(widerThreshold.counts).toEqual({ ridge: 0, hollow: 0, neutral: 196 })
    expect(at(50, 0.5).counts.neutral).toBeGreaterThan(196)
    const unsupported = at(25, 0.5)
    expect(unsupported.offsets.every(Number.isNaN)).toBe(true)
    expect(unsupported.pixels.every((n) => n === 0)).toBe(true)
    expect(terrainLayer(display, surface, 'aspect', INITIAL_POSITION, encode)).toBe('aspect')
    expect(encode).toHaveBeenCalledTimes(4)
  })

  it('maps capacity to spill and exports the depth and volume per cell, preserving dry and missing cells', () => {
    const { display, centre, encode } = fixture()
    const mode = terrainLayer(display, surface, 'storage', INITIAL_POSITION, encode)
    if (typeof mode === 'string' || mode.kind !== 'storage') throw Error('Expected storage')
    const { dx, dy } = display.grid
    expect(mode.volumeM3).toBeCloseTo(3 * dx * dy)
    expect(mode.areaM2).toBeCloseTo(dx * dy)
    expect(mode.readAt(centre(pit))).toBe('Depth to spill · 3 m')
    expect(mode.readAt(centre(peak))).toBe('Depth to spill · 0 m')
    expect(mode.readAt(centre(0))).toBe('Depth to spill · No data')
    expect(mode.pixels[3]).toBe(0)
    expect(mode.pixels[7]).toBe(255)
    expect(mode.pixels.slice(4 * peak, 4 * peak + 4)).not.toEqual(mode.pixels.slice(4 * pit, 4 * pit + 4))
    const rows = csvParse(terrainCsv(surface, display, mode))
    const volume = 'Static depression storage per cell (m³)'
    expect(rows[0][volume]).toBe('')
    expect(rows[peak][volume]).toBe('0')
    expect(rows[pit]['Depth to spill (m)']).toBe('3')
    expect(Number(rows[pit][volume])).toBeCloseTo(mode.volumeM3)
    expect(terrainImageNote(surface, display, { ...imageOptions, mode })).toContain('Static depression storage')
  })
})
