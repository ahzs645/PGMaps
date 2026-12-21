import assert from 'node:assert/strict'
import test from 'node:test'
import { joinTrial } from './compile.mjs'

// Three peaks at raster cells 4, 11 and 12. Only the second has a City link.
function sample() {
  const meta = Buffer.from(JSON.stringify({ n: 3, park: [[0, 0, 1, 17, 'White Spruce', 'Picea glauca']] }))
  const b = Buffer.alloc(4 + meta.length + 42)
  b.writeUInt32LE(meta.length)
  meta.copy(b, 4)
  ;[4, 7, 1, 101, 13, 1].forEach((x, i) => b.writeUInt32LE(x, 4 + meta.length + 4 * i))
  return b
}
const csv = 'apex_cell,reference,all_lidar,linear,plus_season,lightgbm_conifer,confidence,decision\r\n'
const row = '11,Picea glauca,Picea glauca,Picea pungens,Picea glauca,True,0.57,Conifer\r\n'
test('links by cumulative cell and keeps disagreement separate', () => {
  assert.deepEqual(joinTrial(sample(), csv + row), [
    [
      1,
      {
        trees: 'Picea glauca',
        linear: 'Picea pungens',
        season: 'Picea glauca',
        group: 'Conifer',
        score: 0.57,
        decision: 'Conifer',
      },
    ],
  ])
})
test('rejects duplicate, misaligned or truncated results', () => {
  assert.throws(() => joinTrial(sample(), csv + row + row), /duplicate/)
  assert.throws(() => joinTrial(sample(), csv + row.replace('11,', '1,')), /without a matching/)
  assert.throws(() => joinTrial(sample(), csv + row.replace('Picea glauca', 'Picea pungens')), /disagrees/)
  assert.throws(() => joinTrial(sample().subarray(1)), Error)
  assert.throws(() => joinTrial(sample().subarray(0, -1)), /Invalid point columns/)
})
