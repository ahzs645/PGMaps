import assert from 'node:assert/strict'
import process from 'node:process'
import test from 'node:test'
import { Mesh, PlaneGeometry } from 'three'
import 'tsx/esm'

const { forestRules, inspectBases, projectedRepeats, readBank, surveyStage } = await import('./survey.mjs')
const { center } = await import('../../src/pages/dev-michael-simulator/core/trail.ts')
const { stages } = await import('../../src/pages/dev-michael-simulator/core/route.ts')
const stage = stages.find((s) => s.land === 'summit')

test('placement probes read the drawn terrain and exclude scenery past the end of the drive', () => {
  const road = new Mesh(new PlaneGeometry(60, 20).rotateX(-Math.PI / 2).translate(0, 7, -10))
  road.userData = { rows: [0, 20], step: 6 }
  const x = center(stage.land, 10)
  const sample = { species: 'sage', x, y: 7, z: -10, height: 0.5 }
  const actual = inspectBases(stage, road, [
    sample,
    { ...sample, species: 'pebbles', y: 7.09 },
    { ...sample, species: 'scree' },
    { ...sample, x: 10, y: 7.04 },
    { ...sample, x: 11, y: 7.2 },
    { ...sample, x: -12, y: 6.4 },
    { ...sample, z: -stage.size - 1 },
  ])
  assert.deepEqual(actual, {
    bases: 6,
    high: 2,
    buried: 1,
    paved: 0,
    inLane: 1,
    highest: { species: 'sage', x: 11, s: 10, gap: 0.2 },
  })
  assert.equal(road.geometry.drawRange.count, Infinity)
  assert.throws(() => inspectBases(stage, road, [{ ...sample, x: 100 }]), /No terrain/)
  assert.equal(road.geometry.drawRange.count, Infinity)
})

test('ForestRules is loaded only from an explicit checkout', () => {
  assert.throws(() => forestRules(), /FOREST_RULES_DIR/)
})

if (process.env.FOREST_RULES_DIR) {
  test('the creek stage keeps both renderer inputs grounded and clear of the motel forecourt', async () => {
    const rules = await forestRules(process.env.FOREST_RULES_DIR)
    const { bank } = readBank()
    const report = surveyStage(
      stages.find((s) => s.land === 'creek'),
      bank,
      rules,
    )
    assert(report.matched >= report.bases && report.bases > 0 && report.liveTrees > 0)
    assert(report.slope.degrees > 0 && report.fold.degrees > 0)
    assert.equal(report.inLane + report.high + report.buried + report.paved, 0)
    assert(report.singleModelPairs > 0 && report.projectedPairs <= report.singleModelPairs)
  })

  test('ForestRules counts identical shapes after rotation and uses the same views for the control', async () => {
    const { scoreViews } = await forestRules(process.env.FOREST_RULES_DIR)
    const flat = { land: 'shop', size: 10 }
    const a = { id: 0, x: 1, z: -5, yaw: 0, width: 1, height: 1, model: 'a', species: 'sage' }
    const b = { ...a, id: 1, x: -1, yaw: 1 }
    const original = projectedRepeats(flat, [a, b], scoreViews)
    assert.equal(original.views, 4)
    assert.equal(original.peak.view, '0-north')
    assert.equal(original.projectedPairs, 1)
    const varied = projectedRepeats(flat, [a, { ...b, model: 'b' }], scoreViews)
    assert.equal(varied.singleModelPairs, 1)
    assert.equal(varied.projectedPairs, 0)
    assert.deepEqual(varied.comparison, [{ species: 'sage', projectedPairs: 0, singleModelPairs: 1 }])
    assert.equal(varied.peak, null)
  })
}
