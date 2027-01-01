import { describe, expect, it, vi } from 'vitest'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { lngLatToMercator } from '@pgmaps/geo-toolkit/terrain'
import { config } from 'maplibre-gl'
import { routeStyle } from '../routeStyle'
import { detailSize, maxzoom, minzoom, reliefTile } from './detailRelief'
import { height, ridgeRows, ridgeWidth, ridgeWindows, spacingAt, terrainElevation, width } from './terrainElevation'

vi.mock('../chart', async (load) => ({
  ...(await load<typeof import('../chart')>()),
  shadedRelief: () => ({ toDataURL: () => 'data:image/jpeg;base64,AA==' }),
}))

function location(lng: number, lat: number, z = maxzoom) {
  const [u, v] = lngLatToMercator(lng, lat).map((p) => p * 2 ** z)
  const x = Math.floor(u),
    y = Math.floor(v)
  const col = Math.floor((u - x) * detailSize),
    row = Math.floor((v - y) * detailSize)
  return { z, x, y, k: 4 * (row * detailSize + col) }
}

const fine = new Uint16Array(ridgeWidth * ridgeRows)
const tonopah = [-117.238, 38.072] as const

describe('USGS close-up relief on the trip and frame maps', () => {
  it('reads each distinct plateau at its own offset and scale in the packed grid', () => {
    for (const [i, block] of ridgeWindows.entries()) {
      // One synthetic, level plateau per window. Use exact multiples of
      // the 18 m overview interval, in the detail grid’s decimetres.
      const level = 50 + i * 4
      fine.fill(level * 180 - 1000, block.offset, ridgeWindows[i + 1]?.offset)
      const lng = (block.left + block.right) / 2,
        lat = (block.top + block.bottom) / 2
      expect(spacingAt(lng, lat)).toBe(block.scale === 10800 ? 10 : 30)
      for (const z of [minzoom, maxzoom]) {
        const { x, y, k } = location(lng, lat, z)
        const pixel = reliefTile(fine, z, x, y)!.slice(k, k + 4)
        const tint = (level - 46) / 110
        expect([...pixel]).toEqual([
          Math.round(25 + 64 * tint),
          Math.round(44 + 50 * tint),
          Math.round(46 + 39 * tint),
          255,
        ])
      }
    }
    expect(spacingAt(...tonopah)).toBe(375)
    const { x, y, z } = location(...tonopah)
    expect(reliefTile(fine, z, x, y)).toBeNull()
  })

  it('feathers into the regional background on all four sides', () => {
    const { left, right, top, bottom } = ridgeWindows[0]
    const alpha = (lng: number, lat: number) => {
      const { x, y, z, k } = location(lng, lat)
      return reliefTile(fine, z, x, y)?.[k + 3] ?? 0
    }
    const x = (left + right) / 2,
      y = (top + bottom) / 2
    for (const inset of [0, 0.004, 0.01]) {
      const values = [alpha(left + inset, y), alpha(right - inset, y), alpha(x, top - inset), alpha(x, bottom + inset)]
      if (inset === 0.004) expect(values.every((n) => n > 50 && n < 200)).toBe(true)
      else expect(values).toEqual(new Array(4).fill(inset ? 255 : 0))
    }
  })

  it('keeps the map, ride and camera on the fine grid through the Brunswick and Pine Nut overlap', () => {
    const [brunswick, pineNut] = ridgeWindows
    const lng = (pineNut.left + brunswick.right) / 2
    fine.fill(17000, brunswick.offset, pineNut.offset)
    fine.fill(26000, pineNut.offset, ridgeWindows[2].offset)
    const at = terrainElevation(new Uint8ClampedArray(width * height), fine)
    for (const [lat, metres] of [
      [pineNut.top - 0.002, 1700],
      [brunswick.bottom + 0.002, 2600],
    ]) {
      expect(at(lng, lat)).toBe(metres)
      const { x, y, z, k } = location(lng, lat)
      const pixels = reliefTile(fine, z, x, y)!
      expect(pixels[k + 3]).toBe(255)
      expect(pixels[k]).toBe(metres === 1700 ? 56 : 86)
    }
  })

  it('keeps a tilted plane lit across an internal tile seam', () => {
    const { left, right, top, bottom } = ridgeWindows[0]
    const { x, y, z } = location((left + right) / 2, (top + bottom) / 2)
    for (let i = 0; i < ridgeWindows[1].offset; i++) fine[i] = 16000 + 24 * (i % ridgeWidth)
    const a = reliefTile(fine, z, x, y)!,
      b = reliefTile(fine, z, x + 1, y)!
    const k = detailSize * (detailSize / 2) * 4
    const red = [a[k + detailSize * 4 - 8], a[k + detailSize * 4 - 4], b[k], b[k + 4]]
    expect(Math.min(...red)).toBeGreaterThan(90)
    expect(Math.max(...red) - Math.min(...red)).toBeLessThanOrEqual(1)
  })

  it('retains the regional fallback and shares recently shaded pixels across maps', async () => {
    const grid = { data: new Uint8ClampedArray(), at: () => 0 }
    expect(routeStyle(grid).light.sources['terrain-detail']).toBeUndefined()
    const bitmap = vi.fn(async (image: ImageData) => image)
    try {
      vi.stubGlobal('createImageBitmap', bitmap)
      vi.stubGlobal(
        'ImageData',
        class {
          constructor(readonly data: Uint8ClampedArray) {}
        },
      )
      const { light } = routeStyle({ ...grid, fine })
      expect(validateStyleMin(light)).toEqual([])
      const order = light.layers.map(({ id }) => id)
      expect(order.indexOf('terrain')).toBeLessThan(order.indexOf('terrain-detail'))
      expect(order.indexOf('terrain-detail')).toBeLessThan(order.indexOf('roads-track'))
      const { x, y, z } = location(-119.48069, 38.8579)
      const load = config.REGISTERED_PROTOCOLS['pgmaps-nevada']
      const request = { url: ['pgmaps-nevada:/', z, x, y].join('/') }
      await load(request, new AbortController())
      routeStyle({ ...grid, fine })
      await load(request, new AbortController())
      expect(bitmap.mock.calls[1][0].data).toBe(bitmap.mock.calls[0][0].data)
      const controller = new AbortController()
      controller.abort()
      await expect(load(request, controller)).rejects.toMatchObject({ name: 'AbortError' })
      expect(bitmap).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
