import { describe, expect, it, vi } from 'vitest'
import { aqmapApiPlugin } from './aqmapApiPlugin'
import { loadSmokeLayerData } from './aqmapSmokeAdapter'

vi.mock('./aqmapSmokeAdapter', () => ({
  loadSmokeLayerData: vi.fn(async () => ({ type: 'FeatureCollection', features: [] })),
}))

async function request(url: string) {
  const use = vi.fn()
  const configure = aqmapApiPlugin().configureServer
  if (typeof configure !== 'function') throw new Error('Missing AQMap middleware')
  Reflect.apply(configure, undefined, [{ middlewares: { use } }])
  const response = { statusCode: 0, setHeader: vi.fn(), end: vi.fn() }
  const next = vi.fn()
  await use.mock.calls[0][0]({ method: 'GET', url }, response, next)
  return { response, next }
}

describe('AQMap Vite routes', () => {
  it.each([
    '/data/smoke/modelled.json',
    '/data/smoke/visible.json?v=2',
    '/data/monitors/all.json',
    '/data/manifest.json',
  ])('leaves public file %s for Vite', async (url) => {
    const { response, next } = await request(url)
    expect(next).toHaveBeenCalledOnce()
    expect(response.end).not.toHaveBeenCalled()
  })

  it('still serves the dynamic smoke endpoints and rejects unknown file names', async () => {
    const { response, next } = await request('/data/smoke/modelled/geojson')
    expect(next).not.toHaveBeenCalled()
    expect(loadSmokeLayerData).toHaveBeenCalledWith('modelledSmoke')
    expect(response.setHeader).toHaveBeenCalledWith('Content-Type', 'application/geo+json; charset=utf-8')
    expect(response.statusCode).toBe(200)
    const unknown = await request('/data/smoke/unknown.json')
    expect(unknown.next).not.toHaveBeenCalled()
    expect(unknown.response.statusCode).toBe(404)
  })
})
