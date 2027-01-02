import { act, create } from 'react-test-renderer'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { Cloud } from '../cloud'
import { PLOTS } from '../usePlot'
import type { Surface } from './drape'
import { basemapSettings } from './settings'
import { useBasemap, type Basemap } from './useBasemap'

const drape = vi.hoisted(() => ({ loadSurface: vi.fn(), drawImagery: vi.fn(), drawRelief: vi.fn() }))
vi.mock('./drape', () => drape)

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
const surface = {
  positions: new Float32Array(9),
  uvs: new Float32Array(6),
  terrain: { window: {}, reference: 700 },
} as Surface
const photo = { image: { name: 'photo' }, missing: 0, undated: 0, capture: null, release: { date: '2024-10-10' } }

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
  drape.loadSurface.mockResolvedValue(surface)
  drape.drawImagery.mockImplementation(async (_place, _day, _signal, show) => show(photo, true))
  drape.drawRelief.mockResolvedValue({ name: 'relief' })
})
afterEach(() => {
  act(() => view.unmount())
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('never requests anything for a local file, whatever the link or the row asks for', async () => {
  await open(local, '#with=basemap&ground=terrain', true)
  act(() => layer.show(true))
  act(() => layer.retry())
  await settle()
  expect([layer.available, layer.visible, layer.ground, layer.loading]).toEqual([false, false, null, false])
  expect(request).not.toHaveBeenCalled()
  for (const call of Object.values(drape)) expect(call).not.toHaveBeenCalled()
  expect(basemapSettings(local, '#ground=terrain')).toBe('')
})

it('waits to be switched on, then drapes the imagery and credits it', async () => {
  await open(core)
  expect(drape.loadSurface).not.toHaveBeenCalled()
  act(() => layer.show(true))
  expect(layer.loading).toBe(true)
  await settle()
  expect(layer.ground).toMatchObject({ positions: surface.positions, image: photo.image, opacity: 1 })
  expect(layer.loading).toBe(false)
  expect(layer.legend).toContain('Esri')
  const { ground } = layer
  act(() => layer.show(false))
  expect(layer.ground).toBeNull()
  act(() => layer.show(true))
  await settle()
  expect(layer.ground).toEqual(ground)
  expect(drape.drawImagery).toHaveBeenCalledTimes(1)
})

it('keeps the last picture until the next one is ready, and heights are read once', async () => {
  await open(core, '', true)
  let finish = (_image: unknown) => {}
  drape.drawRelief.mockReturnValue(new Promise((done) => (finish = done)))
  act(() => layer.choose('terrain'))
  await settle()
  expect([layer.loading, layer.shown]).toEqual([true, 'imagery'])
  expect(layer.ground?.image).toBe(photo.image)
  await act(async () => finish({ name: 'relief' }))
  await settle()
  expect([layer.loading, layer.shown, layer.code]).toEqual([false, 'terrain', '&ground=terrain'])
  expect(layer.ground?.image).toEqual({ name: 'relief' })
  expect(drape.loadSurface).toHaveBeenCalledTimes(1)
})

it('drops a stale load, shows an error in place of a blank and tries again', async () => {
  drape.drawImagery.mockImplementation(() => new Promise(() => {}))
  await open(core, '', true)
  const signal = drape.drawImagery.mock.calls[0][2] as AbortSignal
  act(() => layer.choose('terrain'))
  expect(signal.aborted).toBe(true)
  await settle()
  drape.drawImagery.mockRejectedValue(Error('Esri returned HTTP 503.'))
  act(() => layer.choose('imagery'))
  await settle()
  expect(layer.error).toBe('Esri returned HTTP 503.')
  expect(layer.shown).toBe('terrain')
  expect(layer.ground).not.toBeNull()
  drape.drawImagery.mockImplementation(async (_place, _day, _signal, show) => show(photo, true))
  act(() => layer.retry())
  await settle()
  expect([layer.error, layer.shown]).toEqual([null, 'imagery'])
})

it('reads the choice from a link and leaves the default out', async () => {
  expect(basemapSettings(core, '#with=basemap&ground=terrain')).toBe('&ground=terrain')
  expect(basemapSettings(core, '#with=basemap&ground=imagery')).toBe('')
  expect(basemapSettings(core, '#with=basemap&ground=<x>')).toBe('')
  await open(core, '#with=basemap&ground=terrain', true)
  expect([layer.picture, layer.code]).toEqual(['terrain', '&ground=terrain'])
  expect(drape.drawImagery).not.toHaveBeenCalled()
})
