import { brotliCompressSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { projectionDefinition } from '@/lib/geo/projectedCrs'
import { channelFor, pointColors } from '../../attributes'
import type { PlotResponse } from '../../load.worker'
import { NO_FILTERS, pointGeometry, selectRows } from '../../sceneData'
import { sceneCsv } from '../../sceneExport'
import { decodePotree, describePotree, openPotree, potreeFiles, type PotreeFocus } from './index'

function field(name: string, type: string, elementSize: number, numElements = 1) {
  return { name, type, elementSize, numElements, size: elementSize * numElements }
}
const position = field('position', 'int32', 4, 3)
const colour = field('rgb', 'uint16', 2, 3)
function fixture(payload: ArrayBuffer, attributes = [position], count = 1, extra: Record<string, unknown> = {}) {
  const metadata = new File(
    [
      JSON.stringify({
        version: '2.0',
        name: 'Local test',
        encoding: 'DEFAULT',
        projection: 'EPSG:3005',
        points: 999999,
        offset: [100, 200, 0],
        scale: [0.001, 0.001, 0.001],
        boundingBox: { min: [100, 200, -1], max: [1100, 1200, 999] },
        hierarchy: { firstChunkSize: 22 },
        attributes,
        ...extra,
      }),
    ],
    'metadata.json',
  )
  const header = new DataView(new ArrayBuffer(22))
  header.setUint8(1, 1)
  header.setUint32(2, count, true)
  header.setBigUint64(6, 13n, true)
  header.setBigUint64(14, BigInt(payload.byteLength), true)
  return {
    metadata,
    hierarchy: new File([header.buffer], 'hierarchy.bin'),
    octree: new File([new Uint8Array(13), payload, new Uint8Array(100)], 'octree.bin'),
  }
}

// Deliberately simple, independent Morton encoder for synthetic root columns.
function word(values: number[]) {
  let result = 0n
  for (let axis = 0; axis < 3; axis++)
    for (let bit = 0; bit < 16; bit++) result |= BigInt((values[axis] >>> bit) & 1) << BigInt(3 * bit + axis)
  return result
}
function compress(bytes: ArrayBuffer) {
  return Uint8Array.from(brotliCompressSync(new Uint8Array(bytes))).buffer
}
const normalized = { normalized: true }

describe('local Potree 2 root reader', () => {
  it('matches the three files in any order and reads only the 22-byte header and requested payload', async () => {
    const f = fixture(new ArrayBuffer(12))
    const files = potreeFiles([f.hierarchy, f.octree, f.metadata])
    expect(() => potreeFiles([f.metadata, f.hierarchy])).toThrow(/one Potree/)
    expect(() => potreeFiles([f.metadata, f.hierarchy, f.hierarchy])).toThrow(/one Potree/)
    const header = vi.spyOn(f.hierarchy, 'slice')
    const payload = vi.spyOn(f.octree, 'slice')
    const all = vi.spyOn(f.octree, 'arrayBuffer')
    expect(await describePotree(files)).toMatchObject({
      name: 'Local test',
      epsg: 3005,
      encoding: 'DEFAULT',
      points: 999999,
      rootCount: 1,
      attributes: ['position'],
    })
    expect(header).toHaveBeenCalledWith(0, 22)
    expect(payload).not.toHaveBeenCalled()
    const cloud = await decodePotree(files, normalized)
    expect(payload).toHaveBeenCalledWith(13, 25)
    expect(all).not.toHaveBeenCalled()
    expect(cloud.local).toMatchObject({ format: -1, normalized: true, withheld: 0, potree: true, segments: false })
    expect(cloud.sourceCount).toBe(999999)
    expect(cloud.source).toMatch(/^[a-f0-9]{64}$/)
    expect(cloud.rgb).toBeUndefined()
    expect(cloud.intensity).toBeUndefined()
    expect(cloud.models[0].instance[0]).toBe(-1)
  })

  it.each(['DEFAULT', 'UNCOMPRESSED'])(
    'decodes %s rows, skipping withheld returns and retaining source Z',
    async (encoding) => {
      const rows = new DataView(new ArrayBuffer(3 * 23))
      for (let i = 0; i < 3; i++) {
        const at = i * 23
        rows.setInt32(at, i * 1000, true)
        rows.setInt32(at + 4, 2500, true)
        rows.setInt32(at + 8, 10000 - i * 2000, true)
        rows.setUint16(at + 12, 65535, true)
        rows.setUint16(at + 14, 257, true)
        rows.setUint16(at + 16, 1028, true)
        rows.setUint8(at + 18, i === 1 ? 4 : 2)
        rows.setUint16(at + 19, i, true)
        rows.setInt16(at + 21, -6000, true)
      }
      const attrs = [
        position,
        colour,
        field('classification flags', 'uint8', 1),
        field('intensity', 'uint16', 2),
        field('scan angle', 'int16', 2),
      ]
      const f = fixture(rows.buffer, attrs, 3, { encoding })
      const cloud = await decodePotree(f, { normalized: false })
      expect([...cloud.ids]).toEqual([0, 2])
      expect(cloud.local).toMatchObject({ originZ: 6, withheld: 1, rawScanAngle: true, rgbBits: 16 })
      expect([...cloud.positions]).toEqual([0, 2.5, 4, 2, 2.5, 0])
      expect([...cloud.elevation!]).toEqual([10, 6])
      expect([...cloud.rgb!]).toEqual([255, 1, 4, 255, 1, 4])
      expect([...cloud.classificationFlags!]).toEqual([2, 2])
      expect([...cloud.intensity!]).toEqual([0, 2])
      expect([...cloud.scanAngle!]).toEqual([-6000, -6000])
      const second = await decodePotree(f, normalized)
      expect(second.source).not.toEqual(cloud.source)
      expect(second.heightRange).toEqual([6, 10])
      expect(second.elevation).toBeUndefined()
    },
  )

  it('decodes Brotli column arrays, both Morton halves and independent FM and SAT labels', async () => {
    const attributes = [
      position,
      colour,
      field('OriginalPointIndex', 'uint64', 8),
      field('PredInstance_FM', 'uint32', 4),
      field('PredInstance_SAT', 'uint32', 4),
      field('PredSemantic_FM', 'int32', 4),
      field('species_id_FM', 'uint8', 1),
      field('species_prob_FM', 'float', 4),
      field('PredScore_FM', 'float', 4),
      field('coloring_id_sat', 'uint16', 2),
      field('gps-time', 'double', 8),
    ]
    const raw = new DataView(new ArrayBuffer(126))
    const pairs = [
      [733333, 800770, 12345],
      [402555, 123459, 160069],
    ]
    for (let i = 0; i < 2; i++) {
      const p = pairs[i]
      raw.setBigUint64(i * 16, word(p.map((v) => v >>> 16)), true)
      raw.setBigUint64(i * 16 + 8, word(p), true)
      raw.setBigUint64(32 + i * 8, word([65280, 128 * 256, i * 256]), true)
      raw.setBigUint64(48 + i * 8, BigInt(400000 + i), true)
      raw.setUint32(64 + i * 4, i * 4, true)
      raw.setUint32(72 + i * 4, i + 5, true)
      raw.setInt32(80 + i * 4, 2, true)
      raw.setUint8(88 + i, i === 0 ? 255 : 0)
      raw.setFloat32(90 + i * 4, 0.765, true)
      raw.setFloat32(98 + i * 4, i === 0 ? -1 : 1.001, true)
      raw.setUint16(106 + i * 2, 12, true)
      raw.setFloat64(110 + i * 8, 400000000.125 + i, true)
    }
    const f = fixture(compress(raw.buffer), attributes, 2, { encoding: 'BROTLI', projection: null })
    const cloud = await decodePotree(f, { normalized: true, epsg: 26911 })
    expect([...cloud.ids]).toEqual([400000, 400001])
    expect([...cloud.rgb!]).toEqual([255, 128, 0, 255, 128, 1])
    expect([...cloud.gpsTime!]).toEqual([400000000.125, 400000001.125])
    expect([...cloud.positions]).toEqual(pairs.flat().map((v) => Math.fround(v * 0.001)))
    const [fm, sat] = cloud.models
    expect([...fm.instance]).toEqual([-1, 4])
    expect([...sat.instance]).toEqual([5, 6])
    expect([...sat.colorId!]).toEqual([12, 12])
    expect([...fm.semantic!]).toEqual([2, 2])
    expect([...fm.species!]).toEqual([255, 0])
    expect([...fm.probability!]).toEqual([NaN, Math.fround(0.765)])
    expect([...fm.score!]).toEqual([NaN, Math.fround(1.001)])
  })

  it('recognizes FoMa instance aliases without changing stored RGB or confusing display groups with IDs', async () => {
    const raw = new DataView(new ArrayBuffer(25))
    raw.setUint16(12, 110, true)
    raw.setUint16(14, 220, true)
    raw.setUint16(16, 90, true)
    raw.setUint32(18, 1589, true)
    raw.setUint8(22, 2)
    raw.setUint16(23, 7, true)
    const attrs = [
      position,
      colour,
      field('PredInstance_FoMa', 'uint32', 4),
      field('PredSemantic_FoMa', 'uint8', 1),
      field('coloring_id_fm', 'uint16', 2),
    ]
    const data = fixture(raw.buffer, attrs)
    expect((await describePotree(data)).attributes).toContain('PredInstance_FoMa')
    const cloud = await decodePotree(data, normalized)
    expect(Array.from(cloud.rgb!)).toEqual([110, 220, 90])
    expect(cloud.models[0].id).toBe('fm')
    expect(cloud.models[0].instance[0]).toBe(1589)
    expect(cloud.models[0].semantic![0]).toBe(2)
    expect(cloud.models[0].colorId![0]).toBe(7)
    const ambiguous = fixture(new ArrayBuffer(29), [...attrs, field('pred_instance_FM', 'uint32', 4)])
    await expect(describePotree(ambiguous)).rejects.toThrow(/Duplicate/)
  })

  it('keeps the fields and models it has no name for', async () => {
    const raw = new DataView(new ArrayBuffer(25))
    raw.setInt32(12, 9, true)
    raw.setFloat32(16, -2.5, true)
    raw.setInt32(20, 61, true)
    raw.setUint8(24, 3)
    const fields = [
      position,
      field('PredInstance_TreeX', 'int32', 4),
      field('Curvature', 'float', 4),
      field('treeID', 'int32', 4),
      field('plot part', 'uint8', 1),
    ]
    const cloud = await decodePotree(fixture(raw.buffer, fields), normalized)
    expect(cloud.models.map(({ id, label, instance }) => [id, label, instance[0]])).toEqual([
      ['treex', 'TreeX', 9],
      ['id-treeid', 'treeID', 61],
    ])
    expect(cloud.extras).toEqual([
      { name: 'Curvature', values: new Float64Array([-2.5]) },
      { name: 'plot part', values: new Float64Array([3]) },
    ])
  })

  it('takes a bare PredInstance as SAT only with the converter’s matching display group', async () => {
    const raw = new DataView(new ArrayBuffer(22))
    raw.setInt32(12, 83, true)
    raw.setUint16(16, 5, true)
    raw.setInt32(18, 42, true)
    const fields = [position, field('PredInstance', 'int32', 4)]
    const bare = fixture(raw.buffer.slice(0, 16), fields)
    // Without the group its IDs are shown, but under the name of the field and no model's.
    expect((await describePotree(bare)).hasInstances).toBe(true)
    expect((await decodePotree(bare, normalized)).models).toMatchObject([{ id: 'file', label: 'PredInstance' }])
    fields.push(field('coloring_id_sat', 'uint16', 2))
    const paired = fixture(raw.buffer.slice(0, 18), fields)
    expect((await describePotree(paired)).hasInstances).toBe(true)
    const [model] = (await decodePotree(paired, normalized)).models
    expect(model.id).toBe('sat')
    expect(model.instance[0]).toBe(83)
    expect(model.colorId?.[0]).toBe(5)
    fields.push(field('PredInstance_SAT', 'int32', 4))
    const explicit = await decodePotree(fixture(raw.buffer, fields), normalized)
    expect(explicit.models[0].instance[0]).toBe(42)
  })

  it('keeps valid segment zero through selection, RGB, display colours and CSV when ground is −1', async () => {
    const fields = [
      position,
      colour,
      field('PredInstance_FoMa', 'int64', 8),
      field('coloring_id_fm', 'uint16', 2),
      field('PredInstance_SAT', 'int32', 4),
      field('coloring_id_sat', 'uint16', 2),
      field('classification flags', 'uint8', 1),
    ]
    // Two different FM trees reuse group 7. A wide negative sentinel must not wrap to a positive Int32.
    const fm = [-4294967295n, -1n, 0n, 83n, 91n, 99n]
    const sat = [-2, 0, 9, 10, 12, 13]
    const raw = new DataView(new ArrayBuffer(35 * fm.length))
    for (const [i, id] of fm.entries()) {
      const at = i * 35
      raw.setUint16(at + 12, (100 + i) * 256, true)
      raw.setBigInt64(at + 18, id, true)
      raw.setUint16(at + 26, [0, 0, 7, 7, 3, 2][i], true)
      raw.setInt32(at + 28, sat[i], true)
      raw.setUint16(at + 32, i, true)
      raw.setUint8(at + 34, i === 5 ? 4 : 0)
    }
    const files = fixture(raw.buffer, fields, fm.length)
    const defaults = await decodePotree(files, normalized)
    expect(defaults.local?.potreeGroundId).toBe(0)
    expect([...defaults.models[0].instance]).toEqual([-1, -1, -1, 83, 91])
    expect([...defaults.models[1].instance]).toEqual([-1, -1, 9, 10, 12])
    const cloud = await decodePotree(files, { ...normalized, groundId: -1 })
    expect(cloud.source).not.toBe(defaults.source)
    expect(cloud.local).toMatchObject({ potreeGroundId: -1, withheld: 1 })
    const [model, other] = cloud.models
    expect([...model.instance]).toEqual([-1, -1, 0, 83, 91])
    expect([...other.instance]).toEqual([-1, 0, 9, 10, 12])
    const channel = channelFor(cloud, model, 'colorId')
    const selection = selectRows(cloud, channel, model, { ...NO_FILTERS, assigned: true, hidden: [3] })
    expect([...selection.rows]).toEqual([2, 3])
    const onlyZero = selectRows(cloud, channel, model, { ...NO_FILTERS, segment: 0 })
    expect([...onlyZero.rows]).toEqual([2])
    const colors = pointColors(cloud, channel, 'Forest', false, channel.domain)
    const draw = pointGeometry(cloud, colors, selection, false, 10)
    expect([...draw.indices]).toEqual([2, 3])
    expect(draw.colors.slice(0, 3)).toEqual(draw.colors.slice(3, 6))
    const csv = sceneCsv({ cloud, model, selection, s: { mode: 'points' } } as Parameters<typeof sceneCsv>[0])
    const [header, ...rows] = (await csv.text())
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split(','))
    const values = (key: string) => rows.map((row) => row[header.indexOf(key)])
    expect(values('segment')).toEqual(['0', '83'])
    expect(values('display_group')).toEqual(['7', '7'])
    expect(values('r')).toEqual(['102', '103'])
  })

  it('rejects unsupported ground IDs and positive segment overflow', async () => {
    const raw = new DataView(new ArrayBuffer(16))
    raw.setUint32(12, 0x80000000, true)
    const files = fixture(raw.buffer, [position, field('PredInstance_SAT', 'uint32', 4)])
    await expect(decodePotree(files, { ...normalized, groundId: 2 as 0 })).rejects.toThrow(/ground ID/)
    await expect(decodePotree(files, normalized)).rejects.toThrow(/predinstancesat/)
  })

  it('recognizes a supplied BC CSRS PROJ definition without conflating it with NAD83 in the same zone', async () => {
    const projection = projectionDefinition(3157)
    const input = (extra: object) => fixture(new ArrayBuffer(12), [position], 1, { projection, ...extra })
    await expect(describePotree(input({}))).resolves.toMatchObject({ epsg: 3157 })
    await expect(describePotree(input({ epsg: 26910 }))).rejects.toThrow(/Conflicting Potree/)
    await expect(describePotree(input({ projection: projection.replace('+units=m', '+units=ft') }))).rejects.toThrow(
      /projection/,
    )
  })

  it('requires a vertical choice and explicit metre reference when metadata has no projection', async () => {
    const f = fixture(new ArrayBuffer(12), [position], 1, { projection: '' })
    expect((await describePotree(f)).epsg).toBeNull()
    await expect(decodePotree(f, normalized)).rejects.toThrow(/metre/)
    await expect(decodePotree(f, { ...normalized, epsg: 4326 })).rejects.toThrow(/metre/)
    await expect(decodePotree(f, { ...normalized, localMetres: true })).resolves.toMatchObject({ crs: 0 })
    await expect(decodePotree(f, { ...normalized, epsg: 26910 })).resolves.toMatchObject({ crs: 26910 })
    await expect(decodePotree(f, { epsg: 26910 } as unknown as typeof normalized)).rejects.toThrow(/source Z/)
    await expect(decodePotree(fixture(new ArrayBuffer(12)), { ...normalized, epsg: 26910 })).rejects.toThrow(
      /conflicts/,
    )
  })

  it.each([
    [{ version: '1.8' }, /2.0/],
    [{ points: -1 }, /point count/],
    [{ encoding: 'gzip' }, /encoding/],
    [{ scale: [1, 0, 1] }, /transform/],
    [{ projection: 'EPSG:4326' }, /projection/],
    [{ projection: 'anything' }, /projection/],
    [{ hierarchy: { firstChunkSize: 44 } }, /truncated/],
    [{ attributes: [position, position] }, /Duplicate/],
    [{ attributes: [{ ...position, elementSize: 2 }] }, /byte width/],
    [{ attributes: [colour] }, /position/],
  ] as const)('rejects malformed metadata %j', async (extra, message) => {
    await expect(describePotree(fixture(new ArrayBuffer(12), [position], 1, extra))).rejects.toThrow(message)
  })

  it('rejects out-of-range records before reading the octree', async () => {
    const f = fixture(new ArrayBuffer(12))
    const payload = vi.spyOn(f.octree, 'slice')
    const v = new DataView(await f.hierarchy.arrayBuffer())
    for (const [count, start, bytes] of [
      [0, 0, 12],
      [250001, 0, 12],
      [1, Number.MAX_SAFE_INTEGER, 12],
      [1, 150, 12],
      [1, 0, 11],
      [1, 0, 34 * 1024 * 1024],
    ]) {
      v.setUint32(2, count, true)
      v.setBigUint64(6, BigInt(start), true)
      v.setBigUint64(14, BigInt(bytes), true)
      await expect(
        decodePotree({ ...f, hierarchy: new File([v.buffer], 'hierarchy.bin') }, normalized),
      ).rejects.toThrow()
    }
    await expect(
      describePotree({ ...f, metadata: new File([new Uint8Array(1024 * 1024 + 1)], 'metadata.json') }),
    ).rejects.toThrow(/1 MiB/)
    expect(payload).not.toHaveBeenCalled()
  })

  it('slices by 64-bit byte offset without allocating the whole octree', async () => {
    const f = fixture(new ArrayBuffer(12))
    const offset = 2 ** 34 + 13
    const v = new DataView(await f.hierarchy.arrayBuffer())
    v.setBigUint64(6, BigInt(offset), true)
    f.hierarchy = new File([v.buffer], 'hierarchy.bin')
    Object.defineProperty(f.octree, 'size', { value: offset + 12 })
    const slice = vi.spyOn(f.octree, 'slice').mockReturnValue(new Blob([new ArrayBuffer(12)]))
    await decodePotree(f, normalized)
    expect(slice).toHaveBeenCalledExactlyOnceWith(offset, offset + 12)
  })

  it('rejects oversized decoded roots even when the stored bytes are tiny', async () => {
    const f = fixture(new ArrayBuffer(1), [position, field('vectors', 'double', 8, 24)], 250000, {
      encoding: 'BROTLI',
    })
    const slice = vi.spyOn(f.octree, 'slice')
    await expect(decodePotree(f, normalized)).rejects.toThrow(/32 MiB/)
    expect(slice).not.toHaveBeenCalled()
  })

  it('keeps declared numeric transforms and skips unknown columns without shifting the next field', async () => {
    const data = new DataView(new ArrayBuffer(26))
    data.setUint16(20, 75, true)
    data.setUint32(22, 321, true)
    const fields = [
      position,
      field('unknown', 'double', 8),
      { ...field('species_prob_FM', 'uint16', 2), scale: [0.01], offset: [0.125] },
      field('PredInstance_FM', 'uint32', 4),
    ]
    const f = fixture(data.buffer, fields)
    const cloud = await decodePotree(f, normalized)
    expect(cloud.models[0].probability?.[0]).toBe(0.875)
    expect(cloud.models[0].instance[0]).toBe(321)
  })

  it('rejects invalid coordinates, duplicate indexes, withheld-only roots and malformed channels', async () => {
    const xyz = new DataView(new ArrayBuffer(12))
    xyz.setInt32(4, 3000000, true)
    await expect(decodePotree(fixture(xyz.buffer), normalized)).rejects.toThrow(/outside/)
    const duplicate = fixture(
      new Int32Array([1, 0, 0, 0, 0, 2, 0, 0, 0, 0]).buffer,
      [position, field('OriginalPointIndex', 'uint64', 8)],
      2,
    )
    await expect(decodePotree(duplicate, normalized)).rejects.toThrow(/Duplicate/)
    const v = new DataView(new ArrayBuffer(13))
    v.setUint8(12, 4)
    await expect(
      decodePotree(fixture(v.buffer, [position, field('classificationFlags', 'uint8', 1)]), normalized),
    ).rejects.toThrow(/withheld/)
    v.setUint8(12, 20)
    await expect(
      decodePotree(fixture(v.buffer, [position, field('return number', 'uint8', 1)]), normalized),
    ).rejects.toThrow(/returnnumber/)
  })

  it('rejects an entirely blank raw multi-point node but preserves a legitimate crop origin', async () => {
    const blank = fixture(new ArrayBuffer(24), [position], 2)
    await expect(decodePotree(blank, normalized)).rejects.toThrow(/Empty Potree node/)
    const points = new Int32Array([5, 1, 3, 0, 0, 0, 3, 1, 2])
    const mixed = await decodePotree(fixture(points.buffer, [position], 3), normalized)
    expect([...mixed.ids]).toEqual([0, 1, 2])
    expect([...mixed.positions.slice(3, 6)]).toEqual([0, 0, 0])
  })

  it('bounds decompression to the exact declared layout and rejects truncated streams', async () => {
    const good = compress(new ArrayBuffer(16))
    const invalid = [
      good.slice(0, -1),
      new Uint8Array([...new Uint8Array(good), 255]).buffer,
      compress(new ArrayBuffer(15)),
      compress(new ArrayBuffer(1024 * 1024)),
      new ArrayBuffer(5),
    ]
    for (const payload of invalid) {
      const f = fixture(payload, [position], 1, { encoding: 'BROTLI' })
      await expect(decodePotree(f, normalized)).rejects.toThrow(/Brotli/)
    }
  })
})

/** Physically shuffled, variable node sizes. The two children are octants 0 and 6.
 * Only octant 0 has a grandchild. Each input row is x, y, z, index, flags. */
function levelsFixture(packed: boolean, indexed = true) {
  const groups = [
    [
      [4, 4, 5, 50, 0],
      [4, 3, 0, 51, 4],
    ],
    [[1, 2, 3, 100, 0]],
    [
      [6, 5, 2, 120, 2],
      [7, 6, 0, 121, 4],
    ],
    [[1, 1, 1, 180, 0]],
  ]
  const starts = [390, 70, 210, 4]
  const mask = [0b01000001, 1, 0, 0]
  const attrs = [
    position,
    field('intensity', 'uint16', 2),
    field('classification flags', 'uint8', 1),
    field('PredInstance_FM', 'uint32', 4),
    field('coloring_id_fm', 'uint16', 2),
  ]
  if (indexed) attrs.push(field('OriginalPointIndex', 'uint32', 4))
  const headers = new DataView(new ArrayBuffer(22 * groups.length))
  const octree = new Uint8Array(512)
  const sizes: number[] = []
  for (const [node, points] of groups.entries()) {
    const xyzBytes = packed ? 16 : 12
    const stride = xyzBytes + 9 + (indexed ? 4 : 0)
    const raw = new DataView(new ArrayBuffer(stride * points.length))
    for (const [row, [x, y, z, id, flags]] of points.entries()) {
      const at = (offset: number, width: number) =>
        packed ? offset * points.length + row * width : row * stride + offset
      if (packed) raw.setBigUint64(at(0, 16) + 8, word([x, y, z]), true)
      else for (const [axis, value] of [x, y, z].entries()) raw.setInt32(at(4 * axis, 4), value, true)
      raw.setUint16(at(xyzBytes, 2), id * 2, true)
      raw.setUint8(at(xyzBytes + 2, 1), flags)
      raw.setUint32(at(xyzBytes + 3, 4), id + 1, true)
      raw.setUint16(at(xyzBytes + 7, 2), id / 10, true)
      if (indexed) raw.setUint32(at(xyzBytes + 9, 4), id, true)
    }
    const payload = packed ? compress(raw.buffer) : raw.buffer
    headers.setUint8(node * 22, mask[node] ? 0 : 1)
    headers.setUint8(node * 22 + 1, mask[node])
    headers.setUint32(node * 22 + 2, points.length, true)
    headers.setBigUint64(node * 22 + 6, BigInt(starts[node]), true)
    headers.setBigUint64(node * 22 + 14, BigInt(payload.byteLength), true)
    sizes[node] = payload.byteLength
    octree.set(new Uint8Array(payload), starts[node])
  }
  function files(extra: Record<string, unknown> = {}) {
    return {
      metadata: fixture(new ArrayBuffer(1), attrs, 1, {
        scale: [1, 1, 1],
        offset: [0, 0, 0],
        boundingBox: { min: [0, 0, 0], max: [8, 8, 8] },
        hierarchy: { firstChunkSize: headers.byteLength },
        encoding: packed ? 'BROTLI' : 'DEFAULT',
        ...extra,
      }).metadata,
      hierarchy: new File([headers.buffer], 'hierarchy.bin'),
      octree: new File([octree], 'octree.bin'),
    }
  }
  return { headers, octree, starts, sizes, files }
}

describe('whole Potree levels', () => {
  it.each([false, true])(
    'keeps the root default and aligns every retained channel across all selected nodes (packed=%s)',
    async (packed) => {
      const { files, starts, sizes } = levelsFixture(packed)
      const input = files()
      expect((await describePotree(input)).levels).toMatchObject([
        { depth: 0, nodes: 1, points: 2 },
        { depth: 1, nodes: 3, points: 5 },
        { depth: 2, nodes: 4, points: 6 },
      ])
      const read = vi.spyOn(input.octree, 'slice')
      const root = await decodePotree(input, { normalized: false })
      expect(read).toHaveBeenCalledExactlyOnceWith(starts[0], starts[0] + sizes[0])
      expect(root.local).toMatchObject({ potreeDepth: 0, originZ: 5, withheld: 1 })
      expect([...root.ids]).toEqual([50])
      const children = await decodePotree(input, { normalized: false, depth: 1 })
      expect(children.local).toMatchObject({ potreeDepth: 1, originZ: 2, withheld: 2 })
      expect([...children.ids]).toEqual([50, 100, 120])
      const full = await decodePotree(input, { normalized: false, depth: 2 })
      expect(full.sourceCount).toBe(999999)
      expect(full.local).toMatchObject({ potreeDepth: 2, originZ: 1, withheld: 2 })
      expect(full.heightRange).toEqual([0, 4])
      expect([...full.elevation!]).toEqual([5, 3, 2, 1])
      expect([...full.positions]).toEqual([4, 4, 4, 1, 2, 2, 6, 5, 1, 1, 1, 0])
      expect([...full.ids]).toEqual([50, 100, 120, 180])
      expect([...full.intensity!]).toEqual([100, 200, 240, 360])
      expect([...full.classificationFlags!]).toEqual([0, 0, 2, 0])
      expect([...full.models[0].instance]).toEqual([51, 101, 121, 181])
      expect([...full.models[0].colorId!]).toEqual([5, 10, 12, 18])
      expect(new Set([root.source, children.source, full.source]).size).toBe(3)
      const absolute = await decodePotree(input, { normalized: true, depth: 2 })
      expect(absolute.local?.originZ).toBe(0)
      expect(absolute.heightRange).toEqual([1, 5])
      expect(absolute.elevation).toBeUndefined()
      expect(absolute.source).not.toBe(full.source)
    },
  )

  it('uses stable pre-filter breadth-first IDs when a point index is absent', async () => {
    const f = levelsFixture(true, false).files()
    for (const [depth, expected] of [
      [0, [0]],
      [1, [0, 2, 3]],
      [2, [0, 2, 3, 5]],
    ] as const) {
      const cloud = await decodePotree(f, { ...normalized, depth })
      expect([...cloud.ids]).toEqual(expected)
    }
  })

  it('accepts type-1 payloads with populated masks in the same hierarchy chunk', async () => {
    const { headers, files } = levelsFixture(true)
    headers.setUint8(22, 1)
    expect((await describePotree(files())).levels).toHaveLength(3)
    const cloud = await decodePotree(files(), { ...normalized, depth: 2 })
    expect([...cloud.ids]).toEqual([50, 100, 120, 180])
  })

  it.each([false, true])(
    'omits sparse holes from the chooser and never substitutes a zero-filled child (packed=%s)',
    async (packed) => {
      const { octree, starts, sizes, files } = levelsFixture(packed)
      octree.fill(0, starts[2], starts[2] + sizes[2])
      const f = files()
      expect((await describePotree(f)).levels).toHaveLength(1)
      await expect(decodePotree(f, { ...normalized, depth: 1 })).rejects.toThrow(/Brotli|Empty Potree/)
    },
  )

  it('keeps a single zero-valued child at the crop origin', async () => {
    const { octree, starts, sizes, files } = levelsFixture(false)
    octree.fill(0, starts[1], starts[1] + sizes[1])
    expect((await describePotree(files())).levels).toHaveLength(3)
    const cloud = await decodePotree(files(), { ...normalized, depth: 1 })
    expect([...cloud.ids]).toEqual([50, 0, 120])
    expect([...cloud.positions.slice(3, 6)]).toEqual([0, 0, 0])
  })

  it('does not mix missing siblings, proxies or overlapping ranges with valid nodes', async () => {
    for (const error of ['missing', 'proxy', 'overlap', 'truncated', 'unsafe', 'source total', 'size mismatch']) {
      const { headers, starts, files } = levelsFixture(false)
      const extra: Record<string, unknown> = {}
      if (error === 'missing') extra.hierarchy = { firstChunkSize: 44 }
      if (error === 'proxy') headers.setUint8(44, 2)
      if (error === 'overlap') headers.setBigUint64(50, BigInt(starts[1] + 1), true)
      if (error === 'truncated') headers.setBigUint64(50, 511n, true)
      if (error === 'unsafe') headers.setBigUint64(50, 1n << 60n, true)
      if (error === 'source total') extra.points = 4
      if (error === 'size mismatch') headers.setBigUint64(58, 1n, true)
      const f = files(extra)
      expect((await describePotree(f)).levels, error).toMatchObject([{ depth: 0, hasChildren: false }])
      await expect(decodePotree(f, { ...normalized, depth: 1 })).rejects.toThrow(/incomplete/)
    }
    const { headers, files } = levelsFixture(true)
    headers.setUint8(66, 2)
    expect((await describePotree(files())).levels.map((level) => level.hasChildren)).toEqual([true, false])
    for (const depth of [-1, 1.5, 2, 15])
      await expect(decodePotree(files(), { ...normalized, depth })).rejects.toThrow(/depth|incomplete/)
  })

  it('rejects duplicate IDs, invalid octants and sparse tail records rather than returning partial detail', async () => {
    const { octree, starts, files } = levelsFixture(false)
    const v = new DataView(octree.buffer)
    v.setUint32(starts[1] + 21, 50, true)
    await expect(decodePotree(files(), { ...normalized, depth: 1 })).rejects.toThrow(/Duplicate/)
    v.setUint32(starts[1] + 21, 100, true)
    v.setInt32(starts[1], 8, true)
    await expect(decodePotree(files(), { ...normalized, depth: 1 })).rejects.toThrow(/outside/)
    v.setInt32(starts[1], 1, true)
    octree.fill(0, starts[2] + 25, starts[2] + 50)
    await expect(decodePotree(files(), { ...normalized, depth: 1 })).rejects.toThrow(/outside/)
  })

  it('enforces aggregate point, decoded byte and stored byte budgets before any octree read', async () => {
    for (const cap of ['points', 'decoded', 'stored']) {
      const { headers, files } = levelsFixture(true)
      for (let i = 0; i < 4; i++) {
        headers.setUint32(i * 22 + 2, 250000, true)
        if (cap === 'stored') {
          headers.setBigUint64(i * 22 + 6, BigInt(i * 32 * 1024 * 1024), true)
          headers.setBigUint64(i * 22 + 14, 32n * 1024n * 1024n, true)
        }
      }
      if (cap === 'points') headers.setUint8(1, 0b01000011)
      const f = files({
        points: 2000000,
        attributes: cap === 'decoded' ? [position, field('vector', 'double', 8, 12)] : [position],
      })
      if (cap === 'stored') Object.defineProperty(f.octree, 'size', { value: 128 * 1024 * 1024 })
      const read = vi.spyOn(f.octree, 'slice')
      // A smaller column may still fit, unlike a proxy or damaged header.
      expect((await describePotree(f)).levels, cap).toMatchObject([{ depth: 0, hasChildren: true }])
      await expect(decodePotree(f, { ...normalized, depth: 1 })).rejects.toThrow(/budget/)
      await expect(
        decodePotree(f, { ...normalized, focus: { x: 4, y: 4, width: 10, id: 0, originZ: 0 } }),
      ).rejects.toThrow(/finer/)
      expect(read).not.toHaveBeenCalled()
    }
  })
})

describe('local Potree focus', () => {
  const pick: PotreeFocus = { x: 4, y: 4, id: 50, width: 10, originZ: 0 }

  it.each([false, true])('skips off-column bytes without changing global row numbers (packed=%s)', async (packed) => {
    const { files, starts } = levelsFixture(packed, false)
    const input = files({ scale: [2, 2, 1], boundingBox: { min: [0, 0, 0], max: [16, 16, 8] } })
    const overview = await decodePotree(input, { normalized: false, depth: 1 })
    expect([...overview.ids]).toEqual([0, 2, 3])
    const read = vi.spyOn(input.octree, 'slice')
    const focus: PotreeFocus = { x: 2, y: 4, width: 5, id: 2, originZ: overview.local!.originZ }
    const detail = await decodePotree(input, { normalized: false, depth: 1, focus })
    expect(read.mock.calls.some(([offset]) => offset === starts[2])).toBe(false)
    expect(detail.sourceCount).toBe(overview.sourceCount)
    expect(detail.local).toMatchObject({ potreeDepth: 2, potreeScanned: 4, withheld: 0, originZ: 2 })
    expect(detail.size).toBe(5)
    expect(detail.origin).toEqual([-0.5, 1.5])
    expect([...detail.ids]).toEqual([2, 5])
    expect([...detail.elevation!]).toEqual([3, 1])
    expect(detail.heightRange).toEqual([-1, 1])
    expect([...detail.positions]).toEqual([2.5, 2.5, 1, 2.5, 0.5, -1])
    expect([...detail.intensity!]).toEqual([200, 360])
    expect([...detail.models[0].instance]).toEqual([101, 181])
    expect([...detail.models[0].colorId!]).toEqual([10, 18])
    expect(detail.source).not.toBe(overview.source)
  })

  it('keeps the complete vertical column and source indices with a distinct digest for each region', async () => {
    const input = levelsFixture(true).files()
    expect((await describePotree(input)).levels.map((entry) => entry.hasChildren)).toEqual([true, true, false])
    const broad = await decodePotree(input, { ...normalized, focus: pick })
    const narrow = await decodePotree(input, { ...normalized, focus: { ...pick, width: 5 } })
    expect(broad.local).toMatchObject({ potreeDepth: 2, potreeScanned: 6, withheld: 2 })
    expect(broad.elevation).toBeUndefined()
    expect([...broad.ids]).toEqual([50, 100, 120, 180])
    expect([...narrow.ids]).toEqual([50, 120])
    expect([...narrow.positions]).toEqual([2.5, 2.5, 5, 4.5, 3.5, 2])
    expect(narrow.source).not.toEqual(broad.source)
    expect((await decodePotree(input, { ...normalized, focus: pick })).source).toEqual(broad.source)
    await expect(decodePotree(input, { ...normalized, depth: 1, focus: { ...pick, width: 5 } })).rejects.toThrow(
      /additional/,
    )
    await expect(decodePotree(input, { ...normalized, depth: 2, focus: pick })).rejects.toThrow(/finer/)
  })

  it.each([65280, 65535])('uses declared RGB maxima (%s) when the root contains only black returns', async (max) => {
    const { starts, octree, sizes, files } = levelsFixture(false)
    // Use the six bytes after the flags as RGB in this fixture.
    const attributes = [
      position,
      field('intensity', 'uint16', 2),
      field('classification flags', 'uint8', 1),
      { ...colour, max: [max, 0, 0] },
      field('OriginalPointIndex', 'uint32', 4),
    ]
    for (const [node, start] of starts.entries())
      for (let at = start; at < start + sizes[node]; at += 25) octree.fill(0, at + 15, at + 21)
    new DataView(octree.buffer).setUint16(starts[1] + 15, max, true)
    const input = files({ attributes })
    const root = await decodePotree(input, normalized)
    const rgbDivisor = root.local!.potreeRgbDivisor
    expect(rgbDivisor).toBe(max / 255)
    expect(root.local!.rgbBits).toBe(16)
    const detail = await decodePotree(input, { ...normalized, focus: { ...pick, rgbBits: 16, rgbDivisor } })
    expect([...detail.rgb!.slice(0, 6)]).toEqual([0, 0, 0, 255, 0, 0])
  })

  it('uses half-open XY faces, counts only withheld returns inside the focus and preserves original RGB scaling', async () => {
    const fields = [position, colour, field('classification flags', 'uint8', 1)]
    const rowBytes = 19
    const records = [
      [10, 10, 7, 65280, 0],
      [30, 30, 2, 65535, 0],
      [5, 5, -1, 512, 0],
      [15, 10, 3, 1024, 0],
      [10, 15, 8, 1024, 0],
      [14, 14, 4, 256, 0],
      [14, 6, 5, 0, 4],
      [16, 16, 5, 0, 4],
    ]
    const raw = new DataView(new ArrayBuffer(rowBytes * records.length))
    for (const [i, [x, y, z, red, flags]] of records.entries()) {
      const at = i * rowBytes
      raw.setInt32(at, x, true)
      raw.setInt32(at + 4, y, true)
      raw.setInt32(at + 8, z, true)
      raw.setUint16(at + 12, red, true)
      raw.setUint8(at + 18, flags)
    }
    const header = new DataView(new ArrayBuffer(44))
    header.setUint8(1, 1)
    header.setUint32(2, 2, true)
    header.setBigUint64(14, 38n, true)
    header.setUint8(22, 1)
    header.setUint32(24, 6, true)
    header.setBigUint64(28, 38n, true)
    header.setBigUint64(36, 114n, true)
    const input = {
      metadata: fixture(raw.buffer, fields, 8, { scale: [1, 1, 1], points: 8, hierarchy: { firstChunkSize: 44 } })
        .metadata,
      hierarchy: new File([header.buffer], 'hierarchy.bin'),
      octree: new File([raw.buffer], 'octree.bin'),
    }
    const cloud = await decodePotree(input, { normalized: false })
    expect(cloud.local).toMatchObject({ rgbBits: 16, potreeRgbDivisor: 257, originZ: 2 })
    const focus: PotreeFocus = {
      x: 110,
      y: 210,
      width: 10,
      id: 0,
      originZ: 2,
      rgbBits: 16,
      rgbDivisor: cloud.local!.potreeRgbDivisor,
    }
    const detail = await decodePotree(input, { normalized: false, focus })
    expect(detail.local).toMatchObject({ withheld: 1, potreeScanned: 8, potreeRgbDivisor: 257 })
    expect([...detail.ids]).toEqual([0, 2, 5])
    expect([...detail.xy!]).toEqual([5, 5, 0, 0, 9, 9])
    expect([...detail.rgb!]).toEqual([254, 0, 0, 2, 0, 0, 1, 0, 0])
    expect(detail.rgb![0]).toBe(cloud.rgb![0])
    expect(detail.heightRange).toEqual([-3, 5])
    await expect(
      decodePotree(input, { normalized: false, focus: { ...focus, rgbBits: 8, rgbDivisor: 1 } }),
    ).rejects.toThrow(/8-bit/)
  })

  it('does not replace an overview pick with a descendant or a neighbouring point', async () => {
    const input = levelsFixture(true).files()
    for (const change of [{ id: 51 }, { x: 3 }, { x: 1, y: 1, id: 180 }])
      await expect(decodePotree(input, { ...normalized, focus: { ...pick, ...change } })).rejects.toThrow(/not found/)
    await expect(decodePotree(input, { normalized: false, focus: { ...pick, originZ: 6 } })).rejects.toThrow(
      /Z reference/,
    )
  })

  it('rejects malformed requests before any payload reads', async () => {
    const input = levelsFixture(true).files()
    const read = vi.spyOn(input.octree, 'slice')
    for (const change of [
      { id: -1 },
      { id: 1.5 },
      { id: 2 ** 32 },
      { x: Infinity },
      { y: NaN },
      { width: 8 },
      { x: 100 },
      { originZ: 1 },
      { rgbBits: 8 },
      { rgbDivisor: 0 },
    ])
      await expect(
        decodePotree(input, { ...normalized, focus: { ...pick, ...change } as PotreeFocus }),
      ).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
  })

  it('stops before an incomplete level without reading proxy data or accepting partial siblings', async () => {
    const { headers, octree, starts, sizes, files } = levelsFixture(true)
    headers.setUint8(66, 2)
    const input = files()
    const read = vi.spyOn(input.octree, 'slice')
    const column = await decodePotree(input, { ...normalized, focus: pick })
    expect(column.local?.potreeDepth).toBe(1)
    expect([...column.ids]).toEqual([50, 100, 120])
    expect(read.mock.calls.some(([offset]) => offset === starts[3])).toBe(false)
    octree.fill(0, starts[2], starts[2] + sizes[2])
    await expect(decodePotree(files(), { ...normalized, focus: pick })).rejects.toThrow(/finer/)
  })

  it('rejects unsafe or overlapping ranges even for skipped siblings', async () => {
    for (const problem of ['overlap', 'overflow', 'count']) {
      const { headers, starts, files } = levelsFixture(true, false)
      if (problem === 'overlap') headers.setBigUint64(50, BigInt(starts[1]), true)
      if (problem === 'overflow') headers.setBigUint64(50, 2n ** 63n, true)
      if (problem === 'count') headers.setUint32(46, 0xffffffff, true)
      const input = files({ scale: [2, 2, 1], boundingBox: { min: [0, 0, 0], max: [16, 16, 8] }, points: 2 ** 34 })
      const read = vi.spyOn(input.octree, 'slice')
      const focus: PotreeFocus = { x: 2, y: 4, width: 5, id: 2, originZ: 0 }
      await expect(decodePotree(input, { ...normalized, depth: 1, focus })).rejects.toThrow(/finer/)
      expect(read.mock.calls.some(([offset]) => offset === starts[2])).toBe(false)
    }
  })

  it.each([true, false])(
    'reads every node below the overview, through a proxy chunk too (source IDs: %s)',
    async (indexed) => {
      const { headers, octree, starts, sizes, files } = levelsFixture(true, indexed)
      const signal = new AbortController().signal
      const first = files()
      // Move the last node behind its parent's proxy record: the parent and its child become a chunk of their own.
      const split = new Uint8Array(110)
      split.set(new Uint8Array(headers.buffer, 0, 66))
      split.set(new Uint8Array(headers.buffer, 22, 22), 66)
      split.set(new Uint8Array(headers.buffer, 66, 22), 88)
      const view = new DataView(split.buffer)
      view.setUint8(22, 2)
      view.setBigUint64(28, 66n, true)
      view.setBigUint64(36, 44n, true)
      const metadata = JSON.parse(await first.metadata.text())
      metadata.hierarchy.firstChunkSize = 66
      const chunked = {
        metadata: new File([JSON.stringify(metadata)], 'metadata.json'),
        hierarchy: new File([split], 'hierarchy.bin'),
        octree: first.octree,
      }
      for (const input of [first, chunked]) {
        const all = await decodePotree(first, { normalized: false, depth: 2 })
        const { cloud, detail } = await openPotree(input, { normalized: false, depth: 0 })
        expect(detail).toMatchObject({
          count: 4,
          nodes: [
            { count: 1, depth: 0, parent: -1 },
            { count: 2, depth: 0, parent: -1 },
            { count: 1, depth: 1, parent: 0 },
          ],
        })
        const ids = [...cloud.ids]
        for (const [index, { box }] of detail!.nodes.entries()) {
          const part = await detail!.read(index, signal)
          ids.push(...part.ids)
          for (const key of ['origin', 'size', 'crs', 'source', 'heightRange', 'local'] as const)
            expect(part[key]).toEqual(cloud[key])
          expect(part.models.map(({ id }) => id)).toEqual(cloud.models.map(({ id }) => id))
          for (let i = 0; i < part.positions.length; i++) {
            expect(part.positions[i]).toBeGreaterThanOrEqual(box[i % 3])
            expect(part.positions[i]).toBeLessThanOrEqual(box[(i % 3) + 3])
          }
        }
        expect(ids.sort((a, b) => a - b)).toEqual([...all.ids].sort((a, b) => a - b))
      }
      // A blank node fails alone, and a focused square has nothing below it.
      octree.fill(0, starts[1], starts[1] + sizes[1])
      const { detail } = await openPotree(files(), { normalized: false, depth: 0 })
      await expect(detail!.read(0, signal)).rejects.toThrow()
      expect((await detail!.read(1, signal)).ids).toHaveLength(1)
      headers.setBigUint64(44 + 6, 2n ** 60n, true)
      const damaged = (await openPotree(files(), { normalized: false, depth: 0 })).detail!
      await expect(damaged.read(1, signal)).rejects.toThrow(/Damaged/)
      expect((await damaged.read(2, signal)).ids).toHaveLength(1)
    },
  )

  it('transfers a focused cloud from the worker without retaining files or request data', async () => {
    const worker = {
      onmessage: vi.fn<(message: unknown) => Promise<void>>(),
      postMessage: vi.fn((data: PlotResponse, options?: StructuredSerializeOptions) => structuredClone(data, options)),
    }
    vi.stubGlobal('self', worker)
    try {
      await import('./potree.worker')
      const input = levelsFixture(true).files()
      await worker.onmessage({ data: { files: input, options: { ...normalized, focus: pick } } })
      const result: PlotResponse = worker.postMessage.mock.results[0].value
      if ('error' in result) throw Error(result.error)
      expect(result).toMatchObject({ cloud: { sourceCount: 999999, local: { potreeDepth: 2, potreeScanned: 6 } } })
      expect([...result.cloud.ids]).toEqual([50, 100, 120, 180])
      expect(result.cloud).not.toHaveProperty('files')
      expect(result.cloud.local).not.toHaveProperty('focus')
      await worker.onmessage({ data: { files: input, options: { ...normalized, depth: 2, focus: pick } } })
      expect(worker.postMessage.mock.calls[1][0]).toMatchObject({ error: expect.stringMatching(/finer/) })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
