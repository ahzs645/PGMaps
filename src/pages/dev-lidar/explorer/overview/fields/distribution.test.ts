import { describe, expect, it } from 'vitest'
import { channelFor, pointColors } from '../../attributes'
import type { Cloud } from '../../cloud'
import { attributeInventory, histogram } from './distribution'

const base: Cloud = {
  id: 'example',
  label: 'Synthetic normalized example',
  origin: [500000, 5700000],
  crs: 26911,
  size: 10,
  source: 'test',
  sourceCount: 200,
  ids: new Uint32Array([19, 42, 60, 61]),
  positions: new Float32Array([1, 2, -0.125, 1, 3, 0, 9, 5, 12, 6, 4, 5]),
  heightRange: [-3, 18],
  models: [{ id: 'source', label: 'Source', instance: new Int32Array(4).fill(-1) }],
}

describe('point attribute distributions', () => {
  it('assigns exact fractional and GPS boundaries to the labelled bar and collapses repeated edges', () => {
    const decimals = histogram([0.1, 0.125, 0.15, 0.7])
    expect(decimals.bins.slice(0, 3).map((b) => b.count)).toEqual([1, 1, 1])
    const gps = 396501209.25
    const boundaries = Array.from({ length: 25 }, (_, i) => gps + 0.25 * (i / 24))
    const d = histogram(boundaries)
    expect(d.bins.map((b) => b.start)).toEqual(boundaries.slice(0, 24))
    expect(d.bins.map((b) => b.count)).toEqual([...Array(23).fill(1), 2])
    const adjacent = gps + 2 ** -24
    const narrow = histogram([gps, adjacent, adjacent])
    expect(narrow.bins.map((b) => [b.start, b.count])).toEqual([
      [gps, 1],
      [adjacent, 2],
    ])
  })
  it('includes the maximum and boundary values, retaining finite zero and negative observations', () => {
    const d = histogram([-1, 0, 2, 2, 23, NaN, Infinity])
    expect(d.domain).toEqual([-1, 23])
    expect(d.count).toBe(5)
    expect(d.bins[0].count).toBe(1)
    expect(d.bins[1].count).toBe(1)
    expect(d.bins[3].count).toBe(2)
    expect(d.bins.at(-1)?.count).toBe(1)
    expect(d.bins.reduce((n, b) => n + b.count, 0)).toBe(d.count)
    const constant = histogram([0, 0, NaN])
    expect(constant.domain).toEqual([0, 0])
    expect(constant.bins.map((b) => b.count)).toEqual([2])
    expect(histogram([NaN, -Infinity])).toEqual({ domain: null, count: 0, bins: [] })
    const wide = histogram([-1.7e308, 0, 1.7e308])
    expect(wide.bins.every((b) => Number.isFinite(b.start) && Number.isFinite(b.end))).toBe(true)
    expect(wide.bins.reduce((n, b) => n + b.count, 0)).toBe(3)
  })
  it('uses only loaded values and fields, exposing projected XY without manufacturing elevation or segmentation', () => {
    expect(attributeInventory({ ...base, ids: new Uint32Array(), models: [] })).toEqual({
      standard: [],
      products: [],
      productCount: 0,
    })
    const { standard, products } = attributeInventory(base)
    expect(standard.map((f) => f.key)).toEqual(['height', 'east', 'north'])
    expect(standard[0].distributions[0].domain).toEqual([-0.125, 12])
    expect(standard[0].distributions[0].belowZero).toBe(1)
    expect(standard[1].distributions[0].domain).toEqual([1, 9])
    expect(standard[1].projected).toEqual([500001, 500009])
    expect(standard[2].projected).toEqual([5700002, 5700005])
    const xy = new Float64Array([1.00000001, 2, 1.00000001, 3, 9, 5, 6, 4])
    const east = attributeInventory({ ...base, xy }).standard.find((f) => f.key === 'east')!
    expect(east.projected).toEqual([500001.00000001, 500009])
    expect(products).toEqual([])
  })
  it('bins integral measurements with inclusive endpoints and retains scores beyond the nominal range', () => {
    const values = Uint16Array.from({ length: 256 }, (_, i) => i)
    const d = histogram(values, true)
    expect(d.bins).toHaveLength(24)
    for (const bin of d.bins) expect(bin.count).toBe(bin.end - bin.start + 1)
    expect(d.bins.at(-1)!.end).toBe(255)
    const valuesByModel = attributeInventory({
      ...base,
      models: [{ id: 'fm', label: 'FM', instance: new Int32Array(4), score: new Float32Array([0, 1, 1.0011003, -1]) }],
    })
    const score = valuesByModel.products[0].fields.find((f) => f.key === 'score')!
    expect(score.distributions[0].domain![1]).toBeCloseTo(1.0011003, 6)
    expect(score.distributions[0].aboveOne).toBe(1)
    expect(score.missing).toBe(1)
  })
  it('counts GPS gaps and all RGB channels independently, and distinguishes absolute Z from relative Z', () => {
    const { standard } = attributeInventory({
      ...base,
      local: { normalized: false, originZ: 900, format: 3, segments: false, withheld: 19, rgbBits: 16 },
      positions: new Float32Array([1, 2, 0, 1, 3, 1, 9, 5, 12, 6, 4, 5]),
      elevation: new Float64Array([900, 901, 912, 905]),
      gpsTime: new Float64Array([396501209.25, NaN, 396501209.5, 396501209.5]),
      classification: new Uint8Array([1, 2, 2, 2]),
      userData: new Uint8Array(4),
      pointSource: new Uint16Array([0, 4, 0, 2]),
      rgb: new Uint8Array([0, 10, 11, 0, 12, 14, 0, 10, 15, 0, 12, 0]),
      extras: [{ name: 'Density', values: new Float64Array(4).fill(NaN) }],
    })
    const fields = new Map(standard.map((f) => [f.key, f]))
    expect(fields.get('gps')!.distributions[0].domain).toEqual([396501209.25, 396501209.5])
    expect(fields.get('gps')!.missing).toBe(1)
    expect(fields.get('class')!.distributions[0].bins[0].title).toContain('Ground')
    expect(fields.has('intensity')).toBe(false)
    expect(fields.get('userData')!.constant).toBe(true)
    expect(fields.get('userData')!.missing).toBe(0)
    expect(fields.get('sourceId')!.distributions[0].distinct).toBe(3)
    expect(fields.get('extra:0')).toMatchObject({ valid: 0, missing: 4, constant: false })
    expect(fields.get('rgb')!.distributions.map((d) => d.domain)).toEqual([
      [0, 0],
      [10, 12],
      [0, 15],
    ])
    expect(fields.get('height')!.label).toMatch(/minimum/i)
    expect(fields.get('height')!.distributions[0].domain).toEqual([0, 12])
    expect(fields.get('elevation')!.distributions[0].domain).toEqual([900, 912])
  })
  it('keeps local metric axes and raw scan angles separate from georeferenced or degree-based values', () => {
    const { standard, products } = attributeInventory({
      ...base,
      crs: 0,
      local: {
        format: -1,
        potree: true,
        originZ: 0,
        normalized: true,
        withheld: 0,
        segments: true,
        rawScanAngle: true,
      },
      scanAngle: new Float32Array([-6000, 0, 1000, 5800]),
      classificationFlags: new Uint8Array(4),
      models: [
        {
          id: 'source',
          label: 'Selected segment',
          instance: new Int32Array([0, -1, 1, 1]),
          colorId: new Uint16Array([2, 0, 3, 3]),
        },
      ],
    })
    const fields = new Map(standard.map((f) => [f.key, f]))
    expect(fields.get('east')?.label).toBe('Local X')
    expect(fields.get('north')?.label).toBe('Local Y')
    expect(fields.get('scan')).toMatchObject({ unit: '', label: 'Scan angle (raw)' })
    expect(fields.get('flags')?.constant).toBe(true)
    expect(products[0].fields[0].distributions[0].domain).toEqual([0, 1])
    expect(products[0].fields[1].distributions[0].domain).toEqual([0, 3])
    expect(products[0].fields[1].distributions[0].background).toBe(1)
    expect(products[0].fields[1].missing).toBe(0)
  })
  it('preserves valid ID zero, unavailable predictions, observed confidence ranges and assignment status', () => {
    const { products } = attributeInventory({
      ...base,
      models: [
        {
          id: 'a',
          label: 'Model A',
          instance: new Int32Array([-1, 0, 1, 0]),
          score: new Float32Array([-1, 0.25, NaN, 0.75]),
          species: new Uint8Array([255, 0, 2, 2]),
          probability: new Float32Array([NaN, 0, 0.125, 0.75]),
        },
        { id: 'b', label: 'Model B', instance: new Int32Array([-1, -1, 3, 4]), species: new Uint8Array(4).fill(255) },
      ],
    })
    const [a, b, sa, sb, comparison] = products.map((p) => p.fields)
    expect(a[0]).toMatchObject({ valid: 3, missing: 1, constant: false })
    expect(a[0].distributions[0].bins[0]).toMatchObject({ start: 0, count: 2 })
    expect(a[1].distributions[0].domain).toEqual([0.25, 0.75])
    expect(a[1].missing).toBe(2)
    expect(b.map((f) => f.key)).toEqual(['instance'])
    expect(sa[0].distributions[0].domain).toEqual([0, 2])
    expect(sa[0].missing).toBe(1)
    expect(sa[1].distributions[0].domain).toEqual([0, 0.75])
    expect(sb).toHaveLength(1)
    expect(sb[0]).toMatchObject({ valid: 0, missing: 4 })
    expect(comparison[0].distributions[0].bins[0]).toMatchObject({ title: '3 · Both', count: 2 })
    expect(comparison[0].missing).toBe(0)
  })
  it('keeps high-cardinality ID charts compact and allows exact lookup of any ID', () => {
    const n = 40,
      instance = Int32Array.from({ length: n }, (_, i) => (i < 20 ? i : 99))
    const field = attributeInventory({
      ...base,
      sourceCount: n,
      positions: new Float32Array(3 * n),
      ids: new Uint32Array(n),
      models: [{ id: 'a', label: 'A', instance }],
    }).products[0].fields[0]
    const d = field.distributions[0]
    expect(d.distinct).toBe(21)
    expect(d.bins).toHaveLength(16)
    expect(d.bins[0].count).toBe(20)
    expect(d.other).toBe(5)
    expect(d.lookup!(18)).toBe(1)
    expect(d.lookup!(1000)).toBe(0)
  })
  it('matches the actual point colours for segment IDs and display groups including background', () => {
    const model = {
      id: 'fm',
      label: 'FM',
      instance: new Int32Array([105, 3, -1, 82]),
      colorId: new Uint16Array([1, 3, 0, 2]),
    }
    const cloud = { ...base, models: [model] }
    const fields = attributeInventory(cloud).products[0].fields
    for (const field of fields) {
      const channel = channelFor(cloud, model, field.key)
      const colors = pointColors(cloud, channel, 'Forest', false, channel.domain)
      for (const bin of field.distributions[0].bins) {
        const i = Array.from(channel.values).indexOf(bin.start)
        const hex = Array.from(colors.slice(i * 3, i * 3 + 3))
          .map((x) => x.toString(16).padStart(2, '0'))
          .join('')
        expect(bin.colour?.toLowerCase()).toEqual('#' + hex)
      }
    }
  })
})
