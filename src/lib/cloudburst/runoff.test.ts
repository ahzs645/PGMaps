import { describe, expect, it } from 'vitest'
import { destinations, gallery, home, neighbourhood, parseView, viewHash, volumeLabel } from './model'
import { Runoff } from './runoff'
import { ChannelField } from './current'

describe('Cloudburst views', () => {
  it('round trips the shared Prince George link and every preset', () => {
    expect(parseView('#16.09/53.915039/-122.800525')).toEqual(neighbourhood)
    expect(parseView('#12.40/53.915039/-122.790500')).toEqual(home)
    for (const p of gallery) expect(parseView(viewHash(p))).toEqual({ lat: p.lat, lon: p.lon, zoom: p.zoom })
  })
  it('finds gallery destinations, coordinates and the original link without fetching it', () => {
    expect(destinations('manoa')[0].name).toBe('Mānoa Valley')
    expect(destinations('53.9, -122.8')[0]).toMatchObject({ lat: 53.9, lon: -122.8, zoom: 13 })
    expect(destinations('https://tactile.earth/cloudburst/#16.09/53.915039/-122.800525')[0]).toMatchObject(
      neighbourhood,
    )
    expect(destinations('95, -200')).toEqual([])
  })
  it('pairs imperial elevations with acre-feet for the rain reading', () => {
    expect(volumeLabel(1233.4818375, 'ft')).toBe('1 ac-ft')
    expect(volumeLabel(5.1, 'm')).toBe('5 m³')
  })
  it('rejects incomplete, non-finite, out-of-range and unrelated anchors', () => {
    for (const hash of ['#main-content', '#-1/0/0', '#12//4', '#12/89/1', '#12/0/181', '#12/0/NaN', '#15/1/2/3']) {
      expect(parseView(hash)).toBeUndefined()
    }
  })
})
describe('Surface flow', () => {
  it('uses GeoToolkit drainage for diagonal channels and reports moving water separately from depth', () => {
    const ground = new Float32Array(49).fill(10)
    ground[24] = 8
    ground[32] = 4
    ground[40] = 2
    ground[48] = 0
    const flow = new Runoff(ground, 2)
    expect(flow.downstream[24]).toBe(32)
    flow.water[24] = 1
    flow.step()
    expect(flow.east[24]).toBeGreaterThan(0)
    expect(flow.south[24]).toBe(flow.east[24])
    expect(flow.water[32]).toBeGreaterThan(0)
    expect(flow.water[40]).toBe(0)
    expect(flow.volume).toBeCloseTo(4 * 0.9985, 4)
    flow.drain()
    expect(flow.east[24]).toBe(0)
    expect(flow.south[24]).toBe(0)
  })
  it('moves water downslope without creating water or transferring it twice', () => {
    const heights = Float32Array.from({ length: 121 }, (_, i) => 11 - (i % 11))
    const flow = new Runoff(heights, 4)
    flow.water[60] = 1
    flow.step()
    expect(flow.water[61]).toBeGreaterThan(flow.water[59])
    expect(flow.water[62]).toBe(0)
    expect(flow.volume).toBeCloseTo(16 * 0.9985, 4)
    for (let i = 0; i < 120; i++) flow.step()
    expect(flow.volume).toBeLessThan(0.01)
  })
  it('ponds in a pit, spills only once full, and drains completely', () => {
    const h = new Float32Array(49).fill(1)
    h[24] = 0
    const flow = new Runoff(h, 2)
    flow.rain(0.5, 0.5, 0.08, 0.5)
    flow.step()
    expect(flow.water[23]).toBe(0)
    expect(flow.volume).toBeCloseTo(2, 2)
    flow.rain(0.5, 0.5, 0.08, 1)
    flow.step()
    expect(flow.water[23]).toBeGreaterThan(0)
    expect(flow.water[23]).toBe(flow.water[25])
    expect(flow.water[17]).toBe(flow.water[31])
    flow.drain()
    expect(flow.volume).toBe(0)
    expect(flow.remaining).toBe(0)
    expect(flow.water.every((v) => v === 0)).toBe(true)
  })
  it('leaves a continuous pour trail while keeping the same amount of rain per frame', () => {
    const a = new Runoff(new Float32Array(65 * 65), 1)
    const b = new Runoff(new Float32Array(65 * 65), 1)
    a.pour(0.2, 0.5, 0.8, 0.5, 0.07, 0.1)
    b.pour(0.5, 0.5, 0.5, 0.5, 0.07, 0.1)
    const total = (flow: Runoff) => flow.water.reduce((s, h) => s + h, 0)
    expect(a.water.slice(32 * 65 + 13, 32 * 65 + 52).every((h) => h > 0)).toBe(true)
    expect(total(a) / total(b)).toBeCloseTo(1, 2)
  })
  it('applies a distributed soak, and bounds water at the edge', () => {
    const flow = new Runoff(new Float32Array(81), 1)
    flow.soak(0.12)
    expect(flow.water.every((v) => v > 0)).toBe(true)
    flow.rain(1, 0, 0.2, 0.3)
    flow.step()
    expect(flow.water.every((v) => Number.isFinite(v) && v >= 0)).toBe(true)
    expect(flow.remaining).toBe(1)
    for (let i = 0; i < 20; i++) flow.step()
    expect(flow.remaining).toBeLessThan(1)
  })
})

describe('River currents', () => {
  it('follows the closest directed segment through a bend and ignores zero-length geometry', () => {
    const field = new ChannelField(33)
    field.segment(0, 0, 0, 0)
    field.segment(-1, 0.25, 0.5, 0.25)
    field.segment(0.5, 0.25, 0.5, 1.2)
    const current = (x: number, y: number) => {
      const i = 4 * (x + y * field.size)
      return Array.from(field.pixels.slice(i, i + 3))
    }
    expect(current(1, 8)).toEqual([255, 128, 255])
    expect(current(16, 25)).toEqual([128, 255, 255])
    expect(current(32, 31)).toEqual([0, 0, 0])
  })
})
