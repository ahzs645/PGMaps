import { readFileSync } from 'node:fs'
import { createLazPerf } from 'laz-perf'
import { describe, expect, it, vi } from 'vitest'
import { restorationLas } from '../../../../../tests/fixtures/restoration'
import { LAS_POINT_LENGTHS } from '@/lib/lidar/lasHeader'
import { availableAttributes, channelFor } from '../attributes'
import { decodeLocal, describeFile, LOCAL_DRAW_LIMIT, openLocal } from './localCloud'

const noLaz = async (): Promise<never> => {
  throw Error('Plain LAS must not start the LAZ decoder')
}
const absolute = { normalized: false }
const asFile = (bytes: Uint8Array, name = 'plot.las') => new File([Uint8Array.from(bytes)], name)

/** Retain the restoration fixture's geometry and GeoKeys. Repack the records to test
 * optional channels and Extra Bytes without checking another binary fixture in. */
function fixture(format: 0 | 2 | 3 | 6 | 7 | 8 = 6, descriptors = 0, extraBytes = 0, count = 80) {
  const modern = format >= 6
  const original = restorationLas({ modern })
  const old = new DataView(original.buffer)
  const vlr = old.getUint32(96, true)
  const oldWidth = old.getUint16(105, true)
  const base = LAS_POINT_LENGTHS[format]
  const offset = vlr + (descriptors ? 54 + 192 * descriptors : 0)
  const width = base + extraBytes
  const bytes = new Uint8Array(offset + width * count)
  const view = new DataView(bytes.buffer)
  bytes.set(original.subarray(0, vlr))
  bytes[104] = format
  view.setUint32(96, offset, true)
  view.setUint16(105, width, true)
  if (modern) view.setBigUint64(247, BigInt(count), true)
  else view.setUint32(107, count, true)
  const at = (i: number) => offset + i * width
  for (let i = 0; i < count; i++) {
    const src = vlr + (i % 80) * oldWidth
    bytes.set(original.subarray(src, src + Math.min(base, oldWidth)), at(i))
  }
  if (descriptors) {
    view.setUint32(100, 2, true)
    bytes.set(new TextEncoder().encode('LASF_Spec'), vlr + 2)
    view.setUint16(vlr + 18, 4, true)
    view.setUint16(vlr + 20, 192 * descriptors, true)
  }
  const descriptor = (index: number, name: string, type: number, flags = 0) => {
    const start = vlr + 54 + index * 192
    bytes[start + 2] = type
    bytes[start + 3] = flags
    bytes.set(new TextEncoder().encode(name), start + 4)
    return start
  }
  return { bytes, view, at, vlr, descriptor, file: () => asFile(bytes) }
}

describe('local LAS and LAZ explorer clouds', () => {
  it('restores the actual compressed fixture with the same positions and classifications as the source LAS', async () => {
    const bytes = readFileSync(new URL('../../../../../tests/fixtures/restoration-synthetic.laz', import.meta.url))
    const laz = asFile(bytes, 'restoration-synthetic.laz')
    await expect(describeFile(laz)).resolves.toMatchObject({
      format: 6,
      version: '1.4',
      points: 80,
      compressed: true,
      epsg: 3157,
    })
    const start = vi.fn(() => createLazPerf())
    const restored = await decodeLocal(laz, absolute, start)
    const plain = await decodeLocal(asFile(restorationLas()), absolute, noLaz)
    expect(start).toHaveBeenCalledOnce()
    expect(restored.source).not.toBe(plain.source)
    expect(restored.local).toEqual(plain.local)
    expect(restored.origin).toEqual([512000.5, 5971000.5])
    expect(restored.heightRange).toEqual([0, 11])
    expect(restored.elevation?.slice(0, 5)).toEqual(new Float64Array([100, 100.5, 102, 110, 111]))
    for (const key of ['ids', 'positions', 'xy', 'elevation', 'classification', 'intensity', 'returnNumber'] as const)
      expect(restored[key]).toEqual(plain[key])
  })

  it.each([2, 3, 7, 8] as const)(
    'decodes format %i RGB, pulse bits and scan angles and skips withheld outliers',
    async (format) => {
      const modern = format >= 6
      const { view, bytes, at, file } = fixture(format)
      const rgb = modern ? 30 : format === 3 ? 28 : 20
      const row = at(1)
      view.setUint16(row + 12, 56000, true)
      bytes[row + 14] = modern ? 0xe9 : 0xc0 | (7 << 3) | 3
      bytes[row + 15] = modern ? 0xab : (3 << 5) | 17
      if (modern) bytes[row + 16] = 201
      bytes[row + 17] = 222
      if (modern) view.setInt16(row + 18, -2750, true)
      else view.setInt8(row + 16, -54)
      view.setUint16(row + (modern ? 20 : 18), 64221, true)
      if (format !== 2) view.setFloat64(row + (modern ? 22 : 20), 412198258.1234568, true)
      if (format === 8) view.setUint16(row + 36, 12345, true)
      for (const [i, v] of [255, 128, 2].entries()) {
        view.setUint16(row + rgb + 2 * i, modern ? v * 257 : v, true)
        view.setUint16(at(0) + rgb + 2 * i, 65535, true)
      }
      // A withheld point affects neither the local frame nor the colour range.
      bytes[at(0) + 15] |= modern ? 4 : 128
      view.setInt32(at(0), -100000000, true)
      view.setInt32(at(0) + 8, -100000000, true)
      const cloud = await decodeLocal(file(), absolute, noLaz)
      expect(cloud).toMatchObject({
        id: 'local',
        label: 'plot.las',
        crs: 3157,
        size: 3,
        sourceCount: 80,
        origin: [512000.5, 5971000.5],
        heightRange: [0, 11],
        local: { format, withheld: 1, originZ: 100, normalized: false, rgbBits: modern ? 16 : 8, segments: false },
      })
      expect(cloud.ids).toHaveLength(79)
      expect(cloud.ids[0]).toBe(1)
      expect(cloud.rgb?.slice(0, 3)).toEqual(new Uint8Array([255, 128, 2]))
      expect(cloud.classification?.[0]).toBe(modern ? 201 : 17)
      expect(cloud.classificationFlags?.[0]).toBe(modern ? 11 : 3)
      expect(cloud.intensity?.[0]).toBe(56000)
      expect(cloud.userData?.[0]).toBe(222)
      expect(cloud.pointSource?.[0]).toBe(64221)
      expect(cloud.scanAngle?.[0]).toBe(modern ? -16.5 : -54)
      expect(cloud.returnNumber?.[0]).toBe(modern ? 9 : 3)
      expect(cloud.numberOfReturns?.[0]).toBe(modern ? 14 : 7)
      expect(cloud.gpsTime?.[0]).toBe(format === 2 ? undefined : 412198258.1234568)
      expect(cloud.infrared?.[0]).toBe(format === 8 ? 12345 : undefined)
      expect(cloud.positions.slice(0, 3)).toEqual(new Float32Array([0, 0, 0.5]))
      expect(cloud.elevation?.[0]).toBe(100.5)
    },
  )

  it('preserves RGB shifted into the high byte in the same way as the Potree importer', async () => {
    const { bytes, view, at, file } = fixture(7, 0, 0, 3)
    for (const [i, component] of [255, 220, 1].entries()) view.setUint16(at(0) + 30 + 2 * i, component * 256, true)
    view.setUint16(at(1) + 30, 65535, true)
    bytes[at(1) + 15] = 4
    const cloud = await decodeLocal(file(), absolute, noLaz)
    expect(cloud.local?.rgbBits).toBe(16)
    expect([...cloud.rgb!]).toEqual([255, 220, 1, 0, 0, 0])
  })

  it('retains normalized negative heights without manufacturing RGB, GPS, segments or absolute elevation', async () => {
    const { view, at, file } = fixture(0)
    view.setInt32(at(0) + 8, -23, true)
    const cloud = await decodeLocal(file(), { normalized: true }, noLaz)
    expect(cloud.heightRange).toEqual([-0.23, 111])
    expect(cloud.positions[2]).toBeCloseTo(-0.23)
    expect(cloud.local?.originZ).toBe(0)
    expect(cloud.elevation).toBeUndefined()
    expect(cloud.rgb).toBeUndefined()
    expect(cloud.gpsTime).toBeUndefined()
    expect(cloud.models[0].instance.every((v) => v === -1)).toBe(true)
  })

  it('maps scalar VLR offsets after opaque and vector fields, comparing NoData before applying scale and shift', async () => {
    const { view, at, descriptor, file } = fixture(6, 4, 13, 4)
    descriptor(0, 'opaque', 0, 3)
    descriptor(1, 'vector', 13) // two uint16 components
    const tree = descriptor(2, 'Tree ID', 6, 1)
    view.setInt32(tree + 40, -999, true)
    const density = descriptor(3, 'Density', 3, 1 | 8 | 16)
    view.setUint16(density + 40, 65535, true)
    view.setFloat64(density + 112, 0.25, true)
    view.setFloat64(density + 136, -2, true)
    for (const [i, v] of [0, 37, -999, 18].entries()) {
      view.setInt32(at(i) + 37, v, true)
      view.setUint16(at(i) + 41, [8, 12, 65535, 1][i], true)
    }
    const source = file()
    expect((await describeFile(source)).fields).toEqual([
      { name: 'Tree ID', type: 6, offset: 37, scale: 1, shift: 0, noData: -999 },
      { name: 'Density', type: 3, offset: 41, scale: 0.25, shift: -2, noData: 65535 },
    ])
    const cloud = await decodeLocal(source, { ...absolute, groundId: -1 }, noLaz)
    expect(cloud.local).toMatchObject({ segments: true })
    expect(cloud.models[0].label).toBe('Tree ID')
    expect([...cloud.models[0].instance]).toEqual([0, 37, -1, 18])
    expect(cloud.extras).toEqual([{ name: 'Density', values: new Float64Array([0, 1, NaN, -1.75]) }])
    const unassigned = await decodeLocal(source, absolute, noLaz)
    expect([...unassigned.models[0].instance]).toEqual([-1, 37, -1, 18])
    expect(unassigned.source).toBe(cloud.source)
    const without = await decodeLocal(source, { ...absolute, segments: [] }, noLaz)
    expect(without.local?.segments).toBe(false)
    expect(without.extras?.map(({ name }) => name)).toEqual(['Tree ID', 'Density'])
    await expect(decodeLocal(source, { ...absolute, segments: [42] }, noLaz)).rejects.toThrow(/Choose attributes/)
  })

  it.each([-9999, -999.9])(
    'matches a double NoData descriptor (%s) to float32 returns without losing zero',
    async (missing) => {
      const { view, at, descriptor, file } = fixture(6, 1, 4, 3)
      const d = descriptor(0, 'Probability', 9, 1 | 8)
      view.setFloat64(d + 40, missing, true)
      view.setFloat64(d + 112, 0.5, true)
      view.setFloat32(at(1) + 30, missing, true)
      view.setFloat32(at(2) + 30, 1.5, true)
      const cloud = await decodeLocal(file(), absolute, noLaz)
      expect([...cloud.extras![0].values]).toEqual([0, NaN, 0.75])
    },
  )

  it('maps unsafe integers and non-finite extras to missing, and rejects fractional or out-of-range segment IDs', async () => {
    const { view, at, descriptor, file } = fixture(6, 2, 16, 3)
    descriptor(0, 'Segment', 7)
    descriptor(1, 'Floating', 10)
    view.setBigUint64(at(0) + 30, 1n << 60n, true)
    view.setBigUint64(at(1) + 30, 123n, true)
    view.setFloat64(at(0) + 38, NaN, true)
    view.setFloat64(at(1) + 38, Infinity, true)
    view.setFloat64(at(2) + 38, 0.5, true)
    const cloud = await decodeLocal(file(), { ...absolute, groundId: -1 }, noLaz)
    expect([...cloud.models[0].instance]).toEqual([-1, 123, 0])
    expect([...cloud.extras![0].values]).toEqual([NaN, NaN, 0.5])
    await expect(decodeLocal(file(), { ...absolute, segments: [38] }, noLaz)).rejects.toThrow(
      /without the field Floating/,
    )
    view.setBigUint64(at(1) + 30, 0x80000000n, true)
    await expect(decodeLocal(file(), absolute, noLaz)).rejects.toThrow(/without the field Segment/)
  })

  it('opens both models of a 3DTrees file with their parts, scores and species, and every other field', async () => {
    const fields = [
      ['PredInstance_SAT', 5, 4],
      ['PredSemantic_SAT', 1, 1],
      ['PredInstance_FoMa', 6, 4],
      ['PredSemantic_FoMa', 1, 1],
      ['PredScore_FoMa', 9, 4],
      ['species_id_FM', 1, 1],
      ['species_prob_FM', 9, 4],
      ['coloring_id_fm', 3, 2],
      ['treeID', 6, 4],
      ['linearity', 9, 4],
      ['plot_part', 1, 1],
    ] as const
    const total = fields.reduce((sum, [, , width]) => sum + width, 0)
    // More returns than the overview draws, so that the rest is read as pieces.
    const { view, at, descriptor, file } = fixture(6, fields.length, total, 250300)
    const rows = [
      [7, 1, 3, 2, 0.875, 11, 0.5, 4, 21, 0.25, 2],
      [0, 0, -1, 0, -1, 255, -1, 0, -2147483648, NaN, 1],
      [0xffffffff, 1, 4, 1, 1.0009765625, 2, 0.75, 9, 0, -3, 2],
    ]
    fields.forEach(([name, type], i) => descriptor(i, name, type))
    for (let i = 0; i < 250300; i++) {
      let to = at(i) + LAS_POINT_LENGTHS[6]
      for (const [k, [, type, width]] of fields.entries()) {
        const value = rows[i % 3][k]
        if (type === 1) view.setUint8(to, value)
        else if (type === 3) view.setUint16(to, value, true)
        else if (type === 5) view.setUint32(to, value, true)
        else if (type === 6) view.setInt32(to, value, true)
        else view.setFloat32(to, value, true)
        to += width
      }
    }
    const { cloud, detail } = await openLocal(file(), absolute, noLaz)
    const [piece] = await Promise.all(
      detail!.nodes.slice(0, 1).map((_, i) => detail!.read(i, new AbortController().signal)),
    )
    for (const part of [cloud, piece]) {
      const at = [0, 1, 2].map((kind) => part.ids.findIndex((id) => id % 3 === kind))
      const pick = (values?: ArrayLike<number>) => at.map((i) => values![i])
      const [fm, sat, own] = part.models
      expect(part.models.map(({ id, label }) => [id, label])).toEqual([
        ['fm', 'ForestMamba'],
        ['sat', 'SegmentAnyTree'],
        ['id-treeid', 'treeID'],
      ])
      expect(pick(fm.instance)).toEqual([3, -1, 4])
      expect(pick(fm.semantic)).toEqual([2, 0, 1])
      expect(fm.classes).toEqual(['Ground', 'Wood', 'Leaf'])
      expect(pick(fm.score)).toEqual([0.875, NaN, 1.0009765625])
      expect(pick(fm.species)).toEqual([11, 255, 2])
      expect(pick(fm.probability)).toEqual([0.5, NaN, 0.75])
      expect(pick(fm.colorId)).toEqual([4, 0, 9])
      expect(pick(sat.instance)).toEqual([7, -1, -1])
      expect(pick(sat.semantic)).toEqual([1, 0, 1])
      expect(sat.score).toBeUndefined()
      expect(pick(own.instance)).toEqual([21, -1, -1])
      expect(part.extras!.map(({ name }) => name)).toEqual(['linearity', 'plot_part'])
      expect(pick(part.extras![0].values)).toEqual([0.25, NaN, -3])
      expect(pick(part.extras![1].values)).toEqual([2, 1, 2])
    }
    expect(availableAttributes(cloud, cloud.models[0])).toEqual(
      expect.arrayContaining([
        'instance',
        'semantic',
        'score',
        'species',
        'probability',
        'colorId',
        'extra:0',
        'extra:1',
      ]),
    )
    // A handful of whole numbers reads as labels. Measurements keep a scale.
    expect(channelFor(cloud, cloud.models[0], 'extra:1').categories?.map(({ name }) => name)).toEqual([
      'Value 1',
      'Value 2',
    ])
    expect(channelFor(cloud, cloud.models[0], 'extra:0')).toMatchObject({ label: 'linearity', categories: undefined })
    // Leaving a model out keeps its numbers.
    const only = (await describeFile(file())).fields.find(({ name }) => name === 'PredInstance_SAT')!
    const less = await decodeLocal(file(), { ...absolute, segments: [only.offset] }, noLaz)
    expect(less.models.map(({ id }) => id)).toEqual(['sat'])
    expect(less.extras!.map(({ name }) => name)).toContain('PredScore_FoMa')
  })

  it('does not expose or read invalid Extra Bytes declarations', async () => {
    const { descriptor, view, vlr, file } = fixture(6, 1, 2)
    descriptor(0, 'Too wide', 5)
    expect((await describeFile(file())).fields).toEqual([])
    descriptor(0, 'Unknown', 31)
    expect((await describeFile(file())).fields).toEqual([])
    descriptor(0, 'Short', 3)
    view.setUint16(vlr + 20, 191, true)
    expect((await describeFile(file())).fields).toEqual([])
    await expect(decodeLocal(file(), { ...absolute, segments: [30] }, noLaz)).rejects.toThrow(/Choose attributes/)
  })

  it('rejects missing or non-metric CRS and oversized ordinary files before reading points', async () => {
    const { view, file } = fixture()
    view.setUint32(100, 0, true)
    await expect(describeFile(file())).rejects.toThrow(/embedded CRS/)
    await expect(describeFile(asFile(restorationLas({ epsg: 4326 })))).rejects.toThrow(/metre-based/)
    const large = asFile(restorationLas())
    Object.defineProperty(large, 'size', { value: 512 * 1024 * 1024 + 1 })
    const read = vi.spyOn(large, 'arrayBuffer')
    await expect(decodeLocal(large, absolute, noLaz)).rejects.toThrow(/COPC/)
    expect(read).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    'rejects conflicting GeoKey and WKT zones while accepting duplicate declarations (extended=%s)',
    async (extended) => {
      const { bytes, vlr } = fixture(6, 0, 0, 1)
      function tagged(epsg: number) {
        const wkt = new TextEncoder().encode(`PROJCRS["UTM",ID["EPSG",${epsg}]]`)
        const at = extended ? bytes.length : vlr
        const size = extended ? 60 : 54
        const data = new Uint8Array(bytes.length + size + wkt.length)
        const view = new DataView(data.buffer)
        data.set(bytes.subarray(0, at))
        data.set(new TextEncoder().encode('LASF_Projection'), at + 2)
        view.setUint16(at + 18, 2112, true)
        data.set(wkt, at + size)
        if (extended) {
          view.setBigUint64(235, BigInt(at), true)
          view.setUint32(243, 1, true)
          view.setBigUint64(at + 20, BigInt(wkt.length), true)
        } else {
          view.setUint32(96, at + size + wkt.length, true)
          view.setUint32(100, 2, true)
          view.setUint16(at + 20, wkt.length, true)
          data.set(bytes.subarray(at), at + size + wkt.length)
        }
        return asFile(data)
      }
      await expect(decodeLocal(tagged(3157), absolute, noLaz)).resolves.toMatchObject({ crs: 3157 })
      await expect(decodeLocal(tagged(3156), absolute, noLaz)).rejects.toThrow(/Conflicting LAS coordinate/)
    },
  )

  it('rejects truncated, empty and structurally inconsistent LAS files or non-finite transforms', async () => {
    const { bytes, view, file } = fixture()
    await expect(describeFile(asFile(bytes.slice(0, -1)))).rejects.toThrow(/Truncated LAS point records/)
    await expect(describeFile(asFile(bytes.slice(0, 120)))).rejects.toThrow(/complete LAS/)
    view.setFloat64(131, 0, true)
    await expect(describeFile(file())).rejects.toThrow(/scale or offset/)
    view.setFloat64(131, 0.01, true)
    view.setFloat64(171, NaN, true)
    await expect(describeFile(file())).rejects.toThrow(/scale or offset/)
    view.setBigUint64(247, 0n, true)
    await expect(describeFile(file())).rejects.toThrow(/no usable point records/)
    view.setUint16(105, 29, true)
    await expect(describeFile(file())).rejects.toThrow(/record length/)
    view.setUint32(96, 226, true)
    await expect(describeFile(file())).rejects.toThrow(/Invalid LAS header/)
  })

  it.each([0, 6] as const)('rejects a format %i source with all points withheld', async (format) => {
    const { bytes, at, file } = fixture(format)
    for (let i = 0; i < 80; i++) bytes[at(i) + 15] |= format === 6 ? 4 : 128
    await expect(decodeLocal(file(), absolute, noLaz)).rejects.toThrow(/All points.*withheld/)
  })

  it('caps drawing reproducibly and reports withheld counts independently of the reservoir', async () => {
    const n = LOCAL_DRAW_LIMIT + 200
    const { bytes, at, view, file } = fixture(6, 0, 0, n)
    for (let i = 0; i < n; i++) view.setUint16(at(i) + 12, i % 65536, true)
    bytes[at(0) + 15] = 4
    const source = file()
    const a = await decodeLocal(source, absolute, noLaz)
    const b = await decodeLocal(source, absolute, noLaz)
    expect(a.local?.withheld).toBe(1)
    expect(a.sourceCount).toBe(n)
    expect(a.ids).toHaveLength(LOCAL_DRAW_LIMIT)
    expect(a.ids.some((id) => id > LOCAL_DRAW_LIMIT)).toBe(true)
    expect(a.ids.every((id, i) => id !== 0 && id === b.ids[i] && a.intensity?.[i] === id % 65536)).toBe(true)
    expect(new Set(a.ids).size).toBe(LOCAL_DRAW_LIMIT)
  }, 20000)
})
