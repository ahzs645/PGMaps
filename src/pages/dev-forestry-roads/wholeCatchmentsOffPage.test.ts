import { encode } from 'fast-png'
import { describe, expect, it } from 'vitest'
import { decodeTerrariumPng } from './wholeCatchmentsOffPage'

describe('decodeTerrariumPng', () => {
  it('decodes Terrarium heights and leaves transparent cells missing', async () => {
    // Terrarium: (r × 256 + g + b / 256) − 32768. 128,0,0 is 0 m; 129,44,128 is 300.5 m.
    const data = Uint8Array.from([128, 0, 0, 255, 129, 44, 128, 255, 0, 0, 0, 0, 127, 255, 0, 255])
    const png = encode({ width: 2, height: 2, data, channels: 4, depth: 8 })
    const values = await decodeTerrariumPng(
      png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer,
    )
    expect(values[0]).toBe(0)
    expect(values[1]).toBeCloseTo(300.5, 5)
    expect(values[2]).toBeNaN()
    expect(values[3]).toBe(-1)
  })
})
