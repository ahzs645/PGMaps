import { describe, expect, it } from 'vitest'
import { crc32 } from '@/lib/bytes'
import { encodedImage, encodePng, withPngResolution } from './png'

async function inflate(bytes: Uint8Array) {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

describe('PNG encoder', () => {
  it('sets or replaces the print resolution without changing the image data', async () => {
    const raw = await encodePng(new Uint8ClampedArray([24, 128, 12, 255]), 1, 1)
    const png = new Blob([raw as BlobPart], { type: 'image/png' })
    const web = await withPngResolution(png, 75)
    const print = await withPngResolution(web, 150)
    for (const [file, density] of [
      [web, 2953],
      [print, 5906],
    ] as const) {
      const data = new Uint8Array(await file.arrayBuffer())
      const view = new DataView(data.buffer)
      expect(file.type).toBe('image/png')
      expect(data.slice(0, 33)).toEqual(raw.slice(0, 33))
      expect(String.fromCharCode(...data.slice(37, 41))).toBe('pHYs')
      expect([view.getUint32(41), view.getUint32(45), data[49]]).toEqual([density, density, 1])
      expect(view.getUint32(50)).toBe(crc32(data.subarray(37, 50)))
      expect(data.slice(54)).toEqual(raw.slice(33))
    }
    await expect(withPngResolution(new Blob([]), 75)).rejects.toThrow('PNG')
  })

  it('writes RGB for opaque images and RGBA otherwise, with Sub-filtered rows', async () => {
    const opaque = await encodePng(new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]), 2, 1)
    expect([...opaque.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(opaque[25]).toBe(2)
    const translucent = await encodePng(new Uint8ClampedArray([10, 20, 30, 216, 40, 50, 60, 0]), 2, 1)
    expect(translucent[25]).toBe(6)
    // IDAT starts after the 8-byte signature and the 25-byte IHDR chunk.
    const length = new DataView(translucent.buffer).getUint32(33)
    const raw = await inflate(translucent.slice(41, 41 + length))
    expect([...raw]).toEqual([1, 10, 20, 30, 216, 30, 30, 30, 40])
  })

  it('rejects pixels that do not match the size and passes encoded images through', async () => {
    await expect(encodePng(new Uint8ClampedArray(4), 2, 2)).rejects.toThrow()
    const url = { kind: 'url' as const, url: 'data:image/jpeg;base64,AA', format: 'JPEG' as const, width: 1, height: 1 }
    expect(await encodedImage(url)).toBe(url)
    const encoded = await encodedImage({
      kind: 'rgba',
      data: new Uint8ClampedArray([0, 0, 0, 255]),
      width: 1,
      height: 1,
    })
    expect(encoded.kind === 'url' && encoded.url.startsWith('data:image/png;base64,')).toBe(true)
  })
})
