import { act, create } from 'react-test-renderer'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { Cloud } from '../cloud'
import { PLOTS } from '../usePlot'
import { basemapSettings } from './settings'
import { useBasemap, type Basemap } from './useBasemap'

const source = vi.hoisted(() => ({ findImagery: vi.fn(), detailZoom: vi.fn() }))
vi.mock('./imagery', () => source)

const core: Cloud = {
  id: PLOTS[0],
  label: 'Core',
  size: 50,
  crs: 3157,
  sourceCount: 1,
  origin: [516400, 5975500],
  positions: new Float32Array(3),
  ids: new Uint32Array(1),
  source: 'fixture',
  heightRange: [0, 20],
  models: [],
}
const local: Cloud = { ...core, local: { normalized: true, format: 3, originZ: 0, segments: false, withheld: 0 } }
const photo = { release: { id: '1', date: '2024-10-10', tiles: 'x' }, capture: { date: '2024-09-01' }, undated: 0 }

let layer: Basemap
let view: ReturnType<typeof create>
const request = vi.fn()
// The hook loads its parts on demand. With them loaded here, only promises are left to wait for.
beforeAll(async () => void (await import('./place')))
const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 20)))
async function open(cloud: Cloud, hash = '', start = false) {
  function Probe({ see }: { see: (next: Basemap) => void }) {
    see(useBasemap(cloud, { hash, start }))
    return null
  }
  act(() => void (view = create(<Probe see={(next) => void (layer = next)} />)))
  await settle()
}
beforeEach(() => {
  vi.stubGlobal('fetch', request)
  source.findImagery.mockResolvedValue(photo)
  source.detailZoom.mockResolvedValue(20)
})
afterEach(() => {
  act(() => view.unmount())
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('never gives a local file a place, whatever the link or the row asks for', async () => {
  await open(local, '#with=basemap&ground=map', true)
  act(() => layer.show(true))
  act(() => layer.retry())
  await settle()
  expect([layer.available, layer.visible, layer.place, layer.loading]).toEqual([false, false, null, false])
  expect(request).not.toHaveBeenCalled()
  expect(source.findImagery).not.toHaveBeenCalled()
  expect(basemapSettings(local, '#ground=map')).toBe('')
})

it('waits to be switched on, then has a place and the photo closest to the survey', async () => {
  await open(core)
  expect(source.findImagery).not.toHaveBeenCalled()
  act(() => layer.show(true))
  expect(layer.loading).toBe(true)
  await settle()
  expect(layer.place?.lngLat[0]).toBeCloseTo(-122.75, 1)
  expect(layer.imagery).toMatchObject({ ...photo, sharp: 20 })
  expect([layer.loading, layer.legend]).toEqual([false, 'Photo of 2024-09-01'])
  act(() => layer.show(false))
  expect([layer.place, layer.legend]).toEqual([null, undefined])
  act(() => layer.show(true))
  await settle()
  expect(source.findImagery).toHaveBeenCalledTimes(1)
})

it('asks Esri for nothing while the map is chosen, and drops a search that is no longer wanted', async () => {
  await open(core, '#with=basemap&ground=map', true)
  expect([layer.picture, layer.code, layer.loading]).toEqual(['map', '&ground=map', false])
  expect(layer.place).not.toBeNull()
  expect(source.findImagery).not.toHaveBeenCalled()
  source.findImagery.mockReturnValue(new Promise(() => {}))
  act(() => layer.choose('imagery'))
  await settle()
  const signal = source.findImagery.mock.calls[0][2] as AbortSignal
  act(() => layer.choose('map'))
  expect(signal.aborted).toBe(true)
})

it('keeps the map when the imagery fails, and tries again', async () => {
  source.findImagery.mockRejectedValue(Error('Esri returned HTTP 503.'))
  await open(core, '', true)
  expect(layer.error).toBe('Esri returned HTTP 503.')
  expect(layer.place).not.toBeNull()
  source.findImagery.mockResolvedValue(photo)
  act(() => layer.retry())
  await settle()
  expect([layer.error, layer.imagery?.release]).toEqual([null, photo.release])
})

it('gives the scene its own canvas back when the map cannot be drawn', async () => {
  await open(core, '', true)
  act(() => layer.fail('The map could not be drawn.'))
  expect([layer.place, layer.error]).toEqual([null, 'The map could not be drawn.'])
  act(() => layer.retry())
  expect(layer.place).not.toBeNull()
})

it('reads the choice from a link and leaves the default out', () => {
  expect(basemapSettings(core, '#with=basemap&ground=map')).toBe('&ground=map')
  expect(basemapSettings(core, '#with=basemap&ground=imagery')).toBe('')
  expect(basemapSettings(core, '#with=basemap&ground=<x>')).toBe('')
})
