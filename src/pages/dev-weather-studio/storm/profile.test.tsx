import { readFileSync } from 'node:fs'
import { decode } from 'fast-png'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, expect, it, vi } from 'vitest'
import manifest from '../radar-volume/el-reno.json'
import type { RadarVolume } from '../radar-volume/types'
import * as ground from './ground'
import { hasTerrainProfile, KTLX_ANTENNA_METRES, terrainMetres, terrainProfile } from './profile'
import { SectionPlot } from './SectionPlot'
import { DEFAULT_STORM_SETTINGS } from './types'
import { radarCode } from './volume'

const png = decode(readFileSync(new URL('./el-reno-dem.png', import.meta.url)))
const dem = { width: png.width, height: png.height, metres: Float32Array.from(png.data, (n) => 256 + 1.25 * n) }
const ew = { ...DEFAULT_STORM_SETTINGS, section: 'ew' as const }

function replay(index = 0): RadarVolume {
  const { grid, site, source, frames } = manifest
  return {
    ...grid,
    bounds: grid.bounds as RadarVolume['bounds'],
    data: new Uint8Array(grid.width * grid.height * grid.depth),
    site,
    time: frames[index].time,
    sourceUrl: source + frames[index].filename,
  }
}

let view: ReactTestRenderer | undefined
afterEach(() => {
  act(() => view?.unmount())
  view = undefined
  vi.restoreAllMocks()
})

it('limits the antenna reference to the exact El Reno Level II archive and grid', () => {
  expect(KTLX_ANTENNA_METRES).toBe(388)
  for (const i of manifest.frames.keys()) expect(hasTerrainProfile(replay(i))).toBe(true)
  const volume = replay()
  expect(terrainMetres(volume, 0.5, 0.5)).toBeUndefined()
  vi.spyOn(ground, 'reliefElevation').mockReturnValue(dem)
  for (const other of [
    { ...volume, sourceUrl: undefined },
    { ...volume, time: replay(1).time },
    { ...volume, site: 'KOUN' },
    { ...volume, bottomKm: -1 },
    { ...volume, bounds: [-98.47, 35.1, -97.47, 35.9] as RadarVolume['bounds'] },
  ]) {
    expect(terrainMetres(other, 0.5, 0.5)).toBeUndefined()
    expect(terrainProfile(other, ew, dem)).toBeUndefined()
  }
})

it('samples the actual north-first 3DEP crop at SW-origin radar coordinates and clips at the image edges', () => {
  vi.spyOn(ground, 'reliefElevation').mockReturnValue(dem)
  const volume = replay()
  expect(terrainMetres(volume, 0, 0)).toBe(392.25)
  expect(terrainMetres(volume, 1, 1)).toBe(282.25)
  expect(terrainMetres(volume, 0.5, 0.5)).toBe(431)
  expect(terrainMetres(volume, NaN, 0.5)).toBeUndefined()
  expect(terrainMetres(volume, 0.5, 1.001)).toBeUndefined()
  const westEast = terrainProfile(volume, ew, dem)!
  const southNorth = terrainProfile(volume, { ...ew, section: 'ns' }, dem)!
  expect(westEast[0]).toBeCloseTo(490.624)
  expect(westEast[111]).toBeCloseTo(357.161)
  expect(southNorth[0]).toBeCloseTo(348.411)
  expect(southNorth[111]).toBeCloseTo(340.547)
  expect(westEast[56]).toBeCloseTo(429.654)
  expect(southNorth[56]).toBe(westEast[56])
  expect(terrainProfile(volume, { ...ew, section: 'level' }, dem)).toBeUndefined()
})

it('uses one keyboard and touch target for both plots and keeps radar heights antenna-relative', () => {
  vi.spyOn(ground, 'reliefElevation').mockReturnValue(dem)
  const volume = replay()
  volume.data[56 + volume.width * (56 + 2 * volume.height)] = radarCode(42)
  volume.data[volume.width * (56 + 2 * volume.height)] = radarCode(38)
  act(() => {
    view = create(<SectionPlot volume={volume} settings={ew} />)
  })
  const plot = view!.root.findByProps({ role: 'button' })
  const key = (key: string) =>
    act(() => plot.props.onKeyDown({ key, preventDefault: vi.fn(), stopPropagation: vi.fn() }))
  const rows = () =>
    view!.root
      .findByType('output')
      .findAllByType('span')
      .map((line) => line.children.join(''))
  key('Enter')
  expect(rows()).toContain('Column peak 42 dBZ · 1.0 km')
  expect(rows()).toContain('Ground ≈ 430 m ASL')
  expect(rows()).toContain('Peak ≈ 1.0 km above ground')
  key('ArrowLeft')
  expect(rows()).toContain('No valid radar returns')
  expect(rows()).toHaveLength(2)
  act(() =>
    plot.props.onClick({
      detail: 1,
      clientX: 0,
      clientY: 130,
      currentTarget: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 240, height: 138 }) },
    }),
  )
  expect(rows()).toContain('Ground ≈ 491 m ASL')
  expect(rows()).toContain('Column peak 38 dBZ · 1.0 km')
  expect(rows()).toContain('Peak ≈ 0.9 km above ground')
  key('Escape')
  expect(view!.root.findAllByType('output')).toHaveLength(0)
  act(() => view!.update(<SectionPlot volume={{ ...volume, sourceUrl: undefined }} settings={ew} />))
  expect(view!.root.findAllByType('svg')).toHaveLength(0)
})

it('keeps radar sections usable when relief is unavailable and skips the DEM for level cuts', async () => {
  const load = vi.spyOn(ground, 'loadRelief').mockRejectedValue(new Error('Unable to decode terrain'))
  const volume = replay()
  act(() => {
    view = create(<SectionPlot volume={volume} settings={{ ...ew, section: 'level' }} />)
  })
  expect(load).not.toHaveBeenCalled()
  await act(async () => view!.update(<SectionPlot volume={volume} settings={ew} />))
  expect(load).toHaveBeenCalledTimes(1)
  const root = view!.root
  expect(root.findAllByType('p').some((p) => p.children.join('').includes('terrain unavailable'))).toBe(true)
  expect(root.findAllByType('svg')).toHaveLength(0)
  act(() =>
    root.findByProps({ role: 'button' }).props.onClick({
      detail: 0,
      currentTarget: { getBoundingClientRect: () => ({}) },
    }),
  )
  expect(root.findByType('output').findByType('span').children).toEqual(['No valid radar returns'])
})
