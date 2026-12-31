import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import proj4 from 'proj4'
import { BC_ALBERS_CSRS } from '../../../src/lib/geo/projectedCrs'
import { terrainNetwork } from '../../../src/lib/watershed/terrainScreen'
import { terrainNetwork as fast } from '../../../src/lib/watershed/fast'
import { extractStreams, downstreamCells, longestFlowPath } from '../../../src/lib/watershed/flow'
import { extractStreams as shared, streamSegments } from '../../../src/lib/watershed/shared'
import { screenStream } from '../../../src/lib/watershed/streamScreen'
import assert from 'node:assert/strict'
const now = () => performance.now() / 1000
const sha = (x) => createHash('sha256').update(x).digest('hex')
const dir = process.argv[2],
  id = +process.argv[3]
const input = dir + '/grid',
  output = dir + '/flow'
const b = readFileSync(input),
  width = b.readUInt32LE(0),
  height = b.readUInt32LE(4),
  n = width * height
assert.equal(b.length, 24 + 4 * n)
const values = Float64Array.from(new Float32Array(b.buffer, b.byteOffset + 24, n))
const grid = { width, height, values, origin: [b.readDoubleLE(8), b.readDoubleLE(16)], cellM: 1 }
const proj = proj4('EPSG:4326', BC_ALBERS_CSRS),
  ll = (xy) => proj.inverse(xy)
const r = { n, id }
function rust() {
  const start = now(),
    [compute, flood] = execFileSync('./flowcore', [input, output], { encoding: 'utf8' }).trim().split(' ').map(Number)
  const buf = readFileSync(output)
  assert.equal(buf.length, n * 6)
  const directions = new Int8Array(buf.buffer, buf.byteOffset, n),
    limited = new Uint8Array(buf.buffer, buf.byteOffset + n, n)
  const accumulation = Float64Array.from(
    new Uint32Array(buf.buffer.slice(buf.byteOffset + 2 * n, buf.byteOffset + 6 * n)),
  )
  r.rust = now() - start
  r.compute = compute
  r.flood = flood
  return { directions, limited, accumulation }
}
const nets = {}
for (const m of [
  ['base', 'fast', 'rust'],
  ['fast', 'rust', 'base'],
  ['rust', 'base', 'fast'],
][id % 3]) {
  const t = now()
  nets[m] = m === 'base' ? terrainNetwork(grid) : m === 'fast' ? fast(grid) : rust()
  r[m] = now() - t
}
for (const key of ['directions', 'limited', 'accumulation']) {
  for (const m of ['fast', 'rust']) {
    const x = nets.base[key],
      y = nets[m][key]
    assert(
      Buffer.from(x.buffer, x.byteOffset, x.byteLength).equals(Buffer.from(y.buffer, y.byteOffset, y.byteLength)),
      key + ' mismatch ' + m,
    )
  }
}
const hashes = {},
  layers = []
for (const m of id % 2 ? ['base', 'shared'] : ['shared', 'base']) {
  const t = now(),
    { directions: d, accumulation: a } = m === 'base' ? nets.base : nets.rust
  const next = m === 'shared' ? downstreamCells(d, grid) : undefined
  const length = next ? longestFlowPath(d, grid, next) : undefined
  const outputs = []
  for (const ha of [1, 0.5, 2, 5]) {
    const thresholdM2 = ha * 10000,
      lines =
        m === 'base'
          ? extractStreams(a, d, grid, ll, { thresholdM2 })
          : shared(length, a, d, grid, ll, { thresholdM2, next })
    const bin = gzipSync(JSON.stringify(lines))
    outputs.push(bin)
    if (m === 'shared')
      layers.push({
        ha,
        count: lines.features.length,
        bytes: bin.length,
        metres: lines.features.reduce((s, v) => s + v.properties.lengthM, 0),
      })
  }
  r[m + 'Lines'] = now() - t
  hashes[m] = outputs.map(sha)
  if (m === 'shared') writeFileSync(dir + '/streams-1ha.geojson.gz', outputs[0])
}
assert.deepEqual(hashes.base, hashes.shared)
r.layers = layers
r.parity = true
r.hashes = hashes.base
const d = nets.rust.directions,
  acc = nets.rust.accumulation,
  next = downstreamCells(d, grid)
const segments = streamSegments(acc, d, grid, 10000, 5, next)
const reachRecords = segments.map(({ cells, lengthM, endsAtConfluence }, idx) => {
  const own = cells[cells.length - (endsAtConfluence ? 2 : 1)],
    end = cells.at(-1)
  return {
    id: 'stream-' + (idx + 1),
    ownHa: acc[own] / 1e4,
    limited: !!nets.rust.limited[own],
    grade: (values[cells[0]] - values[end]) / lengthM,
  }
})
writeFileSync(dir + '/reaches.json', JSON.stringify(reachRecords))
const props = JSON.parse(readFileSync(dir + '/mapped.json', 'utf8'))
const t = now()
const results = props.map((p) => {
  const reach = {
    upstreamAreaHa: p.upstream_area_ha,
    mapUpstreamMm: p.map_upstream,
    channelWidthM: p.channel_width > 0 ? p.channel_width : undefined,
    widthSource: p.channel_width_source,
  }
  const screen = screenStream({ reach })
  return {
    ...p,
    widthM: screen.widthM,
    source: screen.source,
    possible: screen.alternatives ?? null,
    near: screen.nearEdgesM,
    candidate: screen.candidate,
  }
})
r.classSeconds = now() - t
writeFileSync(dir + '/classes.json', JSON.stringify(results))
console.log(JSON.stringify(r))
