/**
 * Makes the shapes of `src/lib/rocks` with GeoloJS (MIT, `public/licenses/geolojs`), once, so that no page and no
 * phone loads it (docs/rocks.md).
 *
 *   GEOLO_DIR=/path/to/GeoloJS node scripts/rocks/build.mjs
 *
 * Each shape is one metre long, wide and high about its middle, in 254 steps. The first 23 points and `far` are the
 * same rock with fewer faces.
 */
import { strict as assert } from 'node:assert'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import console from 'node:console'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL, URL } from 'node:url'

const REVISION = 'dbf7db3640ab605a32e38804236b0f87bfc24a5d'
const from = path.resolve(process.env.GEOLO_DIR ?? '.cache/GeoloJS')
const at = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: from, encoding: 'utf8' }).trim()
assert.equal(at, REVISION, 'Check GeoloJS out at the revision named in this file.')
const { piece } = await import(pathToFileURL(path.join(from, 'src/index.js')))

/** How GeoloJS is asked for each kind. Its pebbles are the roundest, and look like boulders that ice carried. */
const KINDS = {
  boulder: { kind: 'pebble', weathering: 0.9, transport: 1 },
  stone: { kind: 'boulder', age: 0.5, weathering: 0.9, transport: 1 },
  broken: { kind: 'talus', weathering: 0.1, transport: 0 },
  slab: { kind: 'slab', weathering: 0.3, transport: 0.2 },
}
/** How far each is filled out from an egg towards a box with round edges: boulders lie full and heavy. */
const FULL = { boulder: 0.75, stone: 0.4 }
const EACH = 8
function filled(positions, by) {
  if (!by) return positions
  const out = Float32Array.from(positions)
  for (let i = 0; i < out.length; i += 3) {
    const p = [...out.subarray(i, i + 3)].map((v) => 2 * v)
    const more = (Math.hypot(...p) / Math.hypot(...p.map((v) => v * v)) ** 0.5) ** by
    out.set(
      p.map((v) => (v * more) / 2),
      i,
    )
  }
  // Out to its own size again on every side.
  for (let k = 0; k < 3; k++) {
    const all = Array.from({ length: out.length / 3 }, (_, i) => out[3 * i + k])
    const [low, high] = [Math.min(...all), Math.max(...all)]
    all.forEach((v, i) => (out[3 * i + k] = (v - low) / (high - low) - 0.5))
  }
  return out
}
const bytes = (list) => Buffer.from(list).toString('base64')
const shapes = Object.fromEntries(
  Object.entries(KINDS).map(([name, how]) => [
    name,
    Array.from({ length: EACH }, (_, i) => {
      const [fine, plain] = ['mid', 'far'].map((lod) =>
        piece({ rock: 'granite', size: [1, 1, 1], seed: 11 + 7 * i, lod, ...how }),
      )
      assert(fine.positions.length / 3 < 256)
      assert.deepEqual(fine.positions.slice(0, plain.positions.length), plain.positions)
      return {
        points: bytes(Int8Array.from(filled(fine.positions, FULL[name]), (v) => Math.round(v * 254))),
        fine: bytes(fine.indices),
        plain: bytes(plain.indices),
      }
    }),
  ]),
)
const out = new URL('../../src/lib/rocks/rocks.generated.json', import.meta.url)
await writeFile(out, JSON.stringify({ from: `GeoloJS ${REVISION}`, shapes }, null, 1) + '\n')
console.log(
  Object.entries(shapes)
    .map(([name, list]) => `${name} ${list.length}`)
    .join(', '),
)
