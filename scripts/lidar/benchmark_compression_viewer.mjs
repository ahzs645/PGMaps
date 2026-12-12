// Compare wire formats with the same browser-side point arrays and validation.
import { Buffer } from 'node:buffer'
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import process from 'node:process'
import { gzipSync, gunzipSync, brotliCompressSync, constants } from 'node:zlib'
import { chromium } from '@playwright/test'

import { readCore } from '../../src/pages/dev-lidar/inventory/pointCodec.ts'
const source = process.argv[3] ?? 'src/pages/dev-lidar/inventory/points'
const output = process.argv[2]
if (!output) throw Error('Pass an output directory')
mkdirSync(output, { recursive: true })
function pack(payload) {
  const { points, ...meta } = JSON.parse(payload)
  const scales = [1e8, 1e8, 100, 100, 1, 1, 1, 1, 1, 1, 1]
  const previous = points[0].map((v, i) => Math.round(v * scales[i]))
  const header = Buffer.from(JSON.stringify({ meta, scales, n: points.length, previous }))
  const start = Math.ceil((4 + header.length) / 4) * 4
  const buf = Buffer.alloc(start + points.length * 44)
  buf.writeUInt32LE(start, 0)
  buf.fill(32, 4, start)
  header.copy(buf, 4)
  for (let i = 0; i < points.length; i++)
    for (let j = 0; j < 11; j++) {
      const v = Math.round(points[i][j] * scales[j])
      if (!Number.isSafeInteger(v) || v / scales[j] !== points[i][j]) throw Error('Precision loss')
      buf.writeInt32LE(v - previous[j], start + 4 * (j * points.length + i))
      previous[j] = v
    }
  return buf
}
function alternatives(saved) {
  const gz = Buffer.from(JSON.parse(saved).data, 'base64')
  const json = gunzipSync(gz)
  const packed = pack(json)
  const gzip = (b) => gzipSync(b, { level: 6 })
  const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } })
  return [
    ['Current base64', 'base64', saved],
    ['Base64 HTTP gzip', 'base64', gzip(saved), 'gzip'],
    ['Gzip JSON', 'gzip', gz],
    ['HTTP Brotli JSON', 'json', br(json), 'br'],
    ['Gzip columns', 'columns', gzip(packed)],
    ['Brotli columns', 'columns-http', br(packed), 'br'],
  ]
}
let entries = []
const server = createServer((req, res) => {
  const i = Number(req.url.slice(1))
  res.setHeader('Cache-Control', 'no-store')
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    res.end('<title>Local LiDAR benchmark</title>')
    return
  }
  if (!entries[i]) {
    res.writeHead(404)
    res.end()
    return
  }
  const [, , buf, encoding] = entries[i]
  if (encoding) res.setHeader('Content-Encoding', encoding)
  res.setHeader('Content-Type', 'application/octet-stream')
  res.setHeader('Content-Length', buf.length)
  res.end(buf)
})
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH })
const results = []
try {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const page = await browser.newPage()
  await page.goto('http://127.0.0.1:' + server.address().port + '/')
  const files = new Set(readdirSync(source))
  const keys = new Set([...files].filter((f) => /^\d+-\d+\.(json|grid)$/.test(f)).map((f) => f.split('.')[0]))
  for (const key of [...keys].sort()) {
    const legacy = files.has(key + '.json')
    const file = key + (legacy ? '.json' : '.grid')
    const bytes = readFileSync(join(source, file))
    // With a migrated inventory, reconstruct the historical JSON baseline from the same values.
    const saved = legacy
      ? bytes
      : Buffer.from(
          JSON.stringify({
            encoding: 'gzip-base64',
            data: gzipSync(JSON.stringify(await readCore(new Response(bytes), false)), { level: 9 }).toString('base64'),
          }),
        )
    entries = alternatives(saved)
    const result = await page.evaluate(
      async (modes) => {
        async function decode(index) {
          const mode = modes[index]
          const res = await fetch('/' + index)
          if (!res.ok) throw Error('Missing data')
          let doc
          if (mode === 'json') doc = await res.json()
          else {
            let stream = res.body
            if (mode === 'base64') {
              const envelope = await res.json()
              if (envelope.encoding !== 'gzip-base64') throw Error('Unknown encoding')
              const binary = atob(envelope.data)
              const bytes = new Uint8Array(binary.length)
              for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
              stream = new Blob([bytes]).stream()
            }
            if (mode !== 'columns-http') stream = stream.pipeThrough(new DecompressionStream('gzip'))
            const plain = new Response(stream)
            if (mode.startsWith('columns')) {
              const buf = await plain.arrayBuffer()
              const start = new DataView(buf).getUint32(0, true)
              const { meta, n, scales, previous } = JSON.parse(
                new TextDecoder().decode(new Uint8Array(buf, 4, start - 4)),
              )
              const data = new DataView(buf, start)
              const points = new Array(n)
              for (let i = 0; i < n; i++) {
                const row = new Array(11)
                for (let j = 0; j < 11; j++) {
                  previous[j] += data.getInt32((j * n + i) * 4, true)
                  row[j] = previous[j] / scales[j]
                }
                points[i] = row
              }
              doc = { ...meta, points }
            } else doc = await plain.json()
          }
          if (
            !Array.isArray(doc.points) ||
            doc.points.length > 2000000 ||
            !doc.points.every(
              (p) =>
                Array.isArray(p) && p.length === 11 && p.every(Number.isFinite) && Number.isInteger(p[4]) && p[4] >= 0,
            )
          )
            throw Error('Unexpected data')
          return doc
        }
        const expected = await decode(0)
        const verify = (doc) => {
          if (
            doc.chunk !== expected.chunk ||
            doc.source_sha256 !== expected.source_sha256 ||
            doc.run_id !== expected.run_id ||
            doc.points.length !== expected.points.length ||
            !doc.points.every((row, i) => row.every((v, j) => v === expected.points[i][j]))
          )
            throw Error('Changed field')
        }
        const runs = modes.map(() => [])
        for (let r = -1; r < 5; r++)
          for (let k = 0; k < modes.length; k++) {
            const index = (k + r + 1) % modes.length
            const t = performance.now()
            const doc = await decode(index)
            const elapsed = performance.now() - t
            verify(doc)
            if (r >= 0) runs[index].push(elapsed)
          }
        return { runs, rows: expected.points.length }
      },
      entries.map((e) => e[1]),
    )
    const stats = {}
    entries.forEach(([name, , buf], i) => {
      const runs = result.runs[i]
      stats[name] = { bytes: buf.length, runs, read_ms: [...runs].sort((a, b) => a - b)[2] }
    })
    results.push({ name: file, browser: browser.version(), rows: result.rows, stats })
    console.log(file, result.rows)
  }
  writeFileSync(join(output, 'viewer.json'), JSON.stringify(results, null, 2) + '\n')
} finally {
  server.close()
  await browser.close()
}
