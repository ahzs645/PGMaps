import { describe, expect, it, vi } from 'vitest'
import { paletteVisible, parsePalette, readPalette, readWxTools, reflectivityLegend } from './palette'
import { WXTOOLS_TABLES, wxtoolsUrl } from './wxtoolsTables'
import { paintRadar } from './useRadarMap'
import type { RadarVolume } from './types'

const frame: RadarVolume = {
  site: 'KTLX',
  time: '2013-05-31T23:32:59.087Z',
  width: 6,
  height: 1,
  depth: 1,
  bottomKm: 0,
  topKm: 1,
  bounds: [0, 0, 1, 1],
  // Missing, folded, -1, 0, 5 and 10 dBZ.
  data: new Uint8Array([0, 1, 64, 66, 76, 86]),
}

describe('Local reflectivity colour tables', () => {
  it('parses unsorted stops, two-colour gradients, solids and alpha in native dBZ', () => {
    const table = parsePalette(
      'Custom colours\r\nProduct: BR\r\nUnits: dBZ\r\n' +
        'SolidColor4: 10, 256, -10, 91, 32 ; fixed\r\n' +
        'Color4: 0 0 20 40 100  40 60 80 200 # gradient',
      'Test.pal',
    )
    const pixels = paintRadar(frame, 1, -10, false, table.colors)
    expect(Array.from(pixels.slice(0, 12))).toEqual(Array(12).fill(0))
    expect(Array.from(pixels.slice(12))).toEqual([0, 20, 40, 100, 20, 40, 60, 150, 255, 0, 91, 32])
    expect(
      paintRadar(frame, 1, 10, false, table.colors)
        .slice(0, 20)
        .every((v) => !v),
    ).toBe(true)
    expect(paintRadar(frame, 1, 0, true, table.colors).every((v) => !v)).toBe(true)
  })

  it('uses the last stop at a repeated value and preserves hard edges in the map and capture ramps', () => {
    const table = parsePalette('Step: 5\nColor: 0 0 0 0\nColor: 10 200 0 0\nSolidColor: 10 0 20 30', 'Local.pal')
    const pixels = paintRadar(frame, 1, 5, false, table.colors)
    expect(Array.from(pixels.slice(16))).toEqual([100, 0, 0, 255, 0, 20, 30, 255])
    const legend = reflectivityLegend(5, table)
    expect(legend.label).toContain('Local')
    expect(legend.stops[0]).toEqual({ value: 5, position: 0, color: '#640000ff' })
    expect(legend.stops[legend.stops.length - 1]).toEqual({ value: 80, position: 100, color: '#00141eff' })
    expect(legend.stops.filter((stop) => stop.value === 9.75).map((stop) => stop.color)).toEqual([
      '#be0000ff',
      '#00141eff',
    ])
    for (const { position, color } of legend.stops) expect(legend.gradient).toContain(color + ' ' + position + '%')
    expect(reflectivityLegend(22, null).stops[0]).toMatchObject({ value: 22, position: 0 })
    expect(reflectivityLegend(70, null).ticks.map((tick) => tick.value)).toEqual([70, 72, 74, 76, 78, 80])
  })

  it('retains explicit transparent intervals and notices a fully masked scale', () => {
    const table = parsePalette('SolidColor: 1 100 50 0\nSolidColor4: 5 0 0 0 0', 'Mask.pal')
    expect(paletteVisible(table.colors, 4.5)).toBe(true)
    expect(paletteVisible(table.colors, 5)).toBe(false)
    expect(reflectivityLegend(0, table).stops[0].color).toBe('#00000000')
    expect(() => parsePalette('Color: 95 0 10 90', 'Above.pal')).toThrow(/visible/)
  })

  it('rejects large inputs before reading, bad rows and incompatible units', async () => {
    const file = new File([new Uint8Array(65537)], 'Large.pal')
    const text = vi.spyOn(file, 'text')
    await expect(readPalette(file)).rejects.toThrow(/64 KiB/)
    expect(text).not.toHaveBeenCalled()
    await expect(readPalette(new File(['Color: 0 2 3 4'.padEnd(65536)], 'OK.pal'))).resolves.toMatchObject({
      name: 'OK.pal',
    })
    expect(() => parsePalette('Units: m/s\nColor: 0 1 1 1', 'Bad.pal')).toThrow(/dBZ/)
    expect(() => parsePalette('# Test\nColor: bad 1 2 3', 'Bad.pal')).toThrow(/Line 2/)
    expect(() => parsePalette('Color4: 10 1 2 3', 'Bad.pal')).toThrow(/Line 1/)
    expect(() => parsePalette('Not a colour table', 'Bad.pal')).toThrow(/no Color/)
  })
})

it('accepts only listed WxTools IDs and limits the response even without a Content-Length', async () => {
  const signal = new AbortController().signal
  const get = vi.fn().mockImplementation(() => new Response('Color: 0 3 6 9'))
  vi.stubGlobal('fetch', get)
  try {
    await expect(readWxTools('https://example.com/other.pal', signal)).rejects.toThrow(/listed/)
    expect(get).not.toHaveBeenCalled()
    expect(WXTOOLS_TABLES).toHaveLength(6)
    for (const entry of WXTOOLS_TABLES) {
      expect(wxtoolsUrl(entry.file)).toMatch(/^https:\/\/www\.wxtools\.org\/files\/reflectivity\/[\w-]+\.pal$/)
      expect(wxtoolsUrl(entry.page)).toBe('https://www.wxtools.org/reflectivity/' + entry.id)
      const table = await readWxTools(entry.id, signal)
      expect(table.source).toBe(entry)
      expect(table.name).toBe(entry.name)
      expect(reflectivityLegend(5, table).stops[0].color).toBe('#030609ff')
      expect(get).toHaveBeenLastCalledWith(wxtoolsUrl(entry.file), {
        signal,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
    }
    const cancel = vi.fn()
    get.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(65536))
            controller.enqueue(new Uint8Array(1))
          },
          cancel,
        }),
      ),
    )
    await expect(readWxTools('dark-z', signal)).rejects.toThrow(/64 KiB/)
    expect(cancel).toHaveBeenCalledOnce()
    get.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await expect(readWxTools('awips', signal)).rejects.toThrow(/HTTP 404/)
  } finally {
    vi.unstubAllGlobals()
  }
})
