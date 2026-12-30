import { replayPath } from '../testing/replayPath'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { expect, it } from 'vitest'
import { fieldColor } from '../fields/scales'
import { decodeInterior } from '../forecast/interior'
import { humidityVolume } from './humidity'
import { terrainGeometry } from './profile'
import { DEFAULT_CAMERA, domainKm, projection } from './projection'
import { columnReading, sectionCaption, sliceReading } from './section'
import { drawSoftware } from './software'
import { clearTerrain, groundHit } from './terrainSurface'
import { HUMIDITY_PALETTE, humidityColour, packVolume } from './transfer'
import { DEFAULT_STORM_SETTINGS, type StormSettings } from './types'
import { displaySettings, pickEcho, summarize } from './volume'

// Two off-centre soundings from 03 UTC. Source rows are numbered from the north.
const archive = readFileSync(replayPath('hrdps-interior.bin.gz'))
const volume = humidityVolume(decodeInterior(gunzipSync(archive)).atmosphere!(0))
const terrain = terrainGeometry(volume)!
const settings = { ...DEFAULT_STORM_SETTINGS, grid: false, humidityThreshold: 95 }

function sounding(col: number, row: number) {
  const x = (col + 0.5) / 121
  const y = 1 - (row + 0.5) / 97
  const view = projection(domainKm(volume, 4), { ...DEFAULT_CAMERA, pitch: 90, flight: [x, y, 0.95] }, 1, 1)
  return {
    x,
    y,
    view,
    voxel: (metres: number) => col + 121 * (96 - row + 97 * ((metres - 100) / 200)),
    pick: (options: StormSettings) => pickEcho(volume, options, view, view.cx, view.cy, terrain),
  }
}

it('selects actual RH maxima and respects the cut plane without clipping the full-column readout', () => {
  // At this point 750 hPa is 2249 m (99.1%) and 700 hPa is 2784 m (96.3%).
  // At 2300 m ASL the interpolated RH is 98.833%, rounded to 99% for display.
  const { voxel, pick } = sounding(34, 21)
  expect(summarize(volume)).toEqual({ maximum: 100, peakIndex: 139060, echoTopKm: null })
  expect(pick({ ...settings, humidityThreshold: 99 })).toBe(voxel(2300))
  expect(pick({ ...settings, humidityThreshold: 100 })).toBeNull()
  const cut = { ...settings, section: 'level' as const, cut: 19 }
  expect(sectionCaption(volume, cut)).toBe('2.1 km ASL')
  expect(pick(cut)).toBe(voxel(2100))
  expect(sliceReading(volume, voxel(2100))).toBe('95.5% RH · 2.1 km ASL')
  expect(columnReading(volume, voxel(2100), cut)).toEqual({
    location: '54.518°, -123.741°',
    lines: ['Column peak 99% RH · 2.3 km ASL', 'Highest ≥95% RH · 2.7 km ASL'],
    peakIndex: voxel(2300),
  })
})

it('keeps the gap above high terrain empty even at a zero RH threshold', () => {
  const { x, y, voxel, pick } = sounding(102, 79)
  // Terrain is at 1629 m, but the lowest supported pressure surface is at 2294 m.
  const hit = groundHit(terrain, x, y, 1, 0, 0, -1)
  expect(Math.abs((1 - hit) * 11000 - 1629)).toBeLessThan(15)
  const eye = clearTerrain({ ...DEFAULT_CAMERA, flight: [x, y, 0.01] }, terrain)
  expect(eye.flight![2] * 11000).toBeCloseTo(1629 + 120)
  const cut = { ...settings, section: 'level' as const, humidityThreshold: 0, cut: 19 }
  expect(pick(cut)).toBeNull()
  expect(sliceReading(volume, voxel(2100))).toBe('No RH data · 2.1 km ASL')
  expect(pick({ ...cut, cut: 20 })).toBe(voxel(2300))
})

it('packs RH and validity independently, without generating precipitation or cloud opacity', () => {
  const { voxel } = sounding(34, 21)
  const raw = { ...settings, rain: true, lightning: true, cores: true, wind: true }
  const applied = displaySettings(volume, raw)
  expect(applied).toMatchObject({
    threshold: 95,
    style: 'reflectivity',
    rain: false,
    lightning: false,
    cores: false,
    wind: true,
  })
  expect(displaySettings(volume, { ...raw, humidityStyle: 'white' }).style).toBe('cloud')
  const packed = packVolume(volume, true, applied.threshold)
  const channels = (metres: number) => {
    const index = 4 * voxel(metres)
    return [packed[index], packed[index + 1], packed[index + 3]]
  }
  expect(channels(900)).toEqual([0, 0, 0])
  expect(channels(2300)).toEqual([200, 255, 0])
  // The shader still needs the model value below the display threshold for filtering.
  expect(channels(2900)).toEqual([191, 255, 0])
  const mapColour = fieldColor('humidity')
  const pixels = new Uint32Array(HUMIDITY_PALETTE.buffer)
  expect([pixels[0], pixels[1], pixels[203], pixels[255]]).toEqual([0, 0, 0, 0])
  for (const rh of [0, 45, 94.5, 99, 100]) expect(pixels[2 * rh + 2]).toBe(mapColour(rh))
  expect(humidityColour(100)).toEqual([113, 46, 157])
})

it('uses the same inclusive RH cutoff and appearance selection in the CPU renderer', () => {
  const { view } = sounding(34, 21)
  function render(humidityThreshold: number, humidityStyle: StormSettings['humidityStyle']) {
    const data = new Uint8ClampedArray(4)
    const canvas = {
      width: 1,
      height: 1,
      getContext: () => ({ createImageData: () => ({ data }), putImageData: () => {} }),
    } as unknown as HTMLCanvasElement
    drawSoftware(canvas, {
      volume,
      projection: view,
      settings: displaySettings(volume, { ...settings, humidityThreshold, humidityStyle }),
      terrain,
      image: null,
      gridKm: 1,
      interactive: false,
    })
    return [...data]
  }
  const ground = render(100, 'humidity')
  expect(ground).toEqual(render(100, 'white'))
  const colour = render(99, 'humidity')
  expect(colour).not.toEqual(ground)
  expect(colour).not.toEqual(render(99, 'white'))
})
