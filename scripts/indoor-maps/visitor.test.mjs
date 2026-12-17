import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { zipSync } from 'fflate'
import { archive, digest, pin, visitorFiles } from './visitor.mjs'

const bytes = readFileSync(archive)
const { sha256 } = JSON.parse(readFileSync(pin, 'utf8'))
const files = visitorFiles(bytes, sha256)

test('the public visitor pins one module, two workers, six drawings and license notices', () => {
  assert.equal(Object.keys(files).length, 10)
  assert.equal(Object.keys(files).filter((key) => key.endsWith('.bin')).length, 6)
  assert.throws(() => visitorFiles(bytes.subarray(1), sha256), /checksum/)
})

test('reject incomplete packages and extra files even when the checksum matches', () => {
  const check = (entries) => {
    const data = zipSync(entries, { level: 0 })
    return () => visitorFiles(data, digest(data))
  }
  const incomplete = { ...files }
  delete incomplete[Object.keys(files).find((name) => name.includes('route.worker-'))]
  assert.throws(check(incomplete), /Incomplete/)
  for (const name of [
    'campus-interiors.json',
    'assets/floor.dwg',
    'sport-plans.json',
    'assets/2-other.bin',
    '../test',
  ]) {
    assert.throws(check({ ...files, [name]: Uint8Array.of(1) }), /Unexpected/)
  }
})
