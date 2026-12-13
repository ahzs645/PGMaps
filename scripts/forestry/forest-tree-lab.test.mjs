import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tsImport } from 'tsx/esm/api'
const { readRelease } = await tsImport('./forest-tree-lab.ts', import.meta.url)

test('rejects substituted release bytes before decompressing or reading worker metadata', () => {
  assert.throws(() => readRelease(Buffer.from('not a ZIP')), /Forest Tree Lab .* checksum mismatch/)
})
