import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import init, * as api from '../dist/lidar.js'
import { run } from '../web/analyze.mjs'
await init({ module_or_path: readFileSync(new URL('../dist/lidar_bg.wasm', import.meta.url)) })
const data = run(api, null, 0.5, 0.05)
assert.equal(data.track.length / 8, 64)
assert.equal(data.groups, 23040)
assert.equal(data.beams.length / 10, data.groups)
assert.ok(data.counts.every((n) => n > 0))
for (let i = 0; i < 64; i++) {
  const [x, y, z] = data.track.slice(i * 8 + 3, i * 8 + 6)
  assert.ok(Math.hypot(x - 32, y - (i + 0.5) / 4, z - 60) < 1e-7)
}
const f = (...v) => new Float64Array(v)
assert.deepEqual([...api.traverse(f(0, 0, 0, 2, 2, 2, 1), f(-1, -1, -1), f(3, 3, 3))], [0, 7])
assert.deepEqual([...api.closest(f(0, 0, 0), f(2, 0, 0), f(1, -1, 1), f(1, 1, 1))], [1, 0, 0, 1, 0, 1])
assert.throws(() => api.decode_las(new Uint8Array(2)), /valid LAS/)
assert.throws(() => api.analyze_plot(f(1, 1, 1, 0, 0, 0, 1, 1, 0), f(0, 0, 0, 2, 2, 2, 1), 0.05), /No supported/)
assert.throws(() => api.analyze_plot(f(1, 1, 1, 0, 0, 0, 1, 1, 0), f(0, 0, 0, 2.5, 2, 2, 1), 0.05), /Invalid integer/)
console.log('Passed WASM geometry, input validation, 64 sensor estimates and 23,040 beams', data.counts)

// Optional local plots are never bundled or uploaded. Keep the 2 m / 50 ms
// settings fixed here to make the coverage examples in the guide repeatable.
for (const path of process.argv.slice(2)) {
  const plot = run(api, new Uint8Array(readFileSync(path)), 2, 0.05)
  const { returns, groups, incomplete, counts, track, beams } = plot
  console.log(path, { returns, groups, incomplete, counts, estimates: track.length / 8, traced: beams.length / 10 })
}
