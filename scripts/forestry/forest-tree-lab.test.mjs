import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tsImport } from 'tsx/esm/api'
const { readRelease, downloadArchive } = await tsImport('./forest-tree-lab.ts', import.meta.url)

test('rejects substituted release bytes before decompressing or reading worker metadata', () => {
  assert.throws(() => readRelease(Buffer.from('not a ZIP')), /Forest Tree Lab .* checksum mismatch/)
})

test('a timed-out release request uses the public asset API and still requires a verified archive', async () => {
  const calls = []
  const bytes = await downloadArchive(async (endpoint, { headers }) => {
    calls.push(endpoint)
    assert.equal(headers.Accept, 'application/octet-stream')
    if (calls.length === 1) return { ok: false, status: 504 }
    return { ok: true, arrayBuffer: async () => Buffer.from('unexpected bytes') }
  })
  assert.equal(calls.length, 2)
  assert.match(calls[1], /^https:\/\/api.github.com\/repos\/ahzs645\/forest-tree-lab\/releases\/assets\/\d+$/)
  assert.throws(() => readRelease(bytes), /checksum mismatch/)
})
