import { test } from 'node:test'
import assert from 'node:assert/strict'
import { poseRendered, transitionScore, caughtUp, checkExposureFrames } from './transition.mjs'
const rgb = (v) => ({ width: 8, height: 8, channels: 4, data: new Uint8Array(256).fill(v) })
const rect = { x: 0.5, y: 0, width: 0.5, height: 1 }
test('counts only excursions inside the road view and localizes an exposed hole', () => {
  const f = rgb(70)
  f.data.fill(255, 0, 4)
  assert.equal(transitionScore(rgb(10), f, rgb(90), rect).flashShare, 0)
  f.data.fill(240, 16, 20)
  const score = transitionScore(rgb(10), f, rgb(90), rect)
  assert.equal(score.flashShare, 1 / 32)
  assert.equal(score.cellShare, 0.5)
  assert.equal(score.worstCell, 0)
  assert.equal(score.endpointMae, 80)
  assert.equal(transitionScore(rgb(150), rgb(0), rgb(160), rect).flashShare, 1)
  assert.throws(() => transitionScore(rgb(5), { ...f, width: 4 }, rgb(5), rect))
})
test('a stale acknowledgement or partial release does not finish the trace', () => {
  const a = { generation: 1 },
    b = { generation: 2, time: 50 }
  const probe = { scenes: [{ region: b }], now: 550, sent: [a, b, b], applied: [b, a], pending: 0, errors: [] }
  assert.equal(caughtUp(probe, 2, 1), false)
  probe.applied.push(b)
  assert.equal(caughtUp(probe, 2, 1), true)
  probe.now = 450
  assert.equal(caughtUp(probe, 2, 1), false)
  probe.now = 550
  probe.scenes.push({ region: { generation: 3 } })
  assert.equal(caughtUp(probe, 2, 1), false)
  probe.scenes.pop()
  probe.pending = 1
  assert.equal(caughtUp(probe, 2, 1), false)
})
test('RGB and RGBA compositor frames can alternate without changing the sampled pixels', () => {
  const image = rgb(70)
  const three = { width: 8, height: 8, channels: 3, data: new Uint8Array(8 * 8 * 3).fill(70) }
  assert.equal(transitionScore(image, three, image, rect).flashShare, 0)
  three.data.fill(255, 12, 15)
  assert.equal(transitionScore(image, three, image, rect).flashShare, 1 / 32)
  assert.throws(() => transitionScore(image, three, image, { ...rect, x: 1 }))
})

test('checks visible exposure changes in both directions and a return to the original brightness', () => {
  const frames = { settled: rgb(80), lab: rgb(76), adjusted: rgb(115), restored: rgb(81) }
  const means = checkExposureFrames(frames, -0.1)
  assert.ok(Math.abs(means.preset - 76) < 1e-6)
  assert.doesNotThrow(() => checkExposureFrames({ ...frames, lab: rgb(93) }, 0.5))
  assert.throws(() => checkExposureFrames(frames, 0.5), /Tree Lab/)
  assert.throws(() => checkExposureFrames({ ...frames, lab: rgb(80) }, -0.1), /Tree Lab/)
  assert.throws(() => checkExposureFrames({ ...frames, restored: rgb(76) }, -0.1), /reset/)
  assert.throws(() => checkExposureFrames({ ...frames, adjusted: rgb(80) }, -0.1), /Manual/)
})

test('camera movement and repeated stats cannot supply a settled GPU baseline', () => {
  const sample = (time, completed) => ({ time, queue: { completed } })
  const probe = { poseAt: 100, stats: [sample(90, 43), sample(101, 47), sample(105, 48), sample(106, 48)] }
  assert.equal(poseRendered(probe, 95), false)
  probe.stats.push(sample(107, 50))
  assert.equal(poseRendered(probe, 95), true)
  assert.equal(poseRendered(probe, 105), false)
  probe.poseAt = 106
  assert.equal(poseRendered(probe, 95), false)
})
