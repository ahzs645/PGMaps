import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before, beforeEach } from 'node:test'
import { createServer } from 'vite'
import { formatDesigns } from '../src/pages/dev-indoor-maps/signs/signArt.ts'
import { indoorSignsPlugin } from './indoor-signs-plugin.ts'

// How a list is saved is tested with the places (indoor-marks-plugin.test.mjs). This holds what is the signs' own.
const folder = mkdtempSync(join(tmpdir(), 'indoor-signs-'))
const file = join(folder, 'sign-designs.json')
const plate = { type: 'rect', x: -0.5, y: 1, w: 1, h: 0.4, fill: '#2a6b54' }
const design = { id: 'made-up', name: 'Made up', group: 'campus', items: [plate] }
const words = { type: 'text', text: 'EXIT', x: 0, y: 1.1, size: 0.2, align: 'middle', fill: '#ffffff' }
let server
let port
before(async () => {
  server = await createServer({
    configFile: false,
    root: folder,
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
    server: { host: '127.0.0.1', port: 0, allowedHosts: true, watch: null, ws: false, hmr: false },
    plugins: [indoorSignsPlugin({ file })],
  })
  await server.listen()
  port = server.httpServer.address().port
})
after(async () => {
  await server.close()
  rmSync(folder, { recursive: true })
})
beforeEach(() => writeFileSync(file, formatDesigns([design])))

const hashNow = () => createHash('sha256').update(readFileSync(file)).digest('hex')
const put = (designs, hash = hashNow()) =>
  new Promise((done, fail) => {
    const sent = request(
      {
        host: '127.0.0.1',
        port,
        path: '/__dev_indoor_signs',
        method: 'PUT',
        headers: { 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
      },
      async (res) => {
        let read = ''
        for await (const chunk of res) read += chunk
        done({ status: res.statusCode, ...JSON.parse(read) })
      },
    )
    sent.on('error', fail)
    sent.end(JSON.stringify({ hash, designs }))
  })

test('saves the signs with a line to a shape, and gives the hash for the next save', async () => {
  const next = [{ ...design, items: [plate, words] }]
  const reply = await put(next)
  assert.equal(reply.status, 200)
  assert.deepEqual(reply.designs, next)
  assert.equal(reply.hash, hashNow())
  const text = readFileSync(file, 'utf8')
  assert.equal(text, formatDesigns(next))
  assert.ok(text.includes('\n        ' + JSON.stringify(words) + '\n'))
})
test('leaves the file as it is when a shape cannot be drawn or the file has moved on', async () => {
  const before = readFileSync(file, 'utf8')
  const wrong = await put([{ ...design, items: [{ ...words, text: '\u6f22' }] }])
  assert.equal(wrong.status, 422)
  assert.match(wrong.error, /letter that cannot be drawn/)
  assert.equal((await put([design], 'old')).status, 409)
  assert.equal(readFileSync(file, 'utf8'), before)
})
