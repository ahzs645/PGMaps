import { describe, expect, it } from 'vitest'
import type { GroundWindow } from '@pgmaps/geo-toolkit/terrain/dem-grid'
import { checkClosedMesh } from '@pgmaps/geo-toolkit/terrain/ground-block'
import { writeModel } from '@/lib/model3d/writeModel'
import { groundBlockModel, groundBlockPrint, printScalesFor, printWidthMm } from './groundBlockModel'

/** 500 m of rolling ground round Silbury Hill's place, 2 m cells, 140 to 160 m. */
const size = 251
const window: GroundWindow = {
  width: size,
  height: size,
  cellSizeMeters: 2,
  center: [-1.8575, 51.4157],
  bounds: [-1.8611, 51.4134, -1.8539, 51.418],
  centerCell: [125.2, 124.9],
  demZoom: 14,
  elevations: Float32Array.from(
    { length: size * size },
    (_, i) => 150 + 10 * Math.sin((i % size) / 20) * Math.cos(Math.floor(i / size) / 25),
  ),
}

/** An STL's triangles, read back by the format's own layout. */
function readStl(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset)
  const count = view.getUint32(80, true)
  expect(bytes.length).toBe(84 + 50 * count)
  const positions = new Float32Array(count * 9)
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true)
  const extent = [0, 1, 2].map((k) => {
    let low = Infinity,
      high = -Infinity
    for (let i = k; i < positions.length; i += 3) {
      low = Math.min(low, positions[i])
      high = Math.max(high, positions[i])
    }
    return [low, high]
  })
  return { positions, extent }
}

describe('groundBlockModel', () => {
  it('names its parts, places its base in the world and says what was done to the heights', () => {
    const { model, block } = groundBlockModel(window, { name: 'Silbury Hill', exaggeration: 2, attribution: 'Test' })!
    expect(model.parts.map((p) => p.name)).toEqual(['Ground', 'Sides and base'])
    expect(model.origin).toMatchObject({ kind: 'lonlat', longitude: -1.8575, latitude: 51.4157 })
    expect(model.origin.elevation).toBeCloseTo(block.baseElevation, 3)
    const notes = model.notes.join(' ')
    expect(notes).toMatch(/round block of ground 499 m across/)
    expect(notes).toMatch(/divide z by 2 /)
    expect(notes).toMatch(/Elevations: Test\./)
    expect(notes).not.toMatch(/filled in/)
    expect(
      groundBlockModel({ ...window, elevations: new Float32Array(size * size).fill(NaN) }, { name: 'x' }),
    ).toBeNull()
  })

  it('carries the drape into the glb on the ground only', () => {
    const image = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])
    const { model } = groundBlockModel(window, { name: 'x', drape: { image, mime: 'image/jpeg', unlit: true } })!
    expect(model.parts.map((p) => !!p.texture)).toEqual([true, false])
    const { bytes } = writeModel(model, 'glb').files[0]
    const json = JSON.parse(
      new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer).getUint32(12, true))),
    )
    expect(json.images).toHaveLength(1)
    expect(json.meshes[0].primitives[0].attributes).toHaveProperty('TEXCOORD_0')
    expect(json.meshes[1].primitives[0].attributes).not.toHaveProperty('TEXCOORD_0')
  })
})

describe('groundBlockPrint', () => {
  it.each(['round', 'square'] as const)('is one closed solid at the size it promises (%s)', (shape) => {
    const print = groundBlockPrint(window, { name: 'Silbury Hill', shape, exaggeration: 1.5, printScale: 2500 })!
    expect(print.file.files[0].name).toBe('Silbury-Hill-1-2500.stl')
    const { positions, extent } = readStl(print.file.files[0].bytes)
    const report = checkClosedMesh([{ positions }])
    expect(report).toMatchObject({ closed: true, badEdges: 0, collapsed: 0 })
    expect(report.volume).toBeGreaterThan(0)
    extent.forEach(([low, high], k) => expect(Math.abs(high - low - print.sizeMm[k])).toBeLessThan(0.1))
    expect(extent[2][0]).toBe(0)
    // About 500 m at 1:2,500 is 200 mm; 20 m of relief drawn 1.5× is 12 mm, on a 3 mm floor.
    expect(print.sizeMm[0]).toBeGreaterThan(195)
    expect(print.sizeMm[2]).toBeCloseTo(15, 0)
  })

  it('offers scales that fit a printer', () => {
    expect(printScalesFor(500)).toEqual([2500, 4000, 5000, 7500, 10_000])
    for (const width of [3, 60, 500, 2200, 30_000, 4_000_000]) {
      const scales = printScalesFor(width)
      expect(scales.length).toBeGreaterThan(0)
      for (const scale of scales) expect(printWidthMm(width, scale)).toBeLessThanOrEqual(210)
      expect(printWidthMm(width, scales[0])).toBeGreaterThanOrEqual(50)
    }
  })
})
