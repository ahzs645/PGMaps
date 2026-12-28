// Use only with prepare_client.py on loopback. No source geometry or data in the report.
import { classifyBlock, derive } from './window.mjs'

export async function run(load) {
  const mismatch = { slope: 0, shade: 0, slopeClass: 0, heightClass: 0, storedSlopeClass: 0 }
  let valid = 0
  const timings = []
  const binTimes = []
  for (let k = 0; k < 128; k++) {
    const bytes = await load(k)
    const n = 512 * 512
    const halo = 514 * 514
    const z = new Float32Array(bytes, 0, halo)
    const heights = new Float32Array(bytes, halo * 4, n)
    const s = new Float32Array(bytes, (halo + n) * 4, n)
    const offset = (halo + n + n) * 4
    const h = new Uint8Array(bytes, offset, n)
    const sc = new Uint8Array(bytes, offset + n, n)
    const hc = new Uint8Array(bytes, offset + n * 2, n)
    const start = performance.now()
    const result = derive(z, heights, 512, 512)
    const mid = performance.now()
    const classes = classifyBlock(s, true)
    const canopies = classifyBlock(heights, false)
    const finish = performance.now()
    timings.push(mid - start)
    binTimes.push(finish - mid)
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(s[i])) valid++
      if (!Object.is(Math.round(s[i] * 10), Math.round(result.slope[i] * 10))) mismatch.slope++
      if (result.shade[i] !== h[i]) mismatch.shade++
      if (result.slopeClass[i] !== sc[i]) mismatch.slopeClass++
      if (result.heightClass[i] !== hc[i] || canopies[i] !== hc[i]) mismatch.heightClass++
      if (classes[i] !== sc[i]) mismatch.storedSlopeClass++
    }
  }
  const stats = (a) => {
    const sorted = a.slice().sort((x, y) => x - y)
    return { med: sorted[63], p95: sorted[121], total: sorted.reduce((x, y) => x + y) }
  }
  return { valid, mismatch, combined: stats(timings), classes: stats(binTimes) }
}
