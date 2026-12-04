// npx tsx node-run.mts <tile.laz> <out.json>: the tile CHM in Node, alone (no neighbours); writes
// the grid's frame to out.json and its cells to out.json.f32 for compare-tif.mjs and seams.mjs.
// Imports resolve from the repository; run it from there.
import { openAsBlob, writeFileSync } from 'node:fs'
import { createLazPerf } from 'laz-perf'
import { inspectLas } from '../../../src/lib/lidar/lasInspect'
import { planLargeLaz } from '../../../src/lib/lidar/largeLaz'
import { tileChm } from '../../../src/lib/lidar/tileChm'

const path = process.argv[2], out = process.argv[3]
const blob = await openAsBlob(path)
const file = new File([blob], path.split('/').pop()!)
const t0 = performance.now()
const plan = await planLargeLaz(file, await inspectLas(file))
console.log('header min/max', plan.header.min, plan.header.max, 'format', plan.header.pointFormat, 'chunks', plan.chunks.length)
const module = await createLazPerf()
const read = async (c: { start: number; bytes: number }) => new Uint8Array(await file.slice(c.start, c.start + c.bytes).arrayBuffer())
let lastPhase = ''
const { grid, stats } = await tileChm({ module, plan, read, onProgress: (p) => { if (p !== lastPhase) { console.log(p, ((performance.now() - t0) / 1000).toFixed(1)); lastPhase = p } } })
console.log(JSON.stringify(stats, null, 1))
console.log('total s', ((performance.now() - t0) / 1000).toFixed(1), 'heap MB', (process.memoryUsage().rss / 1e6).toFixed(0))
writeFileSync(out, JSON.stringify({ west: grid.west, north: grid.north, width: grid.width, height: grid.height }))
writeFileSync(out + '.f32', Buffer.from(grid.values.buffer))
