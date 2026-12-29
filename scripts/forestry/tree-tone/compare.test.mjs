import assert from 'node:assert/strict'
import test from 'node:test'

import { againstBroadleaf } from './compare.mjs'

test('an image brighter all over does not make its species brighter', () => {
  const stand = (area, species, value) => ({ area, species, rgb: [value, value, value] })
  // Spruce is half as bright as aspen and birch everywhere; the hazy image is twice as bright, and has most of the spruce.
  const stands = [
    ...['aspen', 'birch', 'aspen', 'birch', 'spruce'].map((id) => stand('clear', id, id === 'spruce' ? 0.02 : 0.04)),
    ...['aspen', 'birch', 'spruce', 'spruce', 'spruce', 'spruce'].map((id) =>
      stand('hazy', id, id === 'spruce' ? 0.04 : 0.08),
    ),
  ]
  const shares = againstBroadleaf(stands)
  assert.ok(Math.abs(shares.spruce - 0.5) < 1e-6)
  assert.ok(Math.abs(shares.aspen - 1) < 1e-6)
})
