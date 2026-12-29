import { readFileSync } from 'node:fs'
import { prepareAtlanta } from '../src/atlanta'
const atlantaModel = prepareAtlanta(JSON.parse(readFileSync(new URL('../src/atlanta.json', import.meta.url), 'utf8')))
const { findTract, metrics, places, project, startPoint, tracts } = atlantaModel
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anchored, bounds, bucket, format, home, scale, screen, world } from '../src/model'
import { gestures, type Control } from '../src/gestures'
const f = { w: 336, h: 180 }
test('Each tract has a unique geoid and 16 estimates with bounded percentages', () => {
  assert.equal(new Set(tracts.map((t) => t.id)).size, 1002)
  for (const t of tracts) {
    assert.ok(t.rings.length > 0)
    assert.equal(t.values.length, 16)
    for (const [i, v] of t.values.entries())
      if (v !== null) {
        assert.ok(v >= 0)
        if (metrics[i].unit === 'percent') assert.ok(v <= 100)
      }
  }
  for (const [name, x, y] of places) assert.ok(findTract(project(x, y)), name)
})
test('Midtown matches the ACS estimate columns and the correct tract', () => {
  const mid = findTract(startPoint)!
  assert.equal(mid.id, '13121001101')
  assert.deepEqual(
    mid.values,
    [126339, 87.8, 39.2, 396400, 2305, 25.4, 5, 20.8, 12.4, 8.1, 4.9, 43.1, 1997, 2.3, 9.8, 91.8],
  )
})
test('A missing value is distinct from a zero or a capped color', () => {
  assert.equal(format(metrics[9], null), 'N/A')
  assert.equal(bucket(metrics[0], null), -1)
  assert.equal(bucket(metrics[9], 0), 0)
  assert.equal(bucket(metrics[9], 99), 24)
  assert.equal(format(metrics[0], 250001), '$250,000+')
  assert.equal(format(metrics[3], 9999), '<$10,000')
})
test('Viewport projection, inverse and anchored zoom preserve geography on either aspect ratio', () => {
  for (const frame of [f, { w: 155, h: 312 }, { w: 360, h: 190 }]) {
    const p = screen(startPoint, home, frame)
    for (const zoom of [0.65, 1, 2, 8]) {
      const cam = anchored(startPoint, p, zoom, frame)
      const q = world(p, cam, frame)
      assert.ok(Math.hypot(q.x - startPoint.x, q.y - startPoint.y) < 0.00001)
      const edge = bounds({ zoom, x: -9000, y: 9000 }, frame)
      assert.ok(Math.abs(edge.x) + frame.w / 2 / scale(frame, zoom) <= 3700)
      assert.ok(Math.abs(edge.y) + frame.h / 2 / scale(frame, zoom) <= 3100)
    }
  }
})
test('Two fingers zoom then pan. Lifting one does not shift the selected position', () => {
  let moved = home,
    inspects = 0
  const control: Control = {
    camera: () => home,
    move: (c) => (moved = c),
    point: () => startPoint,
    inspect: () => inspects++,
    reset() {},
    release() {},
    frame: f,
  }
  const g = gestures(() => control)
  g.begin([{ x: 80, y: 60 }], true)
  g.update(
    [
      { x: 80, y: 60 },
      { x: 120, y: 60 },
    ],
    true,
  )
  g.update(
    [
      { x: 70, y: 50 },
      { x: 150, y: 50 },
    ],
    true,
  )
  assert.equal(moved.zoom, 2)
  assert.deepEqual(screen(world({ x: 100, y: 60 }, home, f), moved, f), { x: 110, y: 50 })
  g.update([{ x: 70, y: 50 }], true)
  g.end(true)
  assert.equal(inspects, 1)
})
