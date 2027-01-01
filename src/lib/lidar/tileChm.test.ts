import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { createLazPerf } from 'laz-perf'
import { inspectLas } from './lasInspect'
import { planLargeLaz, type LargeLazPlan } from './largeLaz'
import { chmLayout, classFields, GroundSurface, groundNear, tileChm, type HeightFactory } from './tileChm'
import { heightFactory, loadHeightFactory } from './heightWasm'

type Pt = { x: number; y: number; z: number; cls: number; withheld?: boolean }

/** An uncompressed LAS 1.4 format-6 plan over `points`, at 1 cm, read in chunks of `per`. */
function plainPlan(points: Pt[], per = 7) {
  const length = 30
  const bytes = new Uint8Array(points.length * length)
  const view = new DataView(bytes.buffer)
  points.forEach((p, i) => {
    const at = i * length
    view.setInt32(at, Math.round(p.x * 100), true)
    view.setInt32(at + 4, Math.round(p.y * 100), true)
    view.setInt32(at + 8, Math.round(p.z * 100), true)
    bytes[at + 15] = p.withheld ? 0x04 : 0
    bytes[at + 16] = p.cls
  })
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y),
    zs = points.map((p) => p.z)
  const chunks = []
  for (let first = 0; first < points.length; first += per) {
    const n = Math.min(per, points.length - first)
    chunks.push({ start: first * length, bytes: n * length, points: n, firstPoint: first })
  }
  const plan = {
    name: 'synthetic.las',
    header: {
      version: '1.4',
      pointFormat: 6,
      pointLength: length,
      pointOffset: 0,
      points: points.length,
      scale: [0.01, 0.01, 0.01],
      offset: [0, 0, 0],
      min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)],
      max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)],
      compressed: false,
      epsg: 3005,
      verticalEpsg: null,
    },
    metadata: new Uint8Array(),
    extraCrs: [],
    chunks,
    epsg: 3005,
  } as LargeLazPlan
  const read = async (c: { start: number; bytes: number }) => bytes.slice(c.start, c.start + c.bytes)
  return { plan, read }
}

const ground = (x: number, y: number) => 100 + 0.1 * x + 0.05 * y

function sloped(): Pt[] {
  const pts: Pt[] = []
  for (let x = 1000; x <= 1010; x += 2)
    for (let y = 2000; y <= 2010; y += 2) pts.push({ x, y, z: ground(x, y), cls: 2 })
  return pts
}

const kernel = new WebAssembly.Module(readFileSync('src/lib/lidar/canopy_height.wasm'))
const rust = heightFactory(kernel)

describe('canopy height batches', () => {
  const source = () =>
    plainPlan(
      [
        ...sloped(),
        { x: 1000, y: 2000, z: 294.01, cls: 9 },
        { x: 1002, y: 2003, z: 999, cls: 7 },
        { x: 1002, y: 2003, z: 999, cls: 2, withheld: true },
        ...Array.from({ length: 34000 }, (_, i) => {
          const x = 1000 + ((i * 31) % 1001) / 100
          const y = 2000 + ((i * 71) % 1001) / 100
          return { x, y, z: ground(x, y) + (i % 85) - 2, cls: 5 }
        }),
        { x: 1012, y: 2006, z: 319, cls: 5 },
        { x: 1100, y: 2006, z: 315, cls: 5 },
      ],
      33000,
    )

  async function compare(factory: HeightFactory) {
    const input = { module: null, ...source(), now: () => 0 }
    const reference = await tileChm(input)
    const result = await tileChm({ ...input, heightFactory: factory })
    const { normalization, ...stats } = result.stats
    expect({ ...stats, normalization: reference.stats.normalization }).toEqual(reference.stats)
    expect(new Uint8Array(result.grid.values.buffer)).toEqual(new Uint8Array(reference.grid.values.buffer))
    return normalization!
  }

  it('preserves masks, rounding, duplicate ground, both extrapolators, partial batches and flags', async () => {
    const stats = await compare(rust)
    expect(stats).toMatchObject({ engine: 'rust-wasm', batches: 4, wasmPoints: 34037 })
    expect(stats.wasmBytes).toBeGreaterThan(0)
  })

  it('only releases old mesh storage after the replacement is ready for both engines', () => {
    const xy = Float64Array.of(0, 0, 2, 0, 0, 2)
    const z = Float64Array.of(100, 101, 100)
    const surface = new GroundSurface({ xy, z, n: 3 }, 0, 0)
    const buffers = [xy.buffer, z.buffer, surface.triangles.buffer, surface.halfedges.buffer]
    expect(surface.prepareBatch(heightFactory(kernel, 1))).toBe('memory-limit')
    expect(buffers.every((buffer) => buffer.byteLength > 0)).toBe(true)
    expect(surface.heightAt(1, 0.5)).toBe(100.5)
    expect(typeof surface.prepareBatch(rust)).toBe('object')
    if ('transfer' in ArrayBuffer.prototype) expect(buffers.map((buffer) => buffer.byteLength)).toEqual([0, 0, 0, 0])
    expect(surface.heightAt(1, 0.5)).toBe(100.5)
    expect(Number.isFinite(surface.heightAt(5, 5))).toBe(true)
  })

  it('rounds both signs of half units like the LAS writer, including negative zero', () => {
    const surface = new GroundSurface(
      { xy: Float64Array.of(0, 0, 2, 0, 0, 2), z: Float64Array.of(100, 101, 100), n: 3 },
      516000,
      5980000,
    )
    const batch = surface.prepareBatch(rust)
    if (typeof batch === 'string') throw Error(batch)
    const z = [98, 99, 100, 101, 102]
    for (const [i, value] of z.entries()) batch.xyz.set([516001, 5980000.5, value], 3 * i)
    expect(surface.normalizeBatch(batch, 1, z.length)).toBe(z.length)
    for (const [i, value] of z.entries()) expect(batch.heights[i]).toBe(Math.round(value - 100.5))
  })

  it('finishes a short batch in JS from the returned triangle and resumes Rust on the next chunk', async () => {
    const stats = await compare((mesh) => {
      const batch = rust(mesh)
      if (typeof batch === 'string') throw Error(batch)
      const run = batch.normalize
      batch.normalize = (scale, x, y, count, last, flip) => run(scale, x, y, count - 1, last, flip)
      return batch
    })
    expect(stats).toMatchObject({ batches: 4, wasmPoints: 34034 })
    expect(stats.reason).toBeUndefined()
  })

  it('replays a trapped batch exactly once and continues the rest of the file in JavaScript', async () => {
    let calls = 0
    const stats = await compare((mesh) => {
      const batch = rust(mesh)
      if (typeof batch === 'string') throw Error(batch)
      const run = batch.normalize
      batch.normalize = (...args) => {
        const done = run(...args)
        if (++calls === 2) {
          batch.heights.fill(77)
          throw new WebAssembly.RuntimeError('Synthetic trap')
        }
        return done
      }
      return batch
    })
    expect(calls).toBe(2)
    expect(stats).toMatchObject({ engine: 'mixed', reason: 'runtime-failed', wasmPoints: 16384 })
  })

  it('keeps the JavaScript surface on memory limits and invalid or missing modules', async () => {
    expect(await compare(heightFactory(kernel, 1))).toMatchObject({ engine: 'javascript', reason: 'memory-limit' })
    const empty = new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))
    expect(await compare(heightFactory(empty))).toMatchObject({ reason: 'setup-failed', wasmPoints: 0 })
    expect(await compare(await loadHeightFactory('data:application/wasm,invalid'))).toMatchObject({
      engine: 'javascript',
      reason: 'unavailable',
    })
  })
})

describe('tileChm', () => {
  it('reads class and withheld from both record layouts', () => {
    expect(classFields(6)).toEqual({ classByte: 16, classMask: 0xff, withheldByte: 15, withheldBit: 0x04 })
    expect(classFields(1)).toEqual({ classByte: 15, classMask: 0x1f, withheldByte: 15, withheldBit: 0x80 })
  })

  it('lays the grid on whole metres round the extent', () => {
    expect(chmLayout([386335.4, 5810980.2, 387871.6, 5812405.9])).toEqual({
      west: 386335,
      north: 5812406,
      width: 1537,
      height: 1426,
      cellM: 1,
    })
  })

  it('takes the highest return above the ground in each cell', async () => {
    const pts = [
      ...sloped(),
      { x: 1003.5, y: 2004.5, z: ground(1003.5, 2004.5) + 12.34, cls: 5 },
      { x: 1003.2, y: 2004.2, z: ground(1003.2, 2004.2) + 3, cls: 5 },
      // Noise, withheld and anything above 80 m are dropped.
      { x: 1006.5, y: 2006.5, z: ground(1006.5, 2006.5) + 30, cls: 7 },
      { x: 1006.5, y: 2006.5, z: ground(1006.5, 2006.5) + 40, cls: 18 },
      { x: 1006.6, y: 2006.6, z: ground(1006.6, 2006.6) + 50, cls: 5, withheld: true },
      { x: 1006.7, y: 2006.7, z: ground(1006.7, 2006.7) + 81, cls: 5 },
      { x: 1006.8, y: 2006.8, z: ground(1006.8, 2006.8) + 7, cls: 1 },
      // Below the ground reads 0.
      { x: 1001.5, y: 2001.5, z: ground(1001.5, 2001.5) - 0.4, cls: 1 },
    ]
    const { plan, read } = plainPlan(pts)
    const { grid, stats } = await tileChm({ module: null, plan, read })
    expect([grid.west, grid.north, grid.width, grid.height]).toEqual([1000, 2010, 10, 10])
    const at = (x: number, y: number) =>
      grid.values[Math.floor(grid.north - y) * grid.width + Math.floor(x - grid.west)]
    expect(at(1003.5, 2004.5)).toBeCloseTo(12.34, 2)
    expect(at(1006.5, 2006.5)).toBeCloseTo(7, 2)
    expect(at(1001.5, 2001.5)).toBe(0)
    expect(stats.dropped).toEqual({ withheld: 1, noise: 2, aboveMax: 1 })
    expect(stats.ground).toBe(36)
    expect(stats.extrapolated + stats.nearest).toBe(0)
    // Ground returns are on the plane, so every cell holding one reads 0.
    expect(at(1002.5, 2002.5)).toBeNaN()
  })

  it('keeps the lowest of ground returns at one position', async () => {
    const pts = [...sloped(), { x: 1004, y: 2004, z: ground(1004, 2004) - 1, cls: 2 }]
    const { plan, read } = plainPlan(pts)
    const { stats } = await tileChm({ module: null, plan, read })
    expect(stats.groundDuplicates).toBe(1)
    expect(stats.ground).toBe(37)
  })

  it('retains all own ground during the edge scan, or drops the entire cache when full', async () => {
    const { plan, read } = plainPlan([
      ...sloped(),
      { x: 1000, y: 2000, z: -0.01, cls: 9 },
      { x: 1010, y: 2000, z: 0, cls: 2, withheld: true },
      { x: 1010, y: 2000, z: 0, cls: 7 },
      { x: 1004.2, y: 2004.5, z: ground(1004.2, 2004.5) + 30, cls: 5 },
    ])
    const scan = (bytes: number) =>
      groundNear(null, plan, read, [[1009, 2000, 1010, 2010]], undefined, undefined, bytes)
    const full = await scan(37 * 12)
    const overflow = await scan(37 * 12 - 1)
    expect(full.z.length).toBe(6)
    expect(full.ownGround?.[0].length).toBe(37 * 3)
    expect(full.ownGround?.[0].at(-1)).toBe(-1)
    expect(overflow.ownGround).toBeUndefined()
    expect(overflow.xy).toEqual(full.xy)
    expect(overflow.z).toEqual(full.z)
    const input = { module: null, plan, read, now: () => 0, extraGround: [{ xy: full.xy, z: full.z }] }
    const streamed = await tileChm({ ...input, ownGround: overflow.ownGround })
    expect(await tileChm({ ...input, ownGround: full.ownGround })).toEqual(streamed)
  })

  it('extrapolates outside the triangulation by inverse distance, else the nearest return', () => {
    const xy = new Float64Array([0, 0, 10, 0, 0, 10, 10, 10])
    const surface = new GroundSurface({ xy, z: new Float64Array([1, 2, 3, 4]), n: 4 }, 0, 0)
    expect(surface.heightAt(5, 5)).toBeCloseTo(2.5, 9)
    // 2 m east of the square: the three nearest within 50 m are (10, 0), (10, 10) and (0, 0).
    const d = [Math.hypot(2, 5), Math.hypot(2, 5), Math.hypot(12, 5)]
    const expected = (2 / d[0] + 4 / d[1] + 1 / d[2]) / (1 / d[0] + 1 / d[1] + 1 / d[2])
    expect(surface.heightAt(12, 5)).toBeCloseTo(expected, 9)
    expect(surface.extrapolated).toBe(1)
    expect(surface.heightAt(500, 8)).toBe(4)
    expect(surface.nearest).toBe(1)
  })

  it('closes the ground over the edge with a neighbour’s returns', async () => {
    const { plan, read } = plainPlan([
      ...sloped(),
      { x: 1009.5, y: 2009.5, z: ground(1009.5, 2009.5) + 5, cls: 5 },
      { x: 1010.4, y: 2009.5, z: ground(1010.4, 2009.5) + 5, cls: 5 },
    ])
    const neighbour = plainPlan(
      [1012, 1014].flatMap((x) => [2000, 2004, 2008, 2012].map((y) => ({ x, y, z: ground(x, y), cls: 2 }))),
    )
    const edge = await groundNear(null, neighbour.plan, neighbour.read, [[1010, 1990, 1030, 2030]])
    expect(edge.z.length).toBe(8)
    const alone = await tileChm({ module: null, plan, read })
    const joined = await tileChm({ module: null, plan, read, extraGround: [edge] })
    expect(alone.stats.extrapolated).toBe(1)
    expect(joined.stats.extrapolated).toBe(0)
    expect(joined.stats.neighbourGround).toBe(8)
    const last = joined.grid.values[0 * joined.grid.width + joined.grid.width - 1]
    expect(last).toBeCloseTo(5, 2)
  })

  it('makes a CHM from the LAZ fixture in chunks', async () => {
    const file = new File(
      [new Uint8Array(readFileSync('tests/fixtures/restoration-synthetic.laz'))],
      'restoration-synthetic.laz',
    )
    const plan = await planLargeLaz(file, await inspectLas(file))
    const module = await createLazPerf()
    const read = async (c: { start: number; bytes: number }) =>
      new Uint8Array(await file.slice(c.start, c.start + c.bytes).arrayBuffer())
    const { grid, stats } = await tileChm({ module, plan, read, now: () => 0 })
    expect(stats.points).toBe(plan.header.points)
    expect(stats.ground).toBeGreaterThan(3)
    const filled = grid.values.filter((v) => v === v)
    expect(filled.length + stats.emptyCells).toBe(grid.width * grid.height)
    expect(Math.min(...filled)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...filled)).toBeLessThanOrEqual(80)
    let reads = 0
    const counted = (chunk: { start: number; bytes: number }) => {
      reads++
      return read(chunk)
    }
    const { ownGround } = await groundNear(
      module,
      plan,
      counted,
      [[grid.west, grid.north - 1, grid.west + 1, grid.north]],
      undefined,
      undefined,
      plan.header.points * 12,
    )
    const cached = await tileChm({ module, plan, read: counted, ownGround, now: () => 0 })
    expect(reads).toBe(plan.chunks.length * 2)
    expect(cached.stats).toEqual(stats)
    expect(new Uint8Array(cached.grid.values.buffer)).toEqual(new Uint8Array(grid.values.buffer))
    const accelerated = await tileChm({ module, plan, read, ownGround, heightFactory: rust, now: () => 0 })
    expect(accelerated.stats.normalization?.engine).toBe('rust-wasm')
    expect(new Uint8Array(accelerated.grid.values.buffer)).toEqual(new Uint8Array(grid.values.buffer))
  })
})
