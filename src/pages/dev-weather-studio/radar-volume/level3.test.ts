import { afterEach, describe, expect, it, vi } from 'vitest'
import { codes, decodeStation, listing, loadStation, type Product } from './level3'
import { stationGate, stationPixels, stationScale } from './level3View'

const at = Date.parse('2024-10-10T00:17:23Z')
const key = (product: Product) => 'ATX_' + product + '_2024_10_10_00_17_23'
const request = { site: 'KATX', product: 'N0C', at, reference: 'N0B' } as const

/** Two synthetic beams across north and east, using the public packet formats. */
function message(product: Product, tilt = 5) {
  const packed = product === 'N0S'
  const stride = packed ? 8 : 10
  const header = new TextEncoder().encode('SDUS86 KSEW 100017\r\r\n' + product + 'ATX\r\r\n')
  const bytes = new Uint8Array(header.length + 150 + 2 * stride)
  bytes.set(header)
  const v = new DataView(bytes.buffer, header.length)
  v.setUint16(0, codes[product])
  v.setUint32(8, v.byteLength)
  v.setInt16(18, -1)
  v.setUint16(40, Math.floor(at / 86400000) + 1)
  v.setUint32(42, (at % 86400000) / 1000)
  v.setInt16(58, tilt)
  if (packed) {
    for (let i = 1; i <= 14; i++) v.setUint16(60 + 2 * i, i <= 7 ? 0x100 + 8 - i : 0x200 + i - 8)
  } else if (product === 'N0B' || product === 'N0G') {
    v.setInt16(60, product === 'N0B' ? -320 : -635)
    v.setUint16(62, 5)
    v.setUint16(64, 254)
  } else {
    v.setFloat32(60, 300)
    v.setFloat32(64, -60.5)
    v.setUint16(70, 255)
    v.setUint16(72, 2)
  }
  v.setUint32(108, 60)
  v.setInt16(120, -1)
  v.setUint16(122, 1)
  v.setUint16(136, packed ? 0xaf1f : 16)
  v.setUint16(140, 4)
  v.setUint16(148, 2)
  for (let i = 0; i < 2; i++) {
    const p = 150 + stride * i
    v.setUint16(p, packed ? 1 : 4)
    v.setUint16(p + 2, i === 0 ? 3595 : 895)
    v.setUint16(p + 4, 10)
    bytes.set(packed ? [0x21, 0x2f] : [0, 1, 129, 220 + i], header.length + p + 6)
  }
  return bytes
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Independent Level III comparison', () => {
  it('selects one preceding scan across midnight and rejects nearby station or product names', () => {
    const index = listing(request)
    expect(index.url).toContain('start-after=ATX_N0C_2024_10_09_21_17_22')
    const previous = 'ATX_N0C_2024_10_09_23_57_00'
    const listingXml = [previous, 'ATX_N0C_2024_10_10_00_18_00', key('N0G'), key('N0C').replace('ATX', 'TLX')]
      .map((k) => '<Key>' + k + '</Key>')
      .join('')
    expect(index.select(listingXml)).toBe(previous)
    expect(() => index.select('<Key>ATX_N0C_2024_10_09_21_16_58</Key>')).toThrow(/three hours/)
    expect(() => listing({ ...request, site: 'KATX/' })).toThrow(/station/)
  })
  it('preserves measured beam azimuths, scaling, missing flags and unsampled gaps', async () => {
    const scan = await decodeStation(message('N0C'), key('N0C'), 'N0C')
    expect(scan.time).toBe('2024-10-10T00:17:23.000Z')
    expect(stationGate(scan, -0.001, 0.81)).toBe(220)
    expect(stationGate(scan, 0.81, 0)).toBe(221)
    expect(stationGate(scan, 0, -0.81)).toBe(0)
    const view = stationPixels(scan, 1, 5)
    expect(view.labels[0]).toBe('No data')
    expect(view.labels[1]).toBe('Range folded')
    expect(view.labels[220]).toBe('0.935')
    expect(view.pixels[11]).toBe(255)
    expect(view.pixels[91]).toBe(0)
    const base = await decodeStation(message('N0G'), key('N0G'), 'N0G')
    expect(base.values[129]).toBe(0)
    expect(base.values[220]).toBe(45.5)
    const hydro = await decodeStation(message('N0H'), key('N0H'), 'N0H')
    expect(stationScale(hydro).labels[150]).toBe('Range folded')
    expect(stationScale(hydro).labels[120]).toBe('Giant hail')
  })
  it('expands product 56 nibble runs into one-kilometre bins with signed knot-class labels', async () => {
    const scan = await decodeStation(message('N0S'), key('N0S'), 'N0S')
    expect(Array.from(scan.data)).toEqual([1, 1, 15, 15, 1, 1, 15, 15])
    expect(stationGate(scan, 0, 1.9)).toBe(1)
    const scale = stationScale(scan)
    expect(scale.labels[1]).toBe('-7 kt class')
    expect(scale.labels[15]).toBe('Range folded')
    expect(scale.ticks.map((t) => t.value)).toEqual([-7, -4, 0, 3, 6])
    const invalid = message('N0S')
    invalid[invalid.length - 1] = 0xff
    await expect(decodeStation(invalid, key('N0S'), 'N0S')).rejects.toThrow(/mismatched/)
  })
  it('requires the exact station, product and time when pairing, leaving a valid primary usable on mismatch', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.includes('?')) return new Response('<Key>' + key('N0C') + '</Key>')
      return new Response(url.endsWith(key('N0B')) ? message('N0B', 15) : message('N0C'))
    })
    vi.stubGlobal('fetch', get)
    const result = await loadStation(request)
    expect(result.scan.product).toBe('N0C')
    expect(result.reference).toBeUndefined()
    expect(result.warning).toContain('N0B')
    expect(get).toHaveBeenCalledTimes(3)
    expect(get.mock.calls[2][0]).toMatch(/ATX_N0B_2024_10_10_00_17_23$/)
    await expect(decodeStation(message('N0C'), key('N0C').replace('ATX', 'TLX'), 'N0C')).rejects.toThrow(/station/)
    await expect(decodeStation(message('N0C'), key('N0C').replace('_23', '_24'), 'N0C')).rejects.toThrow(/mismatched/)
    vi.stubGlobal('fetch', async () => new Response(new Uint8Array(193 * 1024)))
    await expect(loadStation(request)).rejects.toThrow(/too large/)
  })
})
