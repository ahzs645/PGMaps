import assert from 'node:assert/strict'
import test from 'node:test'
import { readPredictions } from './predictions.mjs'
import { joinTrial, reportDigest } from './compile.mjs'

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

function makeScores() {
  const json = Buffer.from(
    JSON.stringify({
      version: 1,
      n: 5,
      sha256: 'grid',
      classes: [
        { name: 'Spruce', latin: 'Picea', conifer: true },
        { name: 'Birch', latin: 'Betula', conifer: false },
      ],
    }),
  )
  const size = Buffer.alloc(4)
  size.writeUInt32LE(json.length)
  return Buffer.concat([
    size,
    json,
    Buffer.from([0, 1, 0, 0, 1, 80, 60, 20, 90, 88, 75, 30, 50, 70, 90, 1, 0, 0, 4, 0]),
  ])
}
test('replay times can vary but changing validation evidence invalidates the release', () => {
  const report = {
    n: 5,
    sha256: 'grid',
    output_sha256: 'scores',
    species: {
      confusion: [
        [2, 1],
        [0, 2],
      ],
    },
    validation_s: 1,
  }
  assert.equal(reportDigest(report), reportDigest({ ...report, validation_s: 2 }))
  assert.notEqual(
    reportDigest(report),
    reportDigest({
      ...report,
      species: {
        confusion: [
          [1, 2],
          [0, 2],
        ],
      },
    }),
  )
  assert.notEqual(reportDigest(report), reportDigest({ ...report, output_sha256: 'new scores' }))
})
test('uses independent group support, separates outliers and disagreements', () => {
  const p = readPredictions(makeScores(), 5, 'grid')
  const ids = [0, 1, 2, 3, 4]
  assert.deepEqual(ids.map(p.group), [0, 1, 2, 0, 0])
  assert.deepEqual(ids.map(p.shortlist), [true, true, false, false, false])
  assert.deepEqual(ids.map(p.confidence), [4, 3, 1, 4, 4])
  assert.match(p.notes(4), /group disagrees/)
  assert.match(p.notes(0), /Held-out/)
})
test('rejects a changed peak sequence, wrong length and invalid score or class', () => {
  const b = makeScores()
  assert.throws(() => readPredictions(b, 5, 'wrong'), /grid/)
  assert.throws(() => readPredictions(b.subarray(0, -1), 5, 'grid'), /grid/)
  b[b.length - 15] = 101
  assert.throws(() => readPredictions(b, 5, 'grid'), /row/)
  b[b.length - 15] = 50
  b[b.length - 20] = 2
  assert.throws(() => readPredictions(b, 5, 'grid'), /row/)
})
