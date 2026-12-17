import assert from 'node:assert/strict'
import { test } from 'node:test'
import { classifyBlock, derive } from './window.mjs'

test('class boundaries, rounded percent and missing returns', () => {
  assert.deepEqual(Array.from(classifyBlock([NaN, 0, 5, 5.01, 40, 41], false)), [0, 1, 1, 2, 8, 9])
  assert.deepEqual(Array.from(classifyBlock([NaN, 20, 20.04, 20.06, 95, 95.1], true)), [0, 1, 1, 2, 8, 9])
})
test('Horn slope reads both sides of a block and leaves gaps distinct from zero', () => {
  const z = Float32Array.from([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3])
  const { slope, shade, heightClass, slopeClass } = derive(z, [NaN, 0], 2, 1)
  assert.deepEqual([...slope], [100, 100])
  assert.deepEqual([...slopeClass], [9, 9])
  assert.deepEqual([...heightClass], [0, 1])
  assert.equal(shade[0], shade[1])
  z[5] = NaN
  const hole = derive(z, [20, 20], 2, 1)
  assert.ok(Number.isNaN(hole.slope[0]))
  assert.equal(hole.shade[0], 0)
  assert.equal(hole.slopeClass[0], 0)
  assert.equal(hole.heightClass[0], 4)
  assert.throws(() => derive(z, [NaN], 1, 1), /Invalid halo/)
})
