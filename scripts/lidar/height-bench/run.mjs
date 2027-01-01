import { createLazPerf } from 'laz-perf'
import { eachPoint, GroundSurface } from '../../../src/lib/lidar/tileChm'
import { planLargeLaz } from '../../../src/lib/lidar/largeLaz'

const { performance, WebAssembly, fetch } = globalThis
const now = () => performance.now()

export async function measure(file) {
  const plan = await planLargeLaz(file, { epsg: null, crsRecords: [] })
  const { header } = plan
  if (header.points > 12_000_000) throw Error('Use a clip with at most 12 million points.')
  const laz = header.compressed ? await createLazPerf({ locateFile: () => '/laz.wasm' }) : null
  const [ox, oy] = header.min,
    s = header.scale,
    o = header.offset
  const buf = new Float64Array(Math.min(header.points, 1_000_000) * 3)
  const xy = [],
    z = []
  let k = 0
  await eachPoint(
    laz,
    plan,
    async (c) => new Uint8Array(await file.slice(c.start, c.start + c.bytes).arrayBuffer()),
    (xi, yi, zi, cls, withheld) => {
      if (withheld || cls === 7 || cls === 18) return
      const x = xi * s[0] + o[0],
        y = yi * s[1] + o[1],
        height = zi * s[2] + o[2]
      if (cls === 2 || cls === 9) {
        xy.push(x - ox, y - oy)
        z.push(height)
      }
      if (k < buf.length) {
        buf[k++] = x
        buf[k++] = y
        buf[k++] = height
      }
    },
  )
  const xyz = buf.subarray(0, k),
    n = k / 3
  const ground = { xy: new Float64Array(xy), z: new Float64Array(z), n: z.length }
  const tin = new GroundSurface(ground, ox, oy)
  const started = now()
  const { instance } = await WebAssembly.instantiateStreaming(fetch('/walk.wasm'))
  const w = instance.exports
  const init = now()
  w.prepare(z.length, tin.triangles.length, n)
  const mem = w.memory.buffer
  const inputs = [ground.xy, ground.z, tin.triangles, tin.halfedges]
  inputs.forEach((arr, i) => new arr.constructor(mem, w.address(i), arr.length).set(arr))
  const batch = new Float64Array(mem, w.address(4), xyz.length)
  const values = new Float64Array(mem, w.address(5), n)
  const setup = now()
  const js = new Float64Array(n),
    rust = new Float64Array(n)
  const nativeHeight = (i) => Math.round((xyz[3 * i + 2] - tin.heightAt(xyz[3 * i], xyz[3 * i + 1])) / s[2]) * s[2]
  function javascript() {
    const t = now()
    for (let i = 0; i < n; i++) js[i] = nativeHeight(i)
    return now() - t
  }
  function wasm() {
    const t = now()
    batch.set(xyz)
    const start = now()
    const processed = w.normalize(s[2], ox, oy, n, 0, 0)
    const end = now()
    rust.set(values)
    let fallback = 0
    for (let i = 0; i < n; i++)
      if (i >= processed || !Number.isFinite(rust[i])) {
        fallback++
        rust[i] = nativeHeight(i)
      }
    return { kernelMs: end - start, withCopiesMs: now() - t, fallback }
  }
  const trials = []
  let mismatches = 0,
    maxErrorM = 0
  // Warm each path once. Alternate the order of the measured pairs.
  javascript()
  wasm()
  for (let round = 0; round < 6; round++) {
    const trial = round % 2 ? { ...wasm(), jsMs: javascript() } : { jsMs: javascript(), ...wasm() }
    let different = 0
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(js[i]) || !Number.isFinite(rust[i])) throw Error('Missing height')
      if (js[i] !== rust[i]) {
        different++
        maxErrorM = Math.max(maxErrorM, Math.abs(js[i] - rust[i]))
      }
    }
    mismatches = Math.max(mismatches, different)
    trials.push({ ...trial, different })
  }
  return {
    points: header.points,
    queries: n,
    ground: z.length,
    triangles: tin.triangles.length / 3,
    scaleM: s[2],
    initMs: init - started,
    setupMs: setup - init,
    memoryBytes: mem.byteLength,
    mismatches,
    maxErrorM,
    trials,
  }
}
